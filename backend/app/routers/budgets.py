"""Budget management."""
from __future__ import annotations

import sqlite3
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status

from ..deps import get_cipher, get_current_user, get_db, get_ruleset
from ..engine import budget_status, suggest_budgets
from ..schemas import BudgetIn, BudgetOut
from ..security import FieldCipher
from ..services.store import budget_rows, list_transactions, log_sync_event

router = APIRouter(prefix="/api/budgets", tags=["budgets"])


def _now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


@router.get("")
def list_budgets(
    month: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}$"),
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
    ruleset: dict = Depends(get_ruleset),
) -> dict[str, Any]:
    budgets = budget_rows(db, user["id"])
    rows = list_transactions(db, cipher, user["id"])
    target = month or datetime.now(timezone.utc).strftime("%Y-%m")
    return {
        "budgets": budgets,
        "status": budget_status(rows, budgets, target, ruleset),
        "month": target,
        "suggestions": suggest_budgets(rows, ruleset),
    }


@router.put("", response_model=BudgetOut)
def upsert_budget(
    payload: BudgetIn,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    ruleset: dict = Depends(get_ruleset),
) -> BudgetOut:
    category_ids = {c["id"] for c in ruleset["categories"]}
    if payload.category not in category_ids:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Unknown category.")

    now = _now()
    existing = db.execute(
        "SELECT id FROM budgets WHERE user_id = ? AND category = ?",
        (user["id"], payload.category),
    ).fetchone()

    if existing:
        budget_id = existing["id"]
        db.execute(
            "UPDATE budgets SET limit_paise = ?, updated_at = ?, deleted_at = NULL"
            " WHERE id = ? AND user_id = ?",
            (payload.limit, now, budget_id, user["id"]),
        )
    else:
        budget_id = str(uuid.uuid4())
        db.execute(
            "INSERT INTO budgets (id, user_id, category, limit_paise, created_at, updated_at)"
            " VALUES (?, ?, ?, ?, ?, ?)",
            (budget_id, user["id"], payload.category, payload.limit, now, now),
        )
    log_sync_event(db, user["id"], "budget", budget_id, "upsert", None, now)
    db.commit()

    return BudgetOut(id=budget_id, category=payload.category, limit=payload.limit, createdAt=now, updatedAt=now)


@router.delete("/{budget_id}")
def delete_budget(
    budget_id: str,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
) -> dict[str, Any]:
    now = _now()
    cursor = db.execute(
        "UPDATE budgets SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
        (now, now, budget_id, user["id"]),
    )
    if cursor.rowcount == 0:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Budget not found.")
    log_sync_event(db, user["id"], "budget", budget_id, "delete", None, now)
    db.commit()
    return {"deleted": True}
