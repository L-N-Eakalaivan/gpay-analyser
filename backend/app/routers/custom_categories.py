"""Custom categories: user-named groups of transactions drawn from any category.

A custom category is a bookmark set, not a re-categorisation: the transaction's
own category, budgets and reports stay untouched. Each membership can carry a
signed ``adjustment`` so the user can add or remove money from that transaction
inside the group without rewriting the imported statement.
"""
from __future__ import annotations

import sqlite3
import uuid
from typing import Any, Iterable

from fastapi import APIRouter, Depends, HTTPException, status

from ..deps import get_cipher, get_current_user, get_db
from ..schemas import (
    CustomCategoryIn,
    CustomCategoryItemUpdate,
    CustomCategoryItemsIn,
    CustomCategoryUpdate,
)
from ..security import FieldCipher
from ..services.library import now_iso
from ..services.store import log_sync_event, row_to_transaction

router = APIRouter(prefix="/api/custom-categories", tags=["custom-categories"])

DEFAULT_COLOR = "#3F3F46"


def _placeholders(values: Iterable[Any]) -> str:
    return ",".join("?" * len(list(values)))


def _owned(db: sqlite3.Connection, user_id: str, category_id: str) -> sqlite3.Row:
    row = db.execute(
        "SELECT * FROM custom_categories"
        " WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
        (category_id, user_id),
    ).fetchone()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Custom category not found.")
    return row


def _name_taken(
    db: sqlite3.Connection, user_id: str, name: str, exclude: str | None = None
) -> bool:
    rows = db.execute(
        "SELECT id FROM custom_categories WHERE user_id = ? AND deleted_at IS NULL"
        " AND LOWER(name) = ?",
        (user_id, name.strip().lower()),
    ).fetchall()
    return any(row["id"] != exclude for row in rows)


def _items(
    db: sqlite3.Connection, cipher: FieldCipher, category_id: str
) -> list[dict[str, Any]]:
    rows = db.execute(
        "SELECT t.*, i.adjustment AS item_adjustment"
        " FROM custom_category_items i"
        " JOIN transactions t ON t.id = i.transaction_id"
        " WHERE i.category_id = ? AND t.deleted_at IS NULL"
        " ORDER BY t.date DESC, t.created_at DESC",
        (category_id,),
    ).fetchall()
    items: list[dict[str, Any]] = []
    for row in rows:
        txn = row_to_transaction(row, cipher)
        absolute = abs(int(txn["amount"]))
        adjustment = int(row["item_adjustment"])
        items.append(
            {
                **txn,
                "absoluteAmount": absolute,
                "adjustment": adjustment,
                "editedAmount": absolute + adjustment,
            }
        )
    return items


def _serialize(row: sqlite3.Row, items: list[dict[str, Any]]) -> dict[str, Any]:
    absolute_total = sum(item["absoluteAmount"] for item in items)
    adjustment_total = sum(item["adjustment"] for item in items)
    return {
        "id": row["id"],
        "name": row["name"],
        "color": row["color"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
        "transactionCount": len(items),
        "absoluteTotal": absolute_total,
        "adjustmentTotal": adjustment_total,
        "editedTotal": absolute_total + adjustment_total,
        "items": items,
    }


def _attach(
    db: sqlite3.Connection,
    user_id: str,
    category_id: str,
    ids: list[str],
    now: str,
) -> int:
    """Move the caller's transactions into this custom category.

    A transaction lives in exactly one custom category: adding it here removes
    any previous membership, so group totals never overlap.
    """
    unique = list(dict.fromkeys(ids))
    if not unique:
        return 0
    marks = _placeholders(unique)
    owned = [
        row["id"]
        for row in db.execute(
            f"SELECT id FROM transactions WHERE user_id = ? AND deleted_at IS NULL"
            f" AND id IN ({marks})",
            (user_id, *unique),
        ).fetchall()
    ]
    if not owned:
        return 0
    db.execute(
        f"DELETE FROM custom_category_items WHERE transaction_id IN ({_placeholders(owned)})"
        " AND category_id IN (SELECT id FROM custom_categories WHERE user_id = ?)",
        (*owned, user_id),
    )
    for transaction_id in owned:
        db.execute(
            "INSERT INTO custom_category_items"
            " (category_id, transaction_id, adjustment, added_at, updated_at)"
            " VALUES (?, ?, 0, ?, ?)",
            (category_id, transaction_id, now, now),
        )
    return len(owned)


@router.get("")
def list_custom_categories(
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
) -> dict[str, Any]:
    rows = db.execute(
        "SELECT * FROM custom_categories WHERE user_id = ? AND deleted_at IS NULL"
        " ORDER BY created_at DESC",
        (user["id"],),
    ).fetchall()
    return {
        "categories": [
            _serialize(row, _items(db, cipher, row["id"])) for row in rows
        ]
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_custom_category(
    payload: CustomCategoryIn,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
) -> dict[str, Any]:
    name = payload.name.strip()
    if not name:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "Give the category a name."
        )
    if _name_taken(db, user["id"], name):
        raise HTTPException(
            status.HTTP_409_CONFLICT, "A custom category with that name already exists."
        )

    now = now_iso()
    category_id = f"cc_{uuid.uuid4().hex[:16]}"
    db.execute(
        "INSERT INTO custom_categories (id, user_id, name, color, created_at, updated_at)"
        " VALUES (?, ?, ?, ?, ?, ?)",
        (category_id, user["id"], name, DEFAULT_COLOR, now, now),
    )
    _attach(db, user["id"], category_id, payload.transactionIds, now)
    log_sync_event(db, user["id"], "custom_category", category_id, "create", None, now)
    db.commit()

    row = _owned(db, user["id"], category_id)
    return _serialize(row, _items(db, cipher, category_id))


@router.patch("/{category_id}")
def rename_custom_category(
    category_id: str,
    payload: CustomCategoryUpdate,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
) -> dict[str, Any]:
    _owned(db, user["id"], category_id)
    name = payload.name.strip()
    if not name:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "Give the category a name."
        )
    if _name_taken(db, user["id"], name, exclude=category_id):
        raise HTTPException(
            status.HTTP_409_CONFLICT, "A custom category with that name already exists."
        )

    now = now_iso()
    db.execute(
        "UPDATE custom_categories SET name = ?, updated_at = ? WHERE id = ? AND user_id = ?",
        (name, now, category_id, user["id"]),
    )
    log_sync_event(db, user["id"], "custom_category", category_id, "update", None, now)
    db.commit()

    row = _owned(db, user["id"], category_id)
    return _serialize(row, _items(db, cipher, category_id))


@router.delete("/{category_id}")
def delete_custom_category(
    category_id: str,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
) -> dict[str, Any]:
    _owned(db, user["id"], category_id)
    now = now_iso()
    db.execute(
        "UPDATE custom_categories SET deleted_at = ?, updated_at = ?"
        " WHERE id = ? AND user_id = ?",
        (now, now, category_id, user["id"]),
    )
    db.execute("DELETE FROM custom_category_items WHERE category_id = ?", (category_id,))
    log_sync_event(db, user["id"], "custom_category", category_id, "delete", None, now)
    db.commit()
    return {"deleted": True, "transactionsKept": True}


@router.post("/{category_id}/items")
def add_items(
    category_id: str,
    payload: CustomCategoryItemsIn,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
) -> dict[str, Any]:
    _owned(db, user["id"], category_id)
    now = now_iso()
    added = _attach(db, user["id"], category_id, payload.ids, now)
    log_sync_event(db, user["id"], "custom_category", category_id, "update", None, now)
    db.commit()

    row = _owned(db, user["id"], category_id)
    body = _serialize(row, _items(db, cipher, category_id))
    body["added"] = added
    return body


@router.patch("/{category_id}/items/{transaction_id}")
def set_item_adjustment(
    category_id: str,
    transaction_id: str,
    payload: CustomCategoryItemUpdate,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
) -> dict[str, Any]:
    _owned(db, user["id"], category_id)
    row = db.execute(
        "SELECT t.amount FROM custom_category_items i"
        " JOIN transactions t ON t.id = i.transaction_id"
        " WHERE i.category_id = ? AND i.transaction_id = ? AND t.user_id = ?"
        " AND t.deleted_at IS NULL",
        (category_id, transaction_id, user["id"]),
    ).fetchone()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Transaction is not in this category.")

    absolute = abs(int(row["amount"]))
    adjustment = int(payload.adjustment)
    if absolute + adjustment < 0:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Removing money cannot take a transaction below zero.",
        )

    now = now_iso()
    db.execute(
        "UPDATE custom_category_items SET adjustment = ?, updated_at = ?"
        " WHERE category_id = ? AND transaction_id = ?",
        (adjustment, now, category_id, transaction_id),
    )
    log_sync_event(db, user["id"], "custom_category", category_id, "update", None, now)
    db.commit()

    owned = _owned(db, user["id"], category_id)
    return _serialize(owned, _items(db, cipher, category_id))


@router.delete("/{category_id}/items/{transaction_id}")
def remove_item(
    category_id: str,
    transaction_id: str,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
) -> dict[str, Any]:
    _owned(db, user["id"], category_id)
    cursor = db.execute(
        "DELETE FROM custom_category_items WHERE category_id = ? AND transaction_id = ?"
        " AND transaction_id IN (SELECT id FROM transactions WHERE user_id = ?)",
        (category_id, transaction_id, user["id"]),
    )
    if cursor.rowcount == 0:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Transaction is not in this category.")
    log_sync_event(db, user["id"], "custom_category", category_id, "update", None, now_iso())
    db.commit()

    owned = _owned(db, user["id"], category_id)
    return _serialize(owned, _items(db, cipher, category_id))
