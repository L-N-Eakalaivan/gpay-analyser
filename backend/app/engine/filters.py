"""Advanced filtering and sorting (mirror of filters.ts)."""
from __future__ import annotations

from typing import Any, Iterable

from .text import normalize_text


def matches_filter(
    txn: dict[str, Any],
    filters: dict[str, Any],
    recurring_merchants: set[str] | None = None,
) -> bool:
    if filters.get("from") and txn["date"] < filters["from"]:
        return False
    if filters.get("to") and txn["date"] > filters["to"]:
        return False

    types = filters.get("types") or []
    if types and txn["type"] not in types:
        return False
    categories = filters.get("categories") or []
    if categories and txn["category"] not in categories:
        return False
    subcategories = filters.get("subcategories") or []
    if subcategories and txn["subcategory"] not in subcategories:
        return False
    merchants = filters.get("merchants") or []
    if merchants and txn["merchant"] not in merchants:
        return False
    accounts = filters.get("accounts") or []
    if accounts and (txn.get("account") or "") not in accounts:
        return False
    if filters.get("needsReview") and txn["category"] != "uncategorised":
        return False
    if filters.get("recurringOnly"):
        if not recurring_merchants or txn["merchant"] not in recurring_merchants:
            return False

    magnitude = abs(int(txn["amount"]))
    min_amount = filters.get("minAmount")
    max_amount = filters.get("maxAmount")
    if min_amount is not None and magnitude < int(min_amount):
        return False
    if max_amount is not None and magnitude > int(max_amount):
        return False

    search = (filters.get("search") or "").strip()
    if search:
        needle = normalize_text(search)
        if needle:
            haystack = normalize_text(" ".join([
                txn.get("description") or "",
                txn.get("merchant") or "",
                txn.get("category") or "",
                txn.get("subcategory") or "",
                txn.get("notes") or "",
                txn.get("account") or "",
                f"{magnitude / 100:.2f}",
            ]))
            if needle not in haystack:
                return False
    return True


def filter_transactions(
    transactions: Iterable[dict[str, Any]],
    filters: dict[str, Any] | None = None,
    recurring_merchants: set[str] | None = None,
) -> list[dict[str, Any]]:
    active = filters or {}
    return [t for t in transactions if matches_filter(t, active, recurring_merchants)]


def sort_transactions(
    transactions: list[dict[str, Any]],
    field: str = "date",
    direction: str = "desc",
) -> list[dict[str, Any]]:
    if field == "amount":
        key = lambda t: abs(int(t["amount"]))  # noqa: E731
    elif field == "merchant":
        key = lambda t: (str(t["merchant"]), t["date"])  # noqa: E731
    elif field == "category":
        key = lambda t: (str(t["category"]), t["date"])  # noqa: E731
    elif field == "description":
        key = lambda t: str(t["description"])  # noqa: E731
    else:
        key = lambda t: (t["date"], t.get("time") or "")  # noqa: E731
    return sorted(transactions, key=key, reverse=direction == "desc")


def filter_facets(transactions: list[dict[str, Any]]) -> dict[str, Any]:
    def count(values: Iterable[str]) -> list[dict[str, Any]]:
        tally: dict[str, int] = {}
        for value in values:
            tally[value] = tally.get(value, 0) + 1
        return [
            {"value": value, "count": n}
            for value, n in sorted(tally.items(), key=lambda kv: (-kv[1], kv[0]))
        ]

    dates = sorted(t["date"] for t in transactions)
    amounts = [abs(int(t["amount"])) for t in transactions]
    return {
        "categories": count(t["category"] for t in transactions),
        "merchants": count(t["merchant"] for t in transactions),
        "accounts": [a for a in count(t.get("account") or "" for t in transactions) if a["value"]],
        "subcategories": count(t["subcategory"] for t in transactions),
        "minDate": dates[0] if dates else None,
        "maxDate": dates[-1] if dates else None,
        "amountRange": {
            "min": min(amounts) if amounts else 0,
            "max": max(amounts) if amounts else 0,
        },
    }
