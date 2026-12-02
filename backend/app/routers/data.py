"""Data ownership endpoints: export, restore and deletion.

These are first-class features, not admin tools: a local-first app must let the
user take their data out and wipe it without asking anyone.
"""
from __future__ import annotations

import sqlite3
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status

from ..deps import get_cipher, get_current_user, get_db, get_ruleset
from ..engine import process_transactions
from ..schemas import RestorePayload
from ..security import FieldCipher
from ..services.library import (
    group_rows,
    label_rows,
    statement_group_map,
    statement_labels_map,
)
from ..services.store import budget_rows, list_transactions, upsert_transaction

router = APIRouter(prefix="/api/data", tags=["data"])


def _now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


@router.get("/export")
def export_backup(
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
) -> dict[str, Any]:
    """Plain JSON backup — encrypted at rest, decrypted only for this response."""
    group_map = statement_group_map(db, user["id"])
    labels_map = statement_labels_map(db, user["id"])
    statements = [
        {
            "id": row["id"],
            "name": row["name"] or row["filename"],
            "filename": row["filename"],
            "description": cipher.decrypt(row["description_enc"]),
            "format": row["format"],
            "account": row["account"],
            "periodFrom": row["period_from"],
            "periodTo": row["period_to"],
            "importedAt": row["created_at"],
            "importedCount": row["imported_count"],
            "duplicateCount": row["duplicate_count"],
            "skippedCount": row["skipped_count"],
            "groupId": group_map.get(row["id"]),
            "labelIds": labels_map.get(row["id"], []),
        }
        for row in db.execute(
            "SELECT * FROM statements WHERE user_id = ? ORDER BY created_at", (user["id"],)
        ).fetchall()
    ]
    return {
        "version": 2,
        "app": "GPay Analyser",
        "exportedAt": _now(),
        "user": {"email": user["email"]},
        "transactions": list_transactions(db, cipher, user["id"], include_deleted=True),
        "budgets": budget_rows(db, user["id"]),
        "statements": statements,
        "groups": group_rows(db, user["id"]),
        "labels": label_rows(db, user["id"]),
    }


@router.post("/restore")
def restore_backup(
    payload: RestorePayload,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
    ruleset: dict = Depends(get_ruleset),
) -> dict[str, Any]:
    """Restore a backup. Rows keep their ids so sync does not duplicate them."""
    now = _now()
    restored = 0
    skipped = 0

    for txn in payload.transactions:
        if not txn.get("date") or txn.get("amount") is None or not txn.get("description"):
            skipped += 1
            continue

        # Re-run categorisation only for rows that arrived without one.
        enriched = txn
        if not txn.get("category") or not txn.get("fingerprint"):
            batch = process_transactions(
                [{
                    "date": txn["date"],
                    "description": txn["description"],
                    "amount": int(txn["amount"]),
                    "account": txn.get("account"),
                    "time": txn.get("time"),
                    "reference": txn.get("reference"),
                }],
                ruleset,
                now=now,
            )
            enriched = batch["transactions"][0]

        upsert_transaction(db, cipher, user["id"], {
            "id": txn.get("id") or enriched["id"],
            "date": txn["date"],
            "time": txn.get("time"),
            "description": txn["description"],
            "amount": int(txn["amount"]),
            "type": txn.get("type") or enriched["type"],
            "category": txn.get("category") or enriched["category"],
            "subcategory": txn.get("subcategory") or enriched["subcategory"],
            "merchant": txn.get("merchant") or enriched["merchant"],
            "account": txn.get("account"),
            "method": txn.get("method"),
            "reference": txn.get("reference"),
            "fingerprint": txn.get("fingerprint") or enriched["fingerprint"],
            "source": txn.get("source") or enriched["source"],
            "confidence": txn.get("confidence", 1),
            "notes": txn.get("notes"),
            "createdAt": txn.get("createdAt") or now,
            "updatedAt": txn.get("updatedAt") or now,
            "deletedAt": txn.get("deletedAt"),
        }, replace=True)
        restored += 1

    for group in payload.groups:
        if not group.get("id") or not group.get("name"):
            continue
        db.execute(
            "INSERT OR IGNORE INTO groups (id, user_id, name, parent_id, color, icon,"
            " description, sort_order, created_at, updated_at)"
            " VALUES (?, ?, ?, NULL, ?, ?, ?, 0, ?, ?)",
            (
                group["id"], user["id"], group["name"],
                group.get("color") or "#6366F1", group.get("icon") or "folder",
                group.get("description"),
                group.get("createdAt") or now, group.get("updatedAt") or now,
            ),
        )
    for group in payload.groups:
        if group.get("id") and group.get("parentId"):
            db.execute(
                "UPDATE groups SET parent_id = ? WHERE id = ? AND user_id = ?",
                (group["parentId"], group["id"], user["id"]),
            )

    for label in payload.labels:
        if not label.get("id") or not label.get("name"):
            continue
        db.execute(
            "INSERT OR IGNORE INTO labels (id, user_id, name, color, created_at, updated_at)"
            " VALUES (?, ?, ?, ?, ?, ?)",
            (
                label["id"], user["id"], label["name"], label.get("color") or "#64748B",
                label.get("createdAt") or now, label.get("updatedAt") or now,
            ),
        )

    for statement in payload.statements:
        if not statement.get("id") or not statement.get("filename"):
            continue
        db.execute(
            "INSERT OR IGNORE INTO statements (id, user_id, filename, name, format, account,"
            " period_from, period_to, imported_count, duplicate_count, skipped_count,"
            " created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                statement["id"], user["id"], statement["filename"], statement.get("name"),
                statement.get("format") or "csv", statement.get("account"),
                statement.get("periodFrom"), statement.get("periodTo"),
                int(statement.get("importedCount") or 0),
                int(statement.get("duplicateCount") or 0),
                int(statement.get("skippedCount") or 0),
                statement.get("importedAt") or now, now,
            ),
        )
        if statement.get("groupId"):
            db.execute(
                "INSERT OR REPLACE INTO statement_groups (statement_id, group_id, assigned_at)"
                " VALUES (?, ?, ?)",
                (statement["id"], statement["groupId"], now),
            )
        for label_id in statement.get("labelIds") or []:
            db.execute(
                "INSERT OR IGNORE INTO statement_labels (statement_id, label_id) VALUES (?, ?)",
                (statement["id"], label_id),
            )

    for budget in payload.budgets:
        db.execute(
            """
            INSERT INTO budgets (id, user_id, category, limit_paise, created_at, updated_at, deleted_at)
            VALUES (?, ?, ?, ?, ?, ?, NULL)
            ON CONFLICT(user_id, category) DO UPDATE SET limit_paise = excluded.limit_paise
            """,
            (
                budget.get("id") or f"budget_{budget['category']}",
                user["id"],
                budget["category"],
                int(budget["limit"]),
                budget.get("createdAt") or now,
                budget.get("updatedAt") or now,
            ),
        )

    db.commit()
    return {"restored": restored, "skipped": skipped, "budgets": len(payload.budgets)}


@router.delete("")
def delete_all_data(
    confirm: str = Query(..., description="Type DELETE to confirm"),
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
) -> dict[str, Any]:
    if confirm != "DELETE":
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Pass confirm=DELETE to erase all financial data for this account.",
        )
    removed = db.execute(
        "SELECT COUNT(*) AS c FROM transactions WHERE user_id = ?", (user["id"],)
    ).fetchone()["c"]
    db.execute(
        "DELETE FROM statement_labels WHERE statement_id IN"
        " (SELECT id FROM statements WHERE user_id = ?)",
        (user["id"],),
    )
    db.execute("DELETE FROM transactions WHERE user_id = ?", (user["id"],))
    db.execute("DELETE FROM budgets WHERE user_id = ?", (user["id"],))
    db.execute(
        "DELETE FROM statement_groups WHERE statement_id IN"
        " (SELECT id FROM statements WHERE user_id = ?)",
        (user["id"],),
    )
    db.execute("DELETE FROM statements WHERE user_id = ?", (user["id"],))
    db.execute("DELETE FROM groups WHERE user_id = ?", (user["id"],))
    db.execute("DELETE FROM labels WHERE user_id = ?", (user["id"],))
    db.execute("DELETE FROM import_history WHERE user_id = ?", (user["id"],))
    db.execute("DELETE FROM corrections WHERE user_id = ?", (user["id"],))
    db.execute("DELETE FROM sync_events WHERE user_id = ?", (user["id"],))
    db.commit()
    return {"deleted": True, "transactionsRemoved": removed}
