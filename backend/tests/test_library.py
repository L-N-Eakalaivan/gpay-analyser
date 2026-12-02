"""Statement library: files, groups, labels, filters, bulk actions and analytics."""
from __future__ import annotations

import sqlite3

from app.services.store import upsert_transaction

APRIL_CSV = """Date,Time,Transaction Details,Type,Amount,Transaction ID,Status
10/04/2026,09:00:00,Paid to Zomato,Debit,720.00,UPI910000000001,SUCCESS
11/04/2026,10:00:00,Paid to Airtel,Debit,799.00,UPI910000000002,SUCCESS
12/04/2026,11:00:00,Salary credit, Credit,90000.00,UPI910000000003,SUCCESS
"""


def upload(client, headers, csv_text, **extra):
    data = {"account": "GPay", "commit": "true", **extra}
    return client.post(
        "/api/statements/import",
        headers=headers,
        files={"file": (extra.pop("filename", "gpay.csv"), csv_text.encode(), "text/csv")},
        data=data,
    )


def library(client, headers, **params):
    response = client.get("/api/statements", headers=headers, params=params)
    assert response.status_code == 200, response.text
    return response.json()


def test_import_preserves_original_file_and_metadata(client, auth, gpay_csv) -> None:
    response = upload(client, auth, gpay_csv, name="March GPay", filename="march.csv")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["statement"]["name"] == "March GPay"
    assert body["statement"]["format"] == "csv"
    assert body["statement"]["fileSize"] > 0

    listing = library(client, auth)
    assert listing["total"] == 1
    item = listing["items"][0]
    assert item["name"] == "March GPay"
    assert item["filename"] == "march.csv"
    assert item["transactionCount"] == 5
    assert item["income"] == 8500000
    assert item["expense"] == 335425
    assert item["net"] == 8500000 - 335425
    assert item["periodFrom"] == "2026-03-01"

    download = client.get(f"/api/statements/{item['id']}/file", headers=auth)
    assert download.status_code == 200
    assert download.content.startswith(b"Date,Time")
    assert ".csv" in download.headers["content-disposition"]


def test_rename_description_and_detail(client, auth, gpay_csv) -> None:
    statement = upload(client, auth, gpay_csv).json()["statement"]
    updated = client.patch(
        f"/api/statements/{statement['id']}",
        headers=auth,
        json={"name": "Renamed statement", "description": "Semester expenses"},
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "Renamed statement"
    assert updated.json()["description"] == "Semester expenses"

    detail = client.get(f"/api/statements/{statement['id']}/detail", headers=auth)
    assert detail.status_code == 200
    payload = detail.json()
    assert payload["statement"]["name"] == "Renamed statement"
    assert len(payload["transactions"]) == 5
    assert payload["analysis"]["summary"]["income"] == 8500000
    assert payload["analysis"]["categories"]
    assert payload["history"][0]["imported_count"] == 5


def test_group_tree_crud_and_safe_delete(client, auth, gpay_csv) -> None:
    root = client.post("/api/groups", headers=auth, json={"name": "College"}).json()
    child = client.post(
        "/api/groups",
        headers=auth,
        json={"name": "Semester 1", "parentId": root["id"], "color": "#22C55E", "icon": "book"},
    ).json()
    grandchild = client.post(
        "/api/groups", headers=auth, json={"name": "Trips", "parentId": child["id"]}
    ).json()

    statement = upload(client, auth, gpay_csv).json()["statement"]
    moved = client.patch(
        f"/api/statements/{statement['id']}", headers=auth, json={"groupId": child["id"]}
    )
    assert moved.json()["groupId"] == child["id"]
    assert moved.json()["groupPath"] == "College / Semester 1"

    tree = client.get("/api/groups", headers=auth).json()
    counts = {g["id"]: g["count"] for g in tree["groups"]}
    assert counts[root["id"]] == 1, "parent counts include descendants"
    assert counts[child["id"]] == 1
    assert counts[grandchild["id"]] == 0

    # Moving a group inside its own child must be refused.
    cycle = client.patch(
        f"/api/groups/{root['id']}", headers=auth, json={"parentId": grandchild["id"]}
    )
    assert cycle.status_code == 422

    renamed = client.patch(
        f"/api/groups/{child['id']}", headers=auth, json={"name": "Semester One"}
    )
    assert renamed.json()["name"] == "Semester One"

    deleted = client.delete(f"/api/groups/{root['id']}", headers=auth)
    assert deleted.status_code == 200
    assert deleted.json()["statementsKept"] == 1

    # Statements survive inside their (reparented) subgroup.
    remaining = library(client, auth)["items"][0]
    assert remaining["groupId"] == child["id"]
    groups = client.get("/api/groups", headers=auth).json()["groups"]
    assert {g["name"] for g in groups} == {"Semester One", "Trips"}
    assert next(g for g in groups if g["name"] == "Semester One")["parentId"] is None


def test_labels_assign_multiple_and_filter(client, auth, gpay_csv) -> None:
    statement = upload(client, auth, gpay_csv).json()["statement"]
    important = client.post("/api/labels", headers=auth, json={"name": "Important", "color": "#EF4444"}).json()
    monthly = client.post("/api/labels", headers=auth, json={"name": "Monthly"}).json()

    duplicate = client.post("/api/labels", headers=auth, json={"name": "important"})
    assert duplicate.status_code == 409

    updated = client.patch(
        f"/api/statements/{statement['id']}",
        headers=auth,
        json={"labelIds": [important["id"], monthly["id"], "lbl_missing"]},
    )
    assert updated.status_code == 200
    assert set(updated.json()["labelIds"]) == {important["id"], monthly["id"]}

    assert library(client, auth, labelId=important["id"])["total"] == 1
    assert library(client, auth, labelId=[important["id"], monthly["id"]], labelMode="all")["total"] == 1
    assert library(client, auth, labelId="lbl_missing")["total"] == 0

    renamed = client.patch(
        f"/api/labels/{important['id']}", headers=auth, json={"name": "Critical"}
    )
    assert renamed.json()["name"] == "Critical"
    assert renamed.json()["count"] == 1

    removed = client.delete(f"/api/labels/{monthly['id']}", headers=auth)
    assert removed.status_code == 200
    refreshed = library(client, auth)["items"][0]
    assert refreshed["labelIds"] == [important["id"]]


def test_library_filters_and_sorting(client, auth, gpay_csv) -> None:
    upload(client, auth, gpay_csv, name="March", filename="march.csv")
    upload(client, auth, APRIL_CSV, name="April", filename="april.csv")

    listing = library(client, auth)
    assert listing["total"] == 2
    assert listing["totals"]["transactions"] == 8
    assert listing["totals"]["income"] == 8500000 + 9000000

    assert library(client, auth, search="april")["total"] == 1
    assert library(client, auth, format="csv")["total"] == 2
    assert library(client, auth, minExpense=300000)["items"][0]["name"] == "March"
    assert library(client, auth, maxCount=3)["total"] == 1
    assert library(client, auth, from_="2026-04-01")  # noqa: F841 - documented below
    assert library(client, auth, **{"from": "2026-04-01"})["total"] == 1

    by_name = library(client, auth, sort="name", direction="asc")["items"]
    assert [s["name"] for s in by_name] == ["April", "March"]
    by_spend = library(client, auth, sort="spending", direction="desc")["items"]
    assert by_spend[0]["name"] == "March"


def test_bulk_move_label_and_delete(client, auth, gpay_csv) -> None:
    first = upload(client, auth, gpay_csv, name="March", filename="one.csv").json()["statement"]
    second = upload(client, auth, APRIL_CSV, name="April", filename="two.csv").json()["statement"]
    group = client.post("/api/groups", headers=auth, json={"name": "Archive"}).json()
    label = client.post("/api/labels", headers=auth, json={"name": "Filed"}).json()

    moved = client.post(
        "/api/statements/bulk",
        headers=auth,
        json={"ids": [first["id"], second["id"]], "action": "move", "groupId": group["id"]},
    )
    assert moved.status_code == 200
    assert moved.json()["moved"] == 2

    labelled = client.post(
        "/api/statements/bulk",
        headers=auth,
        json={"ids": [first["id"]], "action": "label", "labelId": label["id"]},
    )
    assert labelled.status_code == 200
    assert library(client, auth, groupId=group["id"])["total"] == 2

    unlabelled = client.post(
        "/api/statements/bulk",
        headers=auth,
        json={"ids": [first["id"]], "action": "unlabel", "labelId": label["id"]},
    )
    assert unlabelled.status_code == 200
    assert library(client, auth, labelId=label["id"])["total"] == 0

    deleted = client.post(
        "/api/statements/bulk",
        headers=auth,
        json={"ids": [second["id"]], "action": "delete"},
    )
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] == 1
    assert deleted.json()["transactionsRemoved"] == 3
    assert library(client, auth)["total"] == 1


def test_selection_analysis_dedupes_overlapping_statements(
    client, auth, gpay_csv, settings
) -> None:
    first = upload(client, auth, gpay_csv, name="March").json()["statement"]
    second = upload(client, auth, APRIL_CSV, name="April").json()["statement"]

    analysis = client.post(
        "/api/statements/analyze",
        headers=auth,
        json={"ids": [first["id"], second["id"]]},
    )
    assert analysis.status_code == 200
    body = analysis.json()["analysis"]
    assert body["summary"]["count"] == 8
    assert body["duplicateCount"] == 0
    assert body["summary"]["income"] == 17500000
    march = next(s for s in body["statements"] if s["id"] == first["id"])
    assert march["count"] == 5

    # Force a duplicated payment into the second statement (as an older import
    # or a sync push could) and confirm it is counted once.
    user_id = client.get("/api/auth/me", headers=auth).json()["id"]
    detail = client.get(f"/api/statements/{first['id']}/detail", headers=auth).json()
    source = next(t for t in detail["transactions"] if t["merchant"] == "Swiggy")
    conn = sqlite3.connect(settings.resolved_db_path())
    try:
        upsert_transaction(
            conn,
            client.app.state.cipher,
            user_id,
            {
                **source,
                "id": "txn_duplicate_test",
                "statementId": second["id"],
                "createdAt": source["createdAt"],
                "updatedAt": source["updatedAt"],
            },
        )
        conn.commit()
    finally:
        conn.close()

    after = client.post(
        "/api/statements/analyze",
        headers=auth,
        json={"ids": [first["id"], second["id"]]},
    ).json()["analysis"]
    assert after["duplicateCount"] == 1
    assert after["summary"]["count"] == 8, "duplicate not counted twice"
    duplicate = after["duplicates"][0]
    assert {duplicate["statementId"], duplicate["matchedStatementId"]} == {
        first["id"],
        second["id"],
    }
    assert duplicate["reason"] == "reference"


def test_compare_statements_and_groups(client, auth, gpay_csv) -> None:
    first = upload(client, auth, gpay_csv, name="March").json()["statement"]
    second = upload(client, auth, APRIL_CSV, name="April").json()["statement"]

    comparison = client.post(
        "/api/statements/compare",
        headers=auth,
        json={
            "selections": [
                {"type": "statement", "id": first["id"]},
                {"type": "statement", "id": second["id"]},
            ]
        },
    )
    assert comparison.status_code == 200
    body = comparison.json()
    assert len(body["entries"]) == 2
    expense_metric = next(m for m in body["metrics"] if m["key"] == "sent")
    assert expense_metric["values"] == [335425, 151900]
    assert expense_metric["changePct"][1] is not None
    assert body["months"]["months"] == ["2026-03", "2026-04"]

    group = client.post("/api/groups", headers=auth, json={"name": "Q1-Q2"}).json()
    client.post(
        "/api/statements/bulk",
        headers=auth,
        json={"ids": [first["id"], second["id"]], "action": "move", "groupId": group["id"]},
    )
    group_compare = client.post(
        "/api/statements/compare",
        headers=auth,
        json={
            "selections": [
                {"type": "group", "id": group["id"]},
                {"type": "statement", "id": first["id"]},
            ]
        },
    )
    assert group_compare.status_code == 200
    assert group_compare.json()["entries"][0]["summary"]["count"] == 8


def test_selection_exports(client, auth, gpay_csv) -> None:
    statement = upload(client, auth, gpay_csv).json()["statement"]
    csv_export = client.post(
        "/api/statements/export",
        headers=auth,
        json={"ids": [statement["id"]], "format": "csv"},
    )
    assert csv_export.status_code == 200
    assert "Swiggy" in csv_export.text

    xlsx = client.post(
        "/api/statements/export",
        headers=auth,
        json={"ids": [statement["id"]], "format": "xlsx"},
    )
    assert xlsx.content[:2] == b"PK"

    pdf = client.post(
        "/api/statements/export",
        headers=auth,
        json={"ids": [statement["id"]], "format": "pdf", "title": "March report"},
    )
    assert pdf.content[:4] == b"%PDF"


def test_library_is_scoped_per_user(client, auth, gpay_csv) -> None:
    statement = upload(client, auth, gpay_csv).json()["statement"]
    group = client.post("/api/groups", headers=auth, json={"name": "Private"}).json()

    other = client.post(
        "/api/auth/register",
        json={"email": "second@example.com", "password": "another-password"},
    ).json()
    other_headers = {"Authorization": f"Bearer {other['token']}"}

    assert library(client, other_headers)["total"] == 0
    assert client.get("/api/groups", headers=other_headers).json()["groups"] == []
    assert client.get("/api/statements", headers=other_headers).json()["items"] == []
    assert client.patch(
        f"/api/statements/{statement['id']}", headers=other_headers, json={"name": "Hacked"}
    ).status_code == 404
    assert client.patch(
        f"/api/groups/{group['id']}", headers=other_headers, json={"name": "Hacked"}
    ).status_code == 404
    assert client.get(f"/api/statements/{statement['id']}/file", headers=other_headers).status_code == 404
    assert client.post(
        "/api/statements/analyze", headers=other_headers, json={"ids": [statement["id"]]}
    ).status_code == 404
