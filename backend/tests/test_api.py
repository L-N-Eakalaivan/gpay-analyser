"""End-to-end API tests: auth, import, correction, budgets, exports, sync, data."""
from __future__ import annotations

import io
import json

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app


def import_csv(client, headers, csv_text: str, filename: str = "gpay.csv", commit: bool = True):
    return client.post(
        "/api/statements/import",
        headers=headers,
        files={"file": (filename, csv_text.encode("utf-8"), "text/csv")},
        data={"account": "GPay", "commit": "true" if commit else "false"},
    )


def test_health_is_public(client) -> None:
    response = client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["storage"] == "local-sqlite"


def test_local_session_is_available_over_loopback(client) -> None:
    first = client.post("/api/auth/local")
    assert first.status_code == 200
    assert first.json()["user"]["email"] == "local@device"

    # Idempotent: the same device profile is reused on every launch.
    second = client.post("/api/auth/local")
    assert second.status_code == 200
    assert first.json()["user"]["id"] == second.json()["user"]["id"]

    headers = {"Authorization": f"Bearer {second.json()['token']}"}
    assert client.get("/api/auth/me", headers=headers).json()["email"] == "local@device"


def test_registration_and_login(client) -> None:
    created = client.post(
        "/api/auth/register",
        json={"email": "a@example.com", "password": "super-secret-1"},
    )
    assert created.status_code == 201
    assert created.json()["token"]

    duplicate = client.post(
        "/api/auth/register",
        json={"email": "a@example.com", "password": "super-secret-1"},
    )
    assert duplicate.status_code == 409

    bad = client.post("/api/auth/login", json={"email": "a@example.com", "password": "wrong-password"})
    assert bad.status_code == 401
    assert "Invalid email or password" in bad.json()["detail"]

    good = client.post("/api/auth/login", json={"email": "a@example.com", "password": "super-secret-1"})
    assert good.status_code == 200

    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {good.json()['token']}"})
    assert me.status_code == 200
    assert me.json()["email"] == "a@example.com"


def test_protected_routes_require_token(client) -> None:
    assert client.get("/api/transactions").status_code == 401
    assert client.get("/api/analytics").status_code == 401
    assert client.get("/api/data/export").status_code == 401


def test_invalid_token_is_rejected(client, auth) -> None:
    token = auth["Authorization"].split(" ", 1)[1]
    tampered = token[:-3] + ("aaa" if not token.endswith("aaa") else "bbb")
    response = client.get("/api/transactions", headers={"Authorization": f"Bearer {tampered}"})
    assert response.status_code == 401


def test_statement_import_and_duplicate_protection(client, auth, gpay_csv) -> None:
    first = import_csv(client, auth, gpay_csv)
    assert first.status_code == 200, first.text
    body = first.json()
    assert body["imported"] == 5
    assert body["skipped"] == 1
    assert body["totalExpense"] == 335425
    assert body["totalIncome"] == 8500000
    assert body["meta"]["format"] == "csv"

    second = import_csv(client, auth, gpay_csv)
    assert second.json()["imported"] == 0
    assert second.json()["duplicates"] == 5

    statements = client.get("/api/statements", headers=auth).json()
    assert statements["total"] == 1
    assert statements["items"][0]["importedCount"] == 5


def test_preview_import_does_not_persist(client, auth, gpay_csv) -> None:
    response = import_csv(client, auth, gpay_csv, commit=False)
    assert response.json()["imported"] == 5
    assert response.json()["statementId"] is None
    assert client.get("/api/statements", headers=auth).json()["items"] == []


def test_transaction_listing_filters_and_facets(client, auth, gpay_csv) -> None:
    import_csv(client, auth, gpay_csv)

    listing = client.get("/api/transactions", headers=auth).json()
    assert listing["total"] == 5
    assert listing["totals"]["income"] == 8500000
    assert any(f["value"] == "food_dining" for f in listing["facets"]["categories"])

    search = client.get("/api/transactions", headers=auth, params={"search": "netflix"}).json()
    assert search["total"] == 1
    assert search["items"][0]["merchant"] == "Netflix"

    combined = client.get(
        "/api/transactions",
        headers=auth,
        params={"category": ["food_dining", "transport"], "minAmount": 30000},
    ).json()
    assert combined["total"] == 1

    sorted_amounts = client.get(
        "/api/transactions", headers=auth, params={"sort": "amount", "direction": "asc"}
    ).json()
    assert abs(sorted_amounts["items"][0]["amount"]) <= abs(sorted_amounts["items"][-1]["amount"])


def test_manual_category_correction_learns_merchant(client, auth, gpay_csv) -> None:
    import_csv(client, auth, gpay_csv)
    items = client.get("/api/transactions", headers=auth, params={"search": "swiggy"}).json()["items"]
    txn = items[0]
    assert txn["category"] == "food_dining"

    response = client.patch(
        f"/api/transactions/{txn['id']}",
        headers=auth,
        json={"category": "groceries", "subcategory": "Supermarket"},
    )
    assert response.status_code == 200
    updated = response.json()
    assert updated["category"] == "groceries"
    assert updated["source"] == "manual"

    # The correction is remembered for the merchant on the next import.
    second_csv = gpay_csv.replace(
        "01/03/2026,09:12:00,Paid to Swiggy,Debit,349.00,UPI900000000001",
        "11/03/2026,09:12:00,Paid to Swiggy,Debit,275.00,UPI900000000099",
    )
    import_csv(client, auth, second_csv)
    rows = client.get("/api/transactions", headers=auth, params={"search": "swiggy"}).json()["items"]
    learned = [r for r in rows if r["amount"] == -27500]
    assert learned and learned[0]["category"] == "groceries"


def test_custom_category_is_accepted(client, auth, gpay_csv) -> None:
    import_csv(client, auth, gpay_csv)
    txn = client.get("/api/transactions", headers=auth).json()["items"][0]
    response = client.patch(
        f"/api/transactions/{txn['id']}",
        headers=auth,
        json={
            "category": "Side Hustle & Gigs",
            "subcategory": "Freelance",
            "applyToMerchant": False,
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["category"] == "Side Hustle & Gigs"
    assert body["subcategory"] == "Freelance"


def test_invalid_custom_category_is_rejected(client, auth, gpay_csv) -> None:
    import_csv(client, auth, gpay_csv)
    txn = client.get("/api/transactions", headers=auth).json()["items"][0]
    for value in ["", "x" * 41, "bad\nname"]:
        response = client.patch(
            f"/api/transactions/{txn['id']}",
            headers=auth,
            json={"category": value, "subcategory": "Nope", "applyToMerchant": False},
        )
        assert response.status_code == 422, value


def test_recategorize_endpoint(client, auth, gpay_csv) -> None:
    import_csv(client, auth, gpay_csv)
    response = client.post("/api/transactions/recategorize", headers=auth)
    assert response.status_code == 200
    assert response.json()["checked"] == 5


def test_custom_category_groups_across_categories(client, auth, gpay_csv) -> None:
    import_csv(client, auth, gpay_csv)
    rows = client.get("/api/transactions", headers=auth).json()["items"]
    swiggy = next(r for r in rows if r["merchant"] == "Swiggy")
    uber = next(r for r in rows if r["merchant"] == "Uber")
    assert swiggy["category"] != uber["category"]

    created = client.post(
        "/api/custom-categories",
        headers=auth,
        json={"name": "Weekend", "transactionIds": [swiggy["id"], uber["id"]]},
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["transactionCount"] == 2
    assert body["absoluteTotal"] == 34900 + 21550
    assert body["editedTotal"] == body["absoluteTotal"]

    adjusted = client.patch(
        f"/api/custom-categories/{body['id']}/items/{swiggy['id']}",
        headers=auth,
        json={"adjustment": -5000},
    )
    assert adjusted.status_code == 200
    changed = adjusted.json()
    assert changed["adjustmentTotal"] == -5000
    assert changed["editedTotal"] == body["absoluteTotal"] - 5000
    item = next(i for i in changed["items"] if i["id"] == swiggy["id"])
    assert item["absoluteAmount"] == 34900
    assert item["editedAmount"] == 29900

    # Removing more than the transaction is worth is refused.
    too_much = client.patch(
        f"/api/custom-categories/{body['id']}/items/{swiggy['id']}",
        headers=auth,
        json={"adjustment": -999999},
    )
    assert too_much.status_code == 422

    renamed = client.patch(
        f"/api/custom-categories/{body['id']}", headers=auth, json={"name": "Weekend out"}
    )
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Weekend out"

    # A transaction belongs to one custom category at a time.
    second = client.post(
        "/api/custom-categories", headers=auth, json={"name": "Rides", "transactionIds": [uber["id"]]}
    )
    assert second.status_code == 201
    listing = client.get("/api/custom-categories", headers=auth).json()["categories"]
    first = next(c for c in listing if c["name"] == "Weekend out")
    assert first["transactionCount"] == 1

    removed = client.delete(f"/api/custom-categories/{body['id']}", headers=auth)
    assert removed.status_code == 200
    assert removed.json()["transactionsKept"] is True
    names = [c["name"] for c in client.get("/api/custom-categories", headers=auth).json()["categories"]]
    assert names == ["Rides"]
    # The ledger is still intact after the group is deleted.
    assert client.get("/api/transactions", headers=auth).json()["total"] == 5


def test_budgets_roundtrip(client, auth, gpay_csv) -> None:
    import_csv(client, auth, gpay_csv)
    created = client.put(
        "/api/budgets", headers=auth, json={"category": "food_dining", "limit": 500000}
    )
    assert created.status_code == 200
    budget_id = created.json()["id"]

    listing = client.get("/api/budgets", headers=auth, params={"month": "2026-03"}).json()
    assert listing["month"] == "2026-03"
    status = next(s for s in listing["status"] if s["category"] == "food_dining")
    assert status["limit"] == 500000
    assert status["spent"] == 34900
    assert listing["suggestions"]

    deleted = client.delete(f"/api/budgets/{budget_id}", headers=auth)
    assert deleted.status_code == 200
    assert client.get("/api/budgets", headers=auth).json()["budgets"] == []


def test_budget_limit_must_be_positive(client, auth) -> None:
    assert client.put(
        "/api/budgets", headers=auth, json={"category": "food_dining", "limit": 0}
    ).status_code == 422


def test_analytics_and_reports(client, auth, gpay_csv) -> None:
    import_csv(client, auth, gpay_csv)

    analytics = client.get("/api/analytics", headers=auth).json()
    assert analytics["summary"]["income"] == 8500000
    assert analytics["summary"]["expense"] == 335425
    assert analytics["expenses"][0]["category"] in {"groceries", "food_dining"}
    assert analytics["months"][0]["month"] == "2026-03"
    assert isinstance(analytics["budgets"], list)

    monthly = client.get("/api/reports/monthly", headers=auth, params={"month": "2026-03"}).json()
    assert monthly["transactionCount"] == 5
    assert monthly["summary"]["expense"] == 335425

    yearly = client.get("/api/reports/yearly", headers=auth, params={"year": "2026"}).json()
    assert yearly["year"] == "2026"
    assert len(yearly["months"]) == 1


def test_exports_are_real_files(client, auth, gpay_csv) -> None:
    import_csv(client, auth, gpay_csv)

    xlsx = client.get("/api/export/transactions.xlsx", headers=auth)
    assert xlsx.status_code == 200
    assert xlsx.content[:2] == b"PK"
    assert "spreadsheetml" in xlsx.headers["content-type"]

    pdf = client.get("/api/export/report.pdf", headers=auth, params={"month": "2026-03"})
    assert pdf.status_code == 200
    assert pdf.content[:4] == b"%PDF"

    csv_export = client.get("/api/export/transactions.csv", headers=auth)
    assert csv_export.status_code == 200
    assert "Swiggy" in csv_export.text


def test_data_export_restore_and_delete(client, auth, gpay_csv) -> None:
    import_csv(client, auth, gpay_csv)
    backup = client.get("/api/data/export", headers=auth).json()
    assert backup["version"] == 2
    assert len(backup["transactions"]) == 5
    assert "description" in backup["transactions"][0]

    # Wipe, then restore the backup.
    deleted = client.delete("/api/data", headers=auth, params={"confirm": "DELETE"})
    assert deleted.status_code == 200
    assert deleted.json()["transactionsRemoved"] == 5
    assert client.get("/api/transactions", headers=auth).json()["total"] == 0

    restore = client.post(
        "/api/data/restore",
        headers=auth,
        json={"version": 1, "transactions": backup["transactions"], "budgets": backup["budgets"]},
    )
    assert restore.status_code == 200
    assert restore.json()["restored"] == 5
    assert client.get("/api/transactions", headers=auth).json()["total"] == 5


def test_delete_requires_confirmation(client, auth) -> None:
    assert client.delete("/api/data", headers=auth, params={"confirm": "yes"}).status_code == 400


def test_sync_push_pull_roundtrip(client, auth, gpay_csv) -> None:
    import_csv(client, auth, gpay_csv)
    pull = client.get("/api/sync/pull", headers=auth).json()
    assert len(pull["transactions"]) == 5
    cursor = pull["cursor"]
    assert cursor

    push = client.post(
        "/api/sync/push",
        headers=auth,
        json={
            "deviceId": "android-test",
            "transactions": [{
                "id": "txn_mobile_1",
                "date": "2026-03-12",
                "description": "Paid to Swiggy",
                "amount": -45000,
                "type": "expense",
                "category": "food_dining",
                "subcategory": "Food Delivery",
                "merchant": "Swiggy",
                "fingerprint": "abcdef0123456789",
                "source": "rule",
                "confidence": 0.9,
                "createdAt": "2026-03-12T10:00:00Z",
                "updatedAt": "2026-03-12T10:00:00Z",
            }],
            "budgets": [{"id": "b-mobile", "category": "transport", "limit": 300000, "updatedAt": "2026-03-12T10:00:00Z"}],
            "deletedTransactionIds": [],
            "deletedBudgetIds": [],
        },
    )
    assert push.status_code == 200
    assert push.json()["applied"] == 2

    after = client.get("/api/transactions", headers=auth).json()
    assert after["total"] == 6
    assert any(t["id"] == "txn_mobile_1" for t in after["items"])

    incremental = client.get("/api/sync/pull", headers=auth, params={"since": cursor}).json()
    assert len(incremental["transactions"]) == 1
    assert incremental["transactions"][0]["id"] == "txn_mobile_1"

    status = client.get("/api/sync/status", headers=auth).json()
    assert status["enabled"] is True


def test_sync_can_be_disabled_for_local_only(tmp_path) -> None:
    settings = Settings(
        data_dir=tmp_path,
        db_path=tmp_path / "local.db",
        key_path=tmp_path / "local.key",
        allow_cloud_sync=False,
    )
    with TestClient(create_app(settings)) as client:
        token = client.post(
            "/api/auth/register",
            json={"email": "local@example.com", "password": "local-only-mode"},
        ).json()["token"]
        headers = {"Authorization": f"Bearer {token}"}
        assert client.get("/api/sync/pull", headers=headers).status_code == 403
        assert client.post("/api/sync/push", headers=headers, json={"deviceId": "x"}).status_code == 403


def test_users_cannot_see_each_others_data(client, auth, gpay_csv) -> None:
    import_csv(client, auth, gpay_csv)

    other = client.post(
        "/api/auth/register",
        json={"email": "other@example.com", "password": "another-password"},
    ).json()
    other_headers = {"Authorization": f"Bearer {other['token']}"}

    assert client.get("/api/transactions", headers=other_headers).json()["total"] == 0
    # Guessing an id from another account must not work.
    victim = client.get("/api/transactions", headers=auth).json()["items"][0]
    response = client.patch(
        f"/api/transactions/{victim['id']}",
        headers=other_headers,
        json={"category": "shopping", "subcategory": "E-commerce"},
    )
    assert response.status_code == 404
    assert client.delete(f"/api/transactions/{victim['id']}", headers=other_headers).status_code == 404


def test_stored_descriptions_are_encrypted(settings, client, auth, gpay_csv) -> None:
    import_csv(client, auth, gpay_csv)
    import sqlite3

    conn = sqlite3.connect(settings.resolved_db_path())
    try:
        rows = conn.execute("SELECT description_enc FROM transactions").fetchall()
    finally:
        conn.close()

    assert rows
    for (value,) in rows:
        assert value.startswith("enc:")
        assert "Swiggy" not in value
