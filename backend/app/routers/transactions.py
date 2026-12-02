"""Transaction listing, correction, deletion and re-categorisation."""
from __future__ import annotations

import re
import sqlite3
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status

from ..deps import get_cipher, get_current_user, get_db, get_ruleset
from ..engine import (
    detect_recurring,
    filter_facets,
    filter_transactions,
    recategorise,
    sort_transactions,
)
from ..schemas import CategoryUpdate, TransactionOut
from ..security import FieldCipher
from ..services.store import (
    corrections_for,
    list_transactions,
    log_sync_event,
    record_correction,
)

router = APIRouter(prefix="/api/transactions", tags=["transactions"])

# Built-in categories use the shared ruleset ids. Anything else is a label the
# user typed themselves, so it only has to read like a name.
CUSTOM_CATEGORY_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9 &_'()./\-]{0,39}")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def build_filters(
    date_from: str | None,
    date_to: str | None,
    search: str | None,
    category: list[str] | None,
    subcategory: list[str] | None,
    txn_type: list[str] | None,
    merchant: list[str] | None,
    account: list[str] | None,
    min_amount: int | None,
    max_amount: int | None,
    needs_review: bool,
    recurring_only: bool,
) -> dict[str, Any]:
    return {
        "from": date_from,
        "to": date_to,
        "search": search,
        "categories": category,
        "subcategories": subcategory,
        "types": txn_type,
        "merchants": merchant,
        "accounts": account,
        "minAmount": min_amount,
        "maxAmount": max_amount,
        "needsReview": needs_review,
        "recurringOnly": recurring_only,
    }


@router.get("", response_model=dict)
def list_transactions_endpoint(
    date_from: str | None = Query(default=None, alias="from"),
    date_to: str | None = Query(default=None, alias="to"),
    search: str | None = None,
    category: list[str] | None = Query(default=None),
    subcategory: list[str] | None = Query(default=None),
    txn_type: list[str] | None = Query(default=None, alias="type"),
    merchant: list[str] | None = Query(default=None),
    account: list[str] | None = Query(default=None),
    min_amount: int | None = Query(default=None, alias="minAmount"),
    max_amount: int | None = Query(default=None, alias="maxAmount"),
    needs_review: bool = Query(default=False, alias="needsReview"),
    recurring_only: bool = Query(default=False, alias="recurringOnly"),
    sort: str = Query(default="date"),
    direction: str = Query(default="desc"),
    limit: int = Query(default=100, ge=1, le=10000),
    offset: int = Query(default=0, ge=0),
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
) -> dict[str, Any]:
    rows = list_transactions(db, cipher, user["id"])
    recurring = {c["merchant"] for c in detect_recurring(rows)}
    filters = build_filters(
        date_from, date_to, search, category, subcategory, txn_type,
        merchant, account, min_amount, max_amount, needs_review, recurring_only,
    )
    filtered = filter_transactions(rows, filters, recurring)
    ordered = sort_transactions(filtered, sort, direction)

    totals = {
        "income": sum(t["amount"] for t in filtered if t["type"] == "income"),
        "expense": sum(abs(t["amount"]) for t in filtered if t["type"] == "expense"),
        "count": len(filtered),
    }

    return {
        "items": [TransactionOut(**t).model_dump() for t in ordered[offset:offset + limit]],
        "total": len(filtered),
        "totals": totals,
        "facets": filter_facets(rows),
        "recurringMerchants": sorted(recurring),
    }


@router.patch("/{transaction_id}", response_model=TransactionOut)
def update_category(
    transaction_id: str,
    payload: CategoryUpdate,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
    ruleset: dict = Depends(get_ruleset),
) -> TransactionOut:
    category = payload.category.strip()
    subcategory = payload.subcategory.strip() or "Needs Review"
    category_ids = {c["id"] for c in ruleset["categories"]}
    if category not in category_ids and CUSTOM_CATEGORY_NAME.fullmatch(category) is None:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Enter a category name of up to 40 characters using letters, numbers, spaces or & - _ . ( )",
        )

    row = db.execute(
        "SELECT id, merchant FROM transactions WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
        (transaction_id, user["id"]),
    ).fetchone()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Transaction not found.")

    now = _now()
    db.execute(
        "UPDATE transactions SET category = ?, subcategory = ?, source = 'manual',"
        " confidence = 1, updated_at = ? WHERE id = ? AND user_id = ?",
        (category, subcategory, now, transaction_id, user["id"]),
    )
    if payload.applyToMerchant:
        record_correction(db, user["id"], row["merchant"], category, subcategory, now)
    log_sync_event(db, user["id"], "transaction", transaction_id, "update", None, now)
    db.commit()

    updated = db.execute(
        "SELECT id FROM transactions WHERE id = ?", (transaction_id,)
    ).fetchone()
    assert updated is not None
    fresh = [t for t in list_transactions(db, cipher, user["id"]) if t["id"] == transaction_id]
    return TransactionOut(**fresh[0])


@router.delete("/{transaction_id}")
def delete_transaction(
    transaction_id: str,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
) -> dict[str, Any]:
    now = _now()
    cursor = db.execute(
        "UPDATE transactions SET deleted_at = ?, updated_at = ?"
        " WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
        (now, now, transaction_id, user["id"]),
    )
    if cursor.rowcount == 0:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Transaction not found.")
    log_sync_event(db, user["id"], "transaction", transaction_id, "delete", None, now)
    db.commit()
    return {"deleted": True}


@router.post("/recategorize")
def rerun_categorisation(
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
    ruleset: dict = Depends(get_ruleset),
) -> dict[str, Any]:
    rows = list_transactions(db, cipher, user["id"])
    corrections = corrections_for(db, user["id"])
    updated = recategorise(rows, ruleset, corrections)
    changes = 0
    now = _now()
    for before, after in zip(rows, updated):
        if before["category"] != after["category"] or before["subcategory"] != after["subcategory"]:
            changes += 1
            db.execute(
                "UPDATE transactions SET category = ?, subcategory = ?, merchant = ?, type = ?,"
                " source = ?, confidence = ?, updated_at = ? WHERE id = ? AND user_id = ?",
                (
                    after["category"], after["subcategory"], after["merchant"], after["type"],
                    after["source"], after["confidence"], now, after["id"], user["id"],
                ),
            )
            log_sync_event(db, user["id"], "transaction", after["id"], "update", None, now)
    db.commit()
    return {"updated": changes, "checked": len(rows)}
