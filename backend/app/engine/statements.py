"""Statement-library analytics — Python mirror of ``shared/engine/src/statements.ts``.

Selecting multiple statements must never double-count a payment, so every total
here is computed over deduplicated rows. ``shared/fixtures/statements-golden.json``
is produced by the TypeScript engine and asserted by ``tests/test_golden.py``.
"""
from __future__ import annotations

import re
from datetime import date, timedelta
from typing import Any, Iterable

from .analytics import category_breakdown, merchant_analysis, monthly_totals
from .text import js_round, normalize_description

REFUND_PATTERN = re.compile(r"REFUND|REVERSAL|REVERSED|CASHBACK|CHARGEBACK|RETURN")
TRANSFER = "transfer"


def is_refund(txn: dict[str, Any]) -> bool:
    if txn.get("type") != "income":
        return False
    haystack = txn.get("normalized") or normalize_description(txn.get("description", ""))
    return bool(REFUND_PATTERN.search(haystack))


def median(values: list[int]) -> int:
    if not values:
        return 0
    ordered = sorted(values)
    mid = len(ordered) // 2
    if len(ordered) % 2 == 0:
        return js_round((ordered[mid - 1] + ordered[mid]) / 2)
    return ordered[mid]


def week_start(iso: str) -> str:
    day = date.fromisoformat(iso)
    return (day - timedelta(days=day.weekday())).isoformat()


def days_between(start: str, end: str) -> int:
    return max(0, (date.fromisoformat(end) - date.fromisoformat(start)).days + 1)


def compute_statement_stats(statement_id: str, transactions: list[dict[str, Any]]) -> dict[str, Any]:
    income = 0
    expense = 0
    refunds = 0
    first: str | None = None
    last: str | None = None

    for txn in transactions:
        amount = int(txn["amount"])
        if txn["type"] == "income":
            income += amount
            if is_refund(txn):
                refunds += amount
        elif txn["type"] == "expense":
            expense += abs(amount)
        day = txn["date"]
        if first is None or day < first:
            first = day
        if last is None or day > last:
            last = day

    return {
        "id": statement_id,
        "count": len(transactions),
        "income": income,
        "expense": expense,
        "net": income - expense,
        "refunds": refunds,
        "from": first,
        "to": last,
    }


def dedupe_selection(
    transactions: Iterable[dict[str, Any]],
    statement_ids: Iterable[str],
) -> dict[str, Any]:
    allowed = set(statement_ids)
    pool = [t for t in transactions if t.get("statementId") and t["statementId"] in allowed]
    pool.sort(key=lambda t: (t["date"], t.get("statementId") or "", t["id"]))

    by_ref: dict[str, list[dict[str, Any]]] = {}
    by_fingerprint: dict[str, list[dict[str, Any]]] = {}
    unique: list[dict[str, Any]] = []
    duplicates: list[dict[str, Any]] = []

    def register(txn: dict[str, Any]) -> None:
        ref = (txn.get("reference") or "").strip()
        if len(ref) >= 6:
            by_ref.setdefault(ref, []).append(txn)
        by_fingerprint.setdefault(txn["fingerprint"], []).append(txn)

    for txn in pool:
        ref = (txn.get("reference") or "").strip()
        match: dict[str, Any] | None = None
        reason = "fingerprint"

        if len(ref) >= 6:
            match = next(
                (t for t in by_ref.get(ref, []) if t.get("statementId") != txn.get("statementId")),
                None,
            )
            if match is not None:
                reason = "reference"
        if match is None:
            match = next(
                (
                    t
                    for t in by_fingerprint.get(txn["fingerprint"], [])
                    if t.get("statementId") != txn.get("statementId")
                ),
                None,
            )
            reason = "fingerprint"

        if match is not None:
            duplicates.append({
                "transactionId": txn["id"],
                "keptId": match["id"],
                "reason": reason,
                "statementId": txn.get("statementId") or "",
                "matchedStatementId": match.get("statementId") or "",
                "date": txn["date"],
                "amount": int(txn["amount"]),
                "merchant": txn["merchant"],
            })
            continue

        unique.append(txn)
        register(txn)

    return {"unique": unique, "duplicates": duplicates}


def _overlaps(statements: list[dict[str, Any]], stats: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    out = []
    for i in range(len(statements)):
        for j in range(i + 1, len(statements)):
            a = stats.get(statements[i]["id"])
            b = stats.get(statements[j]["id"])
            if not a or not b or not a["from"] or not a["to"] or not b["from"] or not b["to"]:
                continue
            start = max(a["from"], b["from"])
            end = min(a["to"], b["to"])
            if start > end:
                continue
            out.append({
                "aId": a["id"],
                "bId": b["id"],
                "from": start,
                "to": end,
                "days": days_between(start, end),
            })
    out.sort(key=lambda x: (x["from"], x["aId"]))
    return out


def summarise_selection(transactions: list[dict[str, Any]]) -> dict[str, Any]:
    expenses = [t for t in transactions if t["type"] == "expense"]
    incomes = [t for t in transactions if t["type"] == "income"]
    transfers = [t for t in transactions if t["type"] == TRANSFER]
    refunds_txns = [t for t in transactions if is_refund(t)]

    sent = sum(abs(int(t["amount"])) for t in expenses)
    income = sum(int(t["amount"]) for t in incomes)
    refunds = sum(int(t["amount"]) for t in refunds_txns)
    transfer_total = sum(abs(int(t["amount"])) for t in transfers)

    magnitudes = [
        {"amount": abs(int(t["amount"])), "merchant": t["merchant"], "date": t["date"], "type": t["type"]}
        for t in transactions
        if t["type"] != TRANSFER
    ]
    ordered = sorted(magnitudes, key=lambda item: item["amount"])
    average = js_round(sum(item["amount"] for item in magnitudes) / len(magnitudes)) if magnitudes else 0

    return {
        "income": income,
        "sent": sent,
        "refunds": refunds,
        "expensesAfterRefunds": sent - refunds,
        "net": income - sent,
        "count": len(transactions),
        "average": average,
        "median": median([item["amount"] for item in magnitudes]),
        "highest": ordered[-1] if ordered else None,
        "lowest": ordered[0] if ordered else None,
        "incomingCount": len(incomes),
        "outgoingCount": len(expenses),
        "transfers": len(transfers),
        "transferTotal": transfer_total,
        "refundCount": len(refunds_txns),
    }


def weekly_series(transactions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    buckets: dict[str, dict[str, Any]] = {}
    for txn in transactions:
        if txn["type"] == TRANSFER:
            continue
        week = week_start(txn["date"])
        bucket = buckets.setdefault(week, {"week": week, "expense": 0, "income": 0})
        if txn["type"] == "expense":
            bucket["expense"] += abs(int(txn["amount"]))
        else:
            bucket["income"] += int(txn["amount"])
    return [buckets[key] for key in sorted(buckets)]


def _daily_series(transactions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if not transactions:
        return []
    dates = sorted(t["date"] for t in transactions)
    start = date.fromisoformat(dates[0])
    end = date.fromisoformat(dates[-1])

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
    cursor = start
    guard = 0
    while cursor <= end and guard < 4000:
        iso = cursor.isoformat()
        out.append(points.get(iso, {"date": iso, "expense": 0, "income": 0}))
        cursor += timedelta(days=1)
        guard += 1
    return out


def analyze_selection(
    transactions: list[dict[str, Any]],
    ruleset: dict[str, Any],
    statements: list[dict[str, Any]] | None = None,
    statement_ids: list[str] | None = None,
) -> dict[str, Any]:
    statements = statements or []
    ids = statement_ids if statement_ids is not None else [s["id"] for s in statements]
    deduped = dedupe_selection(transactions, ids)
    unique = deduped["unique"]
    duplicates = deduped["duplicates"]

    statement_stats = [
        compute_statement_stats(meta["id"], [t for t in unique if t.get("statementId") == meta["id"]])
        for meta in statements
    ]
    stats_by_id = {s["id"]: s for s in statement_stats}
    dates = sorted(t["date"] for t in unique)

    return {
        "summary": summarise_selection(unique),
        "categories": category_breakdown(unique, ruleset, "expense"),
        "incomeCategories": category_breakdown(unique, ruleset, "income"),
        "merchants": merchant_analysis(unique, 50),
        "daily": _daily_series(unique),
        "weekly": weekly_series(unique),
        "monthly": monthly_totals(unique),
        "statements": statement_stats,
        "overlap": _overlaps(statements, stats_by_id),
        "duplicates": duplicates,
        "duplicateCount": len(duplicates),
        "from": dates[0] if dates else None,
        "to": dates[-1] if dates else None,
    }


def _percent_change(base: int, value: int) -> float | None:
    if base == 0:
        return 0.0 if value == 0 else None
    return round(((value - base) / abs(base)) * 100, 2)


def compare_selections(
    entries: list[dict[str, Any]],
    ruleset: dict[str, Any],
) -> dict[str, Any]:
    analysed = []
    for entry in entries:
        ids: list[str] = []
        for txn in entry["transactions"]:
            sid = txn.get("statementId") or ""
            if sid not in ids:
                ids.append(sid)
        unique = dedupe_selection(entry["transactions"], ids)["unique"]
        analysed.append({
            "entry": entry,
            "summary": summarise_selection(unique),
            "categories": category_breakdown(unique, ruleset, "expense"),
            "merchants": merchant_analysis(unique, 12),
            "months": monthly_totals(unique),
        })

    base = analysed[0]["summary"] if analysed else None

    def metric(key: str, label: str, unit: str, pick) -> dict[str, Any]:
        values = [pick(item) for item in analysed]
        base_value = pick(analysed[0]) if base else 0
        return {
            "key": key,
            "label": label,
            "unit": unit,
            "values": values,
            "changePct": [_percent_change(base_value, value) for value in values],
        }

    metrics = [
        metric("income", "Money received", "paise", lambda a: a["summary"]["income"]),
        metric("sent", "Money sent", "paise", lambda a: a["summary"]["sent"]),
        metric("net", "Net cash flow", "paise", lambda a: a["summary"]["net"]),
        metric("count", "Transactions", "count", lambda a: a["summary"]["count"]),
        metric("average", "Average transaction", "paise", lambda a: a["summary"]["average"]),
        metric("refunds", "Refunds", "paise", lambda a: a["summary"]["refunds"]),
        metric("merchants", "Distinct merchants", "count", lambda a: len(a["merchants"])),
    ]

    category_rows: dict[str, dict[str, Any]] = {}
    for index, item in enumerate(analysed):
        for cat in item["categories"]:
            row = category_rows.setdefault(cat["category"], {
                "name": cat["name"],
                "color": cat["color"],
                "totals": [0] * len(analysed),
                "counts": [0] * len(analysed),
            })
            row["totals"][index] += cat["total"]
            row["counts"][index] += cat["count"]

    categories = []
    for category, row in category_rows.items():
        grand = sum(row["totals"])
        categories.append({
            "category": category,
            "name": row["name"],
            "color": row["color"],
            "values": [
                {
                    "total": total,
                    "count": row["counts"][i],
                    "share": round((total / grand) * 100, 2) if grand else 0,
                }
                for i, total in enumerate(row["totals"])
            ],
        })
    categories.sort(
        key=lambda c: (
            -sum(v["total"] for v in c["values"]),
            c["category"],
        )
    )

    merchant_names: list[str] = []
    for item in analysed:
        for merchant in item["merchants"]:
            if merchant["merchant"] not in merchant_names:
                merchant_names.append(merchant["merchant"])

    merchants = []
    for name in merchant_names[:25]:
        values = []
        for item in analysed:
            found = next((m for m in item["merchants"] if m["merchant"] == name), None)
            values.append({
                "total": found["total"] if found else 0,
                "count": found["count"] if found else 0,
            })
        merchants.append({"merchant": name, "values": values})

    all_months = sorted({m["month"] for item in analysed for m in item["months"]})

    return {
        "entries": [
            {
                "id": item["entry"]["id"],
                "name": item["entry"]["name"],
                "summary": item["summary"],
                "count": item["summary"]["count"],
                "months": item["months"],
            }
            for item in analysed
        ],
        "metrics": metrics,
        "categories": categories,
        "merchants": merchants,
        "months": {
            "months": all_months,
            "series": [
                {
                    "id": item["entry"]["id"],
                    "name": item["entry"]["name"],
                    "values": [
                        next((m["expense"] for m in item["months"] if m["month"] == month), 0)
                        for month in all_months
                    ],
                }
                for item in analysed
            ],
        },
        "allMonths": all_months,
    }
