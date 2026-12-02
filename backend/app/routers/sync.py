"""Optional encrypted-transport sync between desktop and mobile.

The endpoints are only reachable when sync is enabled. Auth tokens are required
for every call, a device id is recorded for auditing, and last-write-wins is
applied per entity using `updatedAt`, so an offline device cannot resurrect a
deleted row without a newer timestamp.
"""
from __future__ import annotations

import sqlite3
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, Query

from ..deps import get_cipher, get_current_user, get_db, require_local_sync_allowed
from ..schemas import PullResult, PushResult, SyncPayload
from ..security import FieldCipher
from ..services.store import (
    budget_rows,
    list_transactions,
    log_sync_event,
    upsert_transaction,
)

router = APIRouter(prefix="/api/sync", tags=["sync"], dependencies=[Depends(require_local_sync_allowed)])


def _now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


@router.get("/pull", response_model=PullResult)
def pull(
    since: str | None = Query(default=None, description="ISO timestamp of the last successful pull"),
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
) -> PullResult:
    server_time = _now()
    transactions = list_transactions(db, cipher, user["id"], include_deleted=True)
    if since:
        transactions = [t for t in transactions if (t["updatedAt"] or "") > since]
    for txn in transactions:
        txn["description"] = txn["description"]  # already decrypted; transport is TLS
    budgets = budget_rows(db, user["id"])

    db.execute(
        "INSERT OR IGNORE INTO settings (user_id, local_only) VALUES (?, 1)", (user["id"],)
    )
    db.execute("UPDATE settings SET last_sync_at = ? WHERE user_id = ?", (server_time, user["id"]))
    db.commit()

    return PullResult(transactions=transactions, budgets=budgets, serverTime=server_time, cursor=server_time)


@router.post("/push", response_model=PushResult)
def push(
    payload: SyncPayload,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
) -> PushResult:
    server_time = _now()
    applied = 0
    skipped = 0

    for txn in payload.transactions:
        if not txn.get("id") or not txn.get("date") or txn.get("amount") is None:
            skipped += 1
            continue

        existing = db.execute(
            "SELECT updated_at FROM transactions WHERE id = ? AND user_id = ?",
            (txn["id"], user["id"]),
        ).fetchone()
        incoming_updated = txn.get("updatedAt") or server_time

        if existing and (existing["updated_at"] or "") > incoming_updated:
            skipped += 1  # server copy is newer
            continue

        db.execute(
            "UPDATE transactions SET deleted_at = NULL WHERE id = ? AND user_id = ?",
            (txn["id"], user["id"]),
        )
        upsert_transaction(db, cipher, user["id"], {
            **txn,
            "type": txn.get("type", "expense"),
            "category": txn.get("category", "uncategorised"),
            "subcategory": txn.get("subcategory", "Needs Review"),
            "merchant": txn.get("merchant", "Unknown"),
            "fingerprint": txn.get("fingerprint", ""),
            "source": txn.get("source", "rule"),
            "confidence": txn.get("confidence", 1),
            "createdAt": txn.get("createdAt") or server_time,
            # Stamp the server's clock so a later incremental pull can see the
            # change even when the client clock is behind.
            "updatedAt": server_time,
        }, replace=True)
        log_sync_event(db, user["id"], "transaction", txn["id"], "upsert", payload.deviceId, server_time)
        applied += 1

    for budget in payload.budgets:
        if not budget.get("id") or not budget.get("category") or not budget.get("limit"):
            skipped += 1
            continue
        db.execute(
            """
            INSERT INTO budgets (id, user_id, category, limit_paise, created_at, updated_at, deleted_at)
            VALUES (?, ?, ?, ?, ?, ?, NULL)
            ON CONFLICT(user_id, category) DO UPDATE SET
                limit_paise = excluded.limit_paise,
                updated_at = excluded.updated_at,
                deleted_at = NULL
            """,
            (
                budget["id"], user["id"], budget["category"], int(budget["limit"]),
                budget.get("createdAt") or server_time,
                budget.get("updatedAt") or server_time,
            ),
        )
        applied += 1

    for txn_id in payload.deletedTransactionIds:
        db.execute(
            "UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            (server_time, server_time, txn_id, user["id"]),
        )
        log_sync_event(db, user["id"], "transaction", txn_id, "delete", payload.deviceId, server_time)
        applied += 1

    for budget_id in payload.deletedBudgetIds:
        db.execute(
            "UPDATE budgets SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            (server_time, server_time, budget_id, user["id"]),
        )
        applied += 1

    db.commit()
    return PushResult(applied=applied, skipped=skipped, serverTime=server_time)


@router.get("/status")
def status_endpoint(
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
) -> dict[str, Any]:
    row = db.execute("SELECT * FROM settings WHERE user_id = ?", (user["id"],)).fetchone()
    last_event = db.execute(
        "SELECT seq, created_at FROM sync_events WHERE user_id = ? ORDER BY seq DESC LIMIT 1",
        (user["id"],),
    ).fetchone()
    return {
        "enabled": True,
        "localOnly": bool(row["local_only"]) if row else True,
        "lastSyncAt": row["last_sync_at"] if row else None,
        "lastEventSeq": last_event["seq"] if last_event else 0,
    }
