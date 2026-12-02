"""Reporting analytics.

The aggregation rules match ``shared/engine/src/analytics.ts`` exactly (paise
integers, transfers excluded from income/expense). Pandas is used for grouping
and for the CSV/report exports.
"""
from __future__ import annotations

from datetime import date, timedelta
from typing import Any, Iterable

import pandas as pd

from .recurring import detect_recurring
from .text import js_round

TRANSFER = "transfer"


def month_of(iso: str) -> str:
    return iso[:7]


def days_in_month(month: str) -> int:
    year, mon = (int(p) for p in month.split("-"))
    if mon == 12:
        return 31
    return (date(year, mon + 1, 1) - timedelta(days=1)).day


def add_days(iso: str, days: int) -> str:
    return (date.fromisoformat(iso) + timedelta(days=days)).isoformat()


def start_of_month(month: str) -> str:
    return f"{month}-01"


def end_of_month(month: str) -> str:
    return f"{month}-{days_in_month(month):02d}"


def today_iso() -> str:
    return date.today().isoformat()


def to_frame(transactions: Iterable[dict[str, Any]]) -> pd.DataFrame:
    rows = list(transactions)
    if not rows:
        return pd.DataFrame(columns=[
            "id", "date", "month", "amount", "abs_amount", "category", "subcategory",
            "merchant", "type", "account", "description", "notes",
        ])
    frame = pd.DataFrame(rows)
    frame["amount"] = frame["amount"].astype("int64")
    frame["abs_amount"] = frame["amount"].abs()
    frame["month"] = frame["date"].str.slice(0, 7)
    if "notes" not in frame:
        frame["notes"] = None
    if "account" not in frame:
        frame["account"] = None
    return frame


def summarize(transactions: list[dict[str, Any]]) -> dict[str, Any]:
    frame = to_frame(transactions)
    expenses = frame[frame["type"] == "expense"]
    incomes = frame[frame["type"] == "income"]

    expense = int(expenses["abs_amount"].sum()) if not expenses.empty else 0
    income = int(incomes["amount"].sum()) if not incomes.empty else 0
    net = income - expense

    largest = 0
    largest_merchant = ""
    if not expenses.empty:
        row = expenses.loc[expenses["abs_amount"].idxmax()]
        largest = int(row["abs_amount"])
        largest_merchant = str(row["merchant"])

    return {
        "income": income,
        "expense": expense,
        "net": net,
        "savingsRate": round((net / income) * 100, 2) if income > 0 else 0,
        "count": int(len(expenses) + len(incomes)),
        "averageExpense": js_round(expense / len(expenses)) if len(expenses) else 0,
        "largestExpense": largest,
        "largestExpenseMerchant": largest_merchant,
        "uncategorisedCount": int((frame["category"] == "uncategorised").sum()),
        "transfers": int((frame["type"] == TRANSFER).sum()),
    }


def category_breakdown(
    transactions: list[dict[str, Any]],
    ruleset: dict[str, Any],
    kind: str = "expense",
) -> list[dict[str, Any]]:
    frame = to_frame(transactions)
    pool = frame[frame["type"] == kind]
    defs = {c["id"]: c for c in ruleset["categories"]}

    if pool.empty:
        return []

    grouped = pool.groupby("category")["abs_amount"].agg(["sum", "count"]).reset_index()
    grand = int(grouped["sum"].sum())
    out = []
    for _, row in grouped.iterrows():
        category_id = str(row["category"])
        definition = defs.get(category_id, {})
        total = int(row["sum"])
        out.append({
            "category": category_id,
            "name": definition.get("name", category_id),
            "color": definition.get("color", "#6B7280"),
            "total": total,
            "count": int(row["count"]),
            "share": round((total / grand) * 100, 2) if grand else 0,
        })
    out.sort(key=lambda item: (-item["total"], item["category"]))
    return out


def monthly_totals(transactions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    frame = to_frame(transactions)
    pool = frame[frame["type"] != TRANSFER]
    if pool.empty:
        return []

    out = []
    for month, group in pool.groupby("month"):
        income = int(group.loc[group["type"] == "income", "amount"].sum())
        expense = int(group.loc[group["type"] == "expense", "abs_amount"].sum())
        out.append({
            "month": str(month),
            "income": income,
            "expense": expense,
            "net": income - expense,
            "count": int(len(group)),
        })
    out.sort(key=lambda item: item["month"])
    return out


def merchant_analysis(transactions: list[dict[str, Any]], limit: int = 20) -> list[dict[str, Any]]:
    frame = to_frame(transactions)
    pool = frame[frame["type"] == "expense"]
    if pool.empty:
        return []

    grand = int(pool["abs_amount"].sum())
    grouped = pool.groupby("merchant").agg(
        total=("abs_amount", "sum"),
        count=("abs_amount", "size"),
        first=("date", "min"),
        last=("date", "max"),
    ).reset_index()

    out = []
    for _, row in grouped.iterrows():
        merchant = str(row["merchant"])
        subset = pool[pool["merchant"] == merchant]
        known = subset[subset["category"] != "uncategorised"]
        category = str(known["category"].iloc[0]) if not known.empty else str(subset["category"].iloc[0])
        total = int(row["total"])
        out.append({
            "merchant": merchant,
            "category": category,
            "total": total,
            "count": int(row["count"]),
            "average": js_round(total / int(row["count"])),
            "firstDate": str(row["first"]),
            "lastDate": str(row["last"]),
            "share": round((total / grand) * 100, 2) if grand else 0,
        })
    out.sort(key=lambda item: (-item["total"], item["merchant"]))
    return out[:limit]


def daily_series(transactions: list[dict[str, Any]], start: str | None = None, end: str | None = None) -> list[dict[str, Any]]:
    if not transactions:
        return []
    dates = sorted(t["date"] for t in transactions)
    first = start or dates[0]
    last = end or dates[-1]

    points: dict[str, dict[str, Any]] = {}
    for txn in transactions:
        if txn["type"] == TRANSFER:
            continue
        point = points.setdefault(txn["date"], {"date": txn["date"], "expense": 0, "income": 0})
        if txn["type"] == "expense":
            point["expense"] += abs(int(txn["amount"]))
        else:
            point["income"] += int(txn["amount"])

    out = []
    cursor = first
    guard = 0
    while cursor <= last and guard < 4000:
        out.append(points.get(cursor, {"date": cursor, "expense": 0, "income": 0}))
        cursor = add_days(cursor, 1)
        guard += 1
    return out


def category_trend(
    transactions: list[dict[str, Any]],
    ruleset: dict[str, Any],
    max_series: int = 6,
) -> dict[str, Any]:
    months = [m["month"] for m in monthly_totals(transactions)]
    if not months:
        return {"months": [], "series": []}

    totals = category_breakdown(transactions, ruleset, "expense")
    chosen = totals[:max_series]
    rest = totals[max_series:]

    frame = to_frame(transactions)
    pool = frame[frame["type"] == "expense"]

    series = []
    for cat in chosen:
        subset = pool[pool["category"] == cat["category"]]
        by_month = subset.groupby("month")["abs_amount"].sum().to_dict()
        series.append({
            "category": cat["category"],
            "name": cat["name"],
            "color": cat["color"],
            "values": [int(by_month.get(month, 0)) for month in months],
        })

    if rest:
        ids = {c["category"] for c in rest}
        subset = pool[pool["category"].isin(ids)]
        by_month = subset.groupby("month")["abs_amount"].sum().to_dict()
        series.append({
            "category": "other",
            "name": "Other",
            "color": "#64748B",
            "values": [int(by_month.get(month, 0)) for month in months],
        })

    return {"months": months, "series": series}


def build_analytics(
    transactions: list[dict[str, Any]],
    ruleset: dict[str, Any],
    today: str | None = None,
    top_merchants: int = 20,
) -> dict[str, Any]:
    today_value = today or today_iso()
    current_month = month_of(today_value)
    months = monthly_totals(transactions)
    index = next((i for i, m in enumerate(months) if m["month"] == current_month), -1)
    previous = months[index - 1] if index > 0 else None

    expenses = [t for t in transactions if t["type"] == "expense"]
    top = sorted(expenses, key=lambda t: abs(int(t["amount"])), reverse=True)[:10]

    return {
        "summary": summarize(transactions),
        "expenses": category_breakdown(transactions, ruleset, "expense"),
        "income": category_breakdown(transactions, ruleset, "income"),
        "months": months,
        "merchants": merchant_analysis(transactions, top_merchants),
        "daily": daily_series(transactions),
        "weekday": weekday_pattern(transactions),
        "trend": category_trend(transactions, ruleset),
        "recurring": detect_recurring(transactions, today=today_value),
        "topExpenses": top,
        "currentMonth": current_month,
        "previousMonth": previous,
    }


def weekday_pattern(transactions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    labels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
    buckets = [{"label": label, "total": 0, "count": 0} for label in labels]
    for txn in transactions:
        if txn["type"] != "expense":
            continue
        idx = date.fromisoformat(txn["date"]).weekday()
        # Python: Monday=0 → convert to Sunday-first, matching JS getUTCDay().
        js_index = (idx + 1) % 7
        buckets[js_index]["total"] += abs(int(txn["amount"]))
        buckets[js_index]["count"] += 1
    return buckets
