"""The shared processing pipeline (mirror of shared/engine/src/pipeline.ts)."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Iterable

from .categories import categorize, learn_merchant_rules
from .text import fingerprint, hash64, normalize_description


def _now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def split_duplicates(
    incoming: list[dict[str, Any]],
    existing: Iterable[dict[str, Any]] = (),
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Duplicate detection identical to the TypeScript implementation."""
    seen: list[dict[str, Any]] = []
    seen_refs: set[str] = set()

    for target in existing:
        bucket = next((b for b in seen if b["fingerprint"] == target["fingerprint"]), None)
        if bucket:
            bucket["count"] += 1
        else:
            seen.append({"fingerprint": target["fingerprint"], "count": 1})
        ref = (target.get("reference") or "").strip()
        if ref:
            seen_refs.add(ref)

    unique: list[dict[str, Any]] = []
    duplicates: list[dict[str, Any]] = []

    for txn in incoming:
        normalized = normalize_description(txn["description"])
        fp = fingerprint(txn["date"], int(txn["amount"]), normalized)
        ref = (txn.get("reference") or "").strip()

        if ref and len(ref) >= 6 and ref in seen_refs:
            duplicates.append({"transaction": txn, "reason": "reference"})
            continue

        bucket = next((b for b in seen if b["fingerprint"] == fp), None)
        if bucket and bucket["count"] > 0:
            bucket["count"] -= 1
            duplicates.append({"transaction": txn, "reason": "fingerprint"})
            continue

        if not bucket:
            seen.append({"fingerprint": fp, "count": 0})
        unique.append(txn)

    return unique, duplicates


def process_transactions(
    raw: list[dict[str, Any]],
    ruleset: dict[str, Any],
    existing: Iterable[dict[str, Any]] = (),
    corrections: list[dict[str, str]] | None = None,
    statement_id: str | None = None,
    now: str | None = None,
) -> dict[str, Any]:
    """raw rows → normalise → categorise → fingerprint → dedupe."""
    timestamp = now or _now()
    learned = learn_merchant_rules(corrections or [])

    filtered = [
        t for t in raw
        if t.get("date") and isinstance(t.get("amount"), (int, float))
    ]
    ordered = sorted(filtered, key=lambda t: t["date"])
    unique, duplicates = split_duplicates(ordered, existing)

    counters: dict[str, int] = {}
    transactions: list[dict[str, Any]] = []

    for item in unique:
        normalized = normalize_description(item["description"])
        fp = fingerprint(item["date"], int(item["amount"]), normalized)
        ordinal = counters.get(fp, 0)
        counters[fp] = ordinal + 1
        result = categorize(item["description"], int(item["amount"]), ruleset, learned)

        transactions.append({
            "id": f"txn_{hash64(f'{fp}#{ordinal}')}",
            "date": item["date"],
            "time": item.get("time"),
            "description": item["description"],
            "amount": int(item["amount"]),
            "account": item.get("account"),
            "method": item.get("method"),
            "reference": item.get("reference"),
            "status": item.get("status"),
            "normalized": normalized,
            "merchant": result.merchant,
            "category": result.category,
            "subcategory": result.subcategory,
            "type": result.type,
            "fingerprint": fp,
            "source": result.source,
            "confidence": round(result.confidence, 2),
            "statementId": statement_id,
            "notes": None,
            "createdAt": timestamp,
            "updatedAt": timestamp,
        })

    total_expense = sum(abs(t["amount"]) for t in transactions if t["type"] == "expense")
    total_income = sum(t["amount"] for t in transactions if t["type"] == "income")

    return {
        "transactions": transactions,
        "duplicates": duplicates,
        "stats": {
            "parsed": len(raw),
            "imported": len(transactions),
            "duplicates": len(duplicates),
            "uncategorised": sum(1 for t in transactions if t["category"] == ruleset["defaultCategory"]),
            "totalExpense": total_expense,
            "totalIncome": total_income,
        },
    }


def import_statement(
    parsed: dict[str, Any],
    ruleset: dict[str, Any],
    existing: Iterable[dict[str, Any]] = (),
    statement_id: str | None = None,
    now: str | None = None,
) -> dict[str, Any]:
    batch = process_transactions(
        parsed["transactions"], ruleset, existing=existing, statement_id=statement_id, now=now
    )
    batch["issues"] = parsed["issues"]
    batch["meta"] = parsed["meta"]
    return batch


def apply_category_change(transaction: dict[str, Any], category: str, subcategory: str, now: str | None = None) -> dict[str, Any]:
    updated = dict(transaction)
    updated.update({
        "category": category,
        "subcategory": subcategory,
        "source": "manual",
        "confidence": 1,
        "updatedAt": now or _now(),
    })
    return updated


def recategorise(
    transactions: list[dict[str, Any]],
    ruleset: dict[str, Any],
    corrections: list[dict[str, str]] | None = None,
) -> list[dict[str, Any]]:
    learned = learn_merchant_rules(corrections or [])
    out: list[dict[str, Any]] = []
    for txn in transactions:
        if txn.get("source") == "manual":
            out.append(txn)
            continue
        result = categorize(txn["description"], int(txn["amount"]), ruleset, learned)
        updated = dict(txn)
        updated.update({
            "category": result.category,
            "subcategory": result.subcategory,
            "merchant": result.merchant,
            "type": result.type,
            "source": result.source,
            "confidence": round(result.confidence, 2),
        })
        out.append(updated)
    return out
