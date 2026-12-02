"""Parity tests for the statement-library engine (TS ↔ Python)."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.engine import (
    analyze_selection,
    compare_selections,
    load_ruleset,
    parse_csv_statement,
    process_transactions,
    summarise_selection,
)

GOLDEN_PATH = (
    Path(__file__).resolve().parents[2] / "shared" / "fixtures" / "statements-golden.json"
)


@pytest.fixture(scope="module")
def golden() -> dict:
    if not GOLDEN_PATH.exists():
        pytest.skip(
            "statements-golden.json missing; run "
            "`npx tsx scripts/make-statements-golden.ts` in shared/engine"
        )
    return json.loads(GOLDEN_PATH.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def built(golden: dict) -> dict:
    ruleset = load_ruleset()
    now = golden["generatedAt"]

    def build(csv: str, statement_id: str) -> list[dict]:
        parsed = parse_csv_statement(csv, account="GPay")
        return process_transactions(
            parsed.transactions, ruleset, now=now, statement_id=statement_id
        )["transactions"]

    a = build(golden["input"]["csvA"], "stmt_a")
    b = build(golden["input"]["csvB"], "stmt_b")
    return {"ruleset": ruleset, "a": a, "b": b}


def test_statement_selection_parity(golden: dict, built: dict) -> None:
    actual = analyze_selection(
        built["a"] + built["b"],
        built["ruleset"],
        statements=golden["input"]["statements"],
        statement_ids=["stmt_a", "stmt_b"],
    )
    assert actual == golden["expected"]["analysis"]


def test_comparison_parity(golden: dict, built: dict) -> None:
    actual = compare_selections(
        [
            {"id": "stmt_a", "name": "January to March", "transactions": built["a"]},
            {"id": "stmt_b", "name": "Overlapping export", "transactions": built["b"]},
        ],
        built["ruleset"],
    )
    assert actual == golden["expected"]["comparison"]


def test_refunds_are_credits_not_income() -> None:
    summary = summarise_selection([
        {
            "id": "t1", "date": "2026-03-01", "amount": -100000, "type": "expense",
            "merchant": "Amazon", "category": "shopping", "normalized": "PAID TO AMAZON",
        },
        {
            "id": "t2", "date": "2026-03-05", "amount": 25000, "type": "income",
            "merchant": "Amazon", "category": "income", "normalized": "REFUND FROM AMAZON",
        },
    ])
    assert summary["income"] == 25000
    assert summary["refunds"] == 25000
    assert summary["expensesAfterRefunds"] == 75000
    assert summary["refundCount"] == 1


def test_median_is_exact_for_even_counts() -> None:
    summary = summarise_selection([
        {"id": str(i), "date": "2026-03-01", "amount": amount, "type": "expense",
         "merchant": "X", "category": "shopping", "normalized": "X"}
        for i, amount in enumerate([-10000, -20000, -30001, -40000])
    ])
    # (20,000 + 30,001) / 2 rounds half-up, matching Math.round in the TS engine.
    assert summary["median"] == 25001
