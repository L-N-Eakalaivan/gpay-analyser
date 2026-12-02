"""Recurring transaction detection (mirror of recurring.ts)."""
from __future__ import annotations

from datetime import date
from typing import Any

from .text import js_round


def median(values: list[float] | list[int]) -> int:
    if not values:
        return 0
    ordered = sorted(values)
    mid = len(ordered) // 2
    if len(ordered) % 2 == 0:
        return js_round((ordered[mid - 1] + ordered[mid]) / 2)
    return int(ordered[mid])


def _day_diff(start: str, end: str) -> int:
    return (date.fromisoformat(end) - date.fromisoformat(start)).days


def classify_cadence(median_gap: float) -> str:
    if 5 <= median_gap <= 9:
        return "weekly"
    if 12 <= median_gap <= 17:
        return "biweekly"
    if 25 <= median_gap <= 37:
        return "monthly"
    if 80 <= median_gap <= 100:
        return "quarterly"
    if 330 <= median_gap <= 400:
        return "yearly"
    return "irregular"


def detect_recurring(
    transactions: list[dict[str, Any]],
    min_occurrences: int = 3,
    today: str | None = None,
) -> list[dict[str, Any]]:
    buckets: dict[str, list[dict[str, Any]]] = {}
    for txn in transactions:
        if txn["type"] != "expense":
            continue
        buckets.setdefault(txn["merchant"], []).append(txn)

    candidates: list[dict[str, Any]] = []

    for merchant, rows in buckets.items():
        if len(rows) < min_occurrences:
            continue
        ordered = sorted(rows, key=lambda t: t["date"])

        gaps = []
        for previous, current in zip(ordered, ordered[1:]):
            gap = _day_diff(previous["date"], current["date"])
            if gap > 0:
                gaps.append(gap)
        if not gaps:
            continue

        gap_median = median(gaps)
        cadence = classify_cadence(gap_median)

        distinct_months = len({t["date"][:7] for t in ordered})
        if cadence == "irregular" and (len(ordered) < 5 or distinct_months < 3):
            continue
        if cadence != "irregular" and distinct_months < 3:
            continue

        amounts = [abs(int(t["amount"])) for t in ordered]
        typical = median(amounts)
        if typical <= 0:
            continue

        deviations = [abs(a - typical) / typical for a in amounts]
        avg_deviation = sum(deviations) / len(deviations)
        if avg_deviation > 0.35:
            continue

        gap_deviation = sum(abs(g - gap_median) for g in gaps) / len(gaps) / max(gap_median, 1)

        regular_bonus = 0 if cadence == "irregular" else 0.15
        confidence = max(
            0.35,
            min(
                0.99,
                0.45
                + regular_bonus
                + min(len(ordered), 6) * 0.05
                + (1 - min(avg_deviation, 1)) * 0.15
                + (1 - min(gap_deviation, 1)) * 0.1,
            ),
        )

        last = ordered[-1]
        step = max(1, js_round(gap_median))
        next_expected = date.fromordinal(date.fromisoformat(last["date"]).toordinal() + step).isoformat()

        candidates.append({
            "merchant": merchant,
            "category": last["category"],
            "amount": typical,
            "cadence": cadence,
            "occurrences": len(ordered),
            "lastDate": last["date"],
            "nextExpected": next_expected,
            "confidence": round(confidence, 2),
        })

    order = {"monthly": 0, "weekly": 1, "biweekly": 2, "quarterly": 3, "yearly": 4, "irregular": 5}
    candidates.sort(key=lambda c: (order[c["cadence"]], -(c["amount"] * c["occurrences"])))
    return candidates


def recurring_monthly_commitment(candidates: list[dict[str, Any]]) -> int:
    total = 0
    for candidate in candidates:
        amount = int(candidate["amount"])
        if candidate["cadence"] == "weekly":
            total += js_round(amount * 52 / 12)
        elif candidate["cadence"] == "biweekly":
            total += js_round(amount * 26 / 12)
        elif candidate["cadence"] == "monthly":
            total += amount
        elif candidate["cadence"] == "quarterly":
            total += js_round(amount / 3)
        elif candidate["cadence"] == "yearly":
            total += js_round(amount / 12)
        else:
            total += amount
    return total
