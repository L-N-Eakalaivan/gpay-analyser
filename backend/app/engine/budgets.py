"""Budget evaluation and suggestions (mirror of budgets.ts)."""
from __future__ import annotations

from typing import Any

from .analytics import days_in_month, end_of_month, month_of, start_of_month
from .text import js_round


def budget_status(
    transactions: list[dict[str, Any]],
    budgets: list[dict[str, Any]],
    month: str,
    ruleset: dict[str, Any],
    today: str | None = None,
) -> list[dict[str, Any]]:
    from datetime import date

    start, end = start_of_month(month), end_of_month(month)
    in_month = [
        t for t in transactions
        if t["type"] == "expense" and start <= t["date"] <= end
    ]

    today_value = today or date.today().isoformat()
    total_days = days_in_month(month)
    is_current = month_of(today_value) == month
    elapsed = int(today_value[8:10]) if is_current else total_days
    progress = max(1, min(total_days, elapsed)) / total_days

    out = []
    for budget in budgets:
        spent = sum(abs(int(t["amount"])) for t in in_month if t["category"] == budget["category"])
        definition = next((c for c in ruleset["categories"] if c["id"] == budget["category"]), {})
        limit = int(budget["limit"])
        remaining = limit - spent
        percent = round((spent / limit) * 100, 1) if limit > 0 else 0
        projected = js_round(spent / max(progress, 0.01)) if is_current else spent

        status = "healthy"
        if percent >= 100:
            status = "over"
        elif percent >= 80 or projected > limit:
            status = "watch"

        out.append({
            "budgetId": budget["id"],
            "category": budget["category"],
            "name": definition.get("name", budget["category"]),
            "color": definition.get("color", "#6B7280"),
            "limit": limit,
            "spent": spent,
            "remaining": remaining,
            "percentUsed": percent,
            "status": status,
            "projected": projected,
        })

    out.sort(key=lambda b: -b["percentUsed"])
    return out


def suggest_budgets(
    transactions: list[dict[str, Any]],
    ruleset: dict[str, Any],
    months: int = 3,
    today: str | None = None,
    round_to: int = 10000,
) -> list[dict[str, Any]]:
    from datetime import date

    # Anchor the window to the most recent transaction when no explicit date is
    # given, so historical statements still get useful suggestions.
    latest = max((t["date"] for t in transactions), default=None)
    today_value = today or latest or date.today().isoformat()
    year, mon = (int(p) for p in month_of(today_value).split("-"))
    total = year * 12 + (mon - 1) - months
    cutoff = f"{total // 12:04d}-{total % 12 + 1:02d}"

    pool = [t for t in transactions if t["type"] == "expense" and month_of(t["date"]) > cutoff]
    months_seen = len({month_of(t["date"]) for t in pool}) or 1
    totals: dict[str, int] = {}
    for txn in pool:
        totals[txn["category"]] = totals.get(txn["category"], 0) + abs(int(txn["amount"]))

    out = []
    for category, spent in totals.items():
        average = js_round(spent / months_seen)
        name = next((c["name"] for c in ruleset["categories"] if c["id"] == category), category)
        out.append({
            "category": category,
            "name": name,
            "average": average,
            "suggested": max(round_to, -(-average // round_to) * round_to),
        })
    out.sort(key=lambda item: -item["average"])
    return out
