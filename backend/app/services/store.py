"""Persistence helpers shared by the routers."""
from __future__ import annotations

import sqlite3
from typing import Any, Iterable

from ..security import FieldCipher

TXN_COLUMNS = (
    "id, user_id, statement_id, date, time, amount, type, category, subcategory,"
    " merchant, account, method, reference, fingerprint, source, confidence,"
    " description_enc, notes_enc, created_at, updated_at, deleted_at"
)


def row_to_transaction(row: sqlite3.Row, cipher: FieldCipher) -> dict[str, Any]:
    return {
        "id": row["id"],
        "date": row["date"],
        "time": row["time"],
        "description": cipher.decrypt(row["description_enc"]) or "",
        "amount": row["amount"],
        "type": row["type"],
        "category": row["category"],
        "subcategory": row["subcategory"],
        "merchant": row["merchant"],
        "account": row["account"],
        "method": row["method"],
        "reference": row["reference"],
        "statementId": row["statement_id"],
        "source": row["source"],
        "confidence": row["confidence"],
        "notes": cipher.decrypt(row["notes_enc"]),
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
        "deletedAt": row["deleted_at"],
    }


def list_transactions(
    db: sqlite3.Connection,
    cipher: FieldCipher,
    user_id: str,
    include_deleted: bool = False,
) -> list[dict[str, Any]]:
    sql = f"SELECT {TXN_COLUMNS} FROM transactions WHERE user_id = ?"
    if not include_deleted:
        sql += " AND deleted_at IS NULL"
    rows = db.execute(sql, (user_id,)).fetchall()
    return [row_to_transaction(r, cipher) for r in rows]


def existing_fingerprints(
    db: sqlite3.Connection,
    user_id: str,
) -> list[dict[str, Any]]:
    rows = db.execute(
        "SELECT fingerprint, reference FROM transactions WHERE user_id = ? AND deleted_at IS NULL",
        (user_id,),
    ).fetchall()
    return [{"fingerprint": r["fingerprint"], "reference": r["reference"]} for r in rows]


def upsert_transaction(
    db: sqlite3.Connection,
    cipher: FieldCipher,
    user_id: str,
    txn: dict[str, Any],
    *,
    replace: bool = False,
) -> None:
    """Insert a transaction, encrypting its narration and notes."""
    verb = "INSERT OR REPLACE" if replace else "INSERT OR IGNORE"
    db.execute(
        f"""
        {verb} INTO transactions (
            id, user_id, statement_id, date, time, amount, type, category, subcategory,
            merchant, account, method, reference, fingerprint, source, confidence,
            description_enc, notes_enc, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            txn["id"],
            user_id,
            txn.get("statementId"),
            txn["date"],
            txn.get("time"),
            int(txn["amount"]),
            txn["type"],
            txn["category"],
            txn["subcategory"],
            txn["merchant"],
            txn.get("account"),
            txn.get("method"),
            txn.get("reference"),
            txn["fingerprint"],
            txn.get("source", "rule"),
            float(txn.get("confidence", 1)),
            cipher.encrypt(txn["description"]),
            cipher.encrypt(txn.get("notes")) if txn.get("notes") else None,
            txn.get("createdAt"),
            txn.get("updatedAt"),
            txn.get("deletedAt"),
        ),
    )


def corrections_for(
    db: sqlite3.Connection,
    user_id: str,
) -> list[dict[str, str]]:
    rows = db.execute(
        "SELECT merchant_key, category, subcategory FROM corrections WHERE user_id = ?",
        (user_id,),
    ).fetchall()
    return [
        {"merchant": r["merchant_key"], "category": r["category"], "subcategory": r["subcategory"]}
        for r in rows
    ]


def record_correction(
    db: sqlite3.Connection,
    user_id: str,
    merchant: str,
    category: str,
    subcategory: str,
    now: str,
) -> None:
    db.execute(
        """
        INSERT INTO corrections (user_id, merchant_key, category, subcategory, hits, updated_at)
        VALUES (?, ?, ?, ?, 1, ?)
        ON CONFLICT(user_id, merchant_key) DO UPDATE SET
            category = excluded.category,
            subcategory = excluded.subcategory,
            hits = corrections.hits + 1,
            updated_at = excluded.updated_at
        """,
        (user_id, merchant.lower(), category, subcategory, now),
    )


def log_sync_event(
    db: sqlite3.Connection,
    user_id: str,
    entity: str,
    entity_id: str,
    op: str,
    device_id: str | None,
    now: str,
) -> None:
    db.execute(
        "INSERT INTO sync_events (user_id, entity, entity_id, op, device_id, created_at)"
        " VALUES (?, ?, ?, ?, ?, ?)",
        (user_id, entity, entity_id, op, device_id, now),
    )


def budget_rows(db: sqlite3.Connection, user_id: str) -> list[dict[str, Any]]:
    rows = db.execute(
        "SELECT id, category, limit_paise, created_at, updated_at, deleted_at"
        " FROM budgets WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at",
        (user_id,),
    ).fetchall()
    return [
        {
            "id": r["id"],
            "category": r["category"],
            "limit": r["limit_paise"],
            "createdAt": r["created_at"],
            "updatedAt": r["updated_at"],
        }
        for r in rows
    ]


def ensure_settings(db: sqlite3.Connection, user_id: str) -> None:
    db.execute(
        "INSERT OR IGNORE INTO settings (user_id, local_only) VALUES (?, 1)",
        (user_id,),
    )
