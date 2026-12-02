"""Analytics and report endpoints."""
from __future__ import annotations

import sqlite3
from typing import Any

from fastapi import APIRouter, Depends, Query

from ..deps import get_cipher, get_current_user, get_db, get_ruleset
from ..engine import (
    build_analytics,
    budget_status,
    category_breakdown,
    monthly_totals,
    summarize,
)
from ..security import FieldCipher
from ..services.store import budget_rows, list_transactions

router = APIRouter(prefix="/api", tags=["analytics"])


def _load(transactions: list[dict[str, Any]], date_from: str | None, date_to: str | None) -> list[dict[str, Any]]:
    out = transactions
    if date_from:
        out = [t for t in out if t["date"] >= date_from]
    if date_to:
        out = [t for t in out if t["date"] <= date_to]
    return out


@router.get("/analytics")
def get_analytics(
    date_from: str | None = Query(default=None, alias="from"),
    date_to: str | None = Query(default=None, alias="to"),
    today: str | None = None,
    month: str | None = None,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
    ruleset: dict = Depends(get_ruleset),
) -> dict[str, Any]:
    rows = _load(list_transactions(db, cipher, user["id"]), date_from, date_to)
    analytics = build_analytics(rows, ruleset, today=today)
    target_month = month or analytics["currentMonth"]
    budgets = budget_rows(db, user["id"])
    analytics["budgets"] = budget_status(rows, budgets, target_month, ruleset, today=today)
    analytics["budgetMonth"] = target_month
    return analytics


@router.get("/reports/monthly")
def monthly_report(
    month: str = Query(..., pattern=r"^\d{4}-\d{2}$"),
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
    ruleset: dict = Depends(get_ruleset),
) -> dict[str, Any]:
    rows = list_transactions(db, cipher, user["id"])
    month_rows = [t for t in rows if t["date"].startswith(month)]
    analytics = build_analytics(month_rows, ruleset)

    previous_month = monthly_totals(rows)
    index = next((i for i, m in enumerate(previous_month) if m["month"] == month), -1)
    previous = previous_month[index - 1] if index > 0 else None

    return {
        "month": month,
        "summary": summarize(month_rows),
        "categories": category_breakdown(month_rows, ruleset, "expense"),
        "income": category_breakdown(month_rows, ruleset, "income"),
        "merchants": analytics["merchants"],
        "recurring": analytics["recurring"],
        "daily": analytics["daily"],
        "previous": previous,
        "transactionCount": len(month_rows),
        "budgets": budget_status(rows, budget_rows(db, user["id"]), month, ruleset),
    }


@router.get("/reports/yearly")
def yearly_report(
    year: str = Query(..., pattern=r"^\d{4}$"),
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
    ruleset: dict = Depends(get_ruleset),
) -> dict[str, Any]:
    rows = [t for t in list_transactions(db, cipher, user["id"]) if t["date"].startswith(year)]
    analytics = build_analytics(rows, ruleset)
    return {
        "year": year,
        "summary": analytics["summary"],
        "months": analytics["months"],
        "categories": analytics["expenses"],
        "merchants": analytics["merchants"],
        "recurring": analytics["recurring"],
        "transactionCount": len(rows),
    }
