"""Categorisation, dedupe, analytics, filters, budgets and recurrence."""
from __future__ import annotations

import pytest

from app.engine import (
    budget_status,
    build_analytics,
    category_breakdown,
    categorize,
    detect_recurring,
    filter_transactions,
    load_ruleset,
    matches_filter,
    monthly_totals,
    process_transactions,
    recategorise,
    sort_transactions,
    suggest_budgets,
    summarize,
)

RULESET = load_ruleset()
NOW = "2026-03-20T00:00:00.000Z"


def raw(date: str, description: str, amount: int, **extra):
    return {"date": date, "description": description, "amount": amount, **extra}


def process(rows):
    return process_transactions(rows, RULESET, now=NOW)["transactions"]


# --------------------------------------------------------------------------- #
# Categorisation
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize(
    "description, category, subcategory",
    [
        ("Paid to Swiggy", "food_dining", "Food Delivery"),
        ("UPI/ZOMATO/12345", "food_dining", "Food Delivery"),
        ("Paid to Blinkit", "groceries", "Quick Commerce"),
        ("Paid to Uber", "transport", "Ride Hailing"),
        ("Paid to Netflix", "entertainment", "Streaming"),
        ("Paid to Apollo Pharmacy", "health", "Pharmacy"),
        ("Paid to IRCTC", "travel", "Trains & Buses"),
        ("Paid to Tamilnadu State Transport Corporation Ltd Kumbakonam", "travel", "Trains & Buses"),
        ("Paid to TNSTC", "travel", "Trains & Buses"),
        ("Paid to Sri Murugan Super Market", "groceries", "Supermarket"),
        ("Paid to SRIMURUGANSUPERMARKET", "groceries", "Supermarket"),
        ("Paid to MAHARAJAASTFOOD", "food_dining", "Quick Bites"),
        ("Paid to SKSTORES", "groceries", "Supermarket"),
        ("Paid to RHEMATRANSPORT", "transport", "Public Transport"),
        ("Paid to SRIFOODS", "food_dining", "Quick Bites"),
        ("Paid to Zerodha", "investments", "Mutual Funds"),
    ],
)
def test_categorisation_rules(description, category, subcategory) -> None:
    result = categorize(description, -10000, RULESET)
    assert (result.category, result.subcategory) == (category, subcategory)


def test_income_and_transfer_detection() -> None:
    salary = categorize("Salary credit", 8_500_000, RULESET)
    assert salary.type == "income"
    assert salary.category == "income"
    assert salary.subcategory == "Salary"

    transfer = categorize("Paid to self transfer to own account", -500000, RULESET)
    assert transfer.type == "transfer"
    assert transfer.category == "transfers"


def test_unknown_merchant_is_uncategorised_with_low_confidence() -> None:
    result = categorize("Paid to XYZ1234", -15000, RULESET)
    assert result.category == "uncategorised"
    assert result.source == "default"
    assert result.confidence < 0.5


def test_manual_category_survives_recategorisation() -> None:
    txns = process([raw("2026-03-01", "Paid to Swiggy", -34900)])
    txns[0].update({"category": "groceries", "subcategory": "Supermarket", "source": "manual", "confidence": 1})
    again = recategorise(txns, RULESET)
    assert again[0]["category"] == "groceries"
    assert again[0]["source"] == "manual"


def test_learned_merchant_rule_overrides_keyword_rule() -> None:
    corrections = [{"merchant": "Swiggy", "category": "groceries", "subcategory": "Supermarket"}]
    result = process_transactions(
        [raw("2026-03-01", "Paid to Swiggy", -34900)], RULESET, corrections=corrections, now=NOW
    )["transactions"][0]
    assert result["category"] == "groceries"
    assert result["source"] == "merchant"


def test_merchant_alias_resolution() -> None:
    txns = process([
        raw("2026-03-01", "UPI/DR/412345678901/BLINKIT/YESB/blinkit@ybl/Payment", -20000),
    ])
    assert txns[0]["merchant"] == "Blinkit"


# --------------------------------------------------------------------------- #
# Dedupe
# --------------------------------------------------------------------------- #
def test_identical_payments_on_same_day_are_both_kept() -> None:
    rows = [
        raw("2026-03-05", "Paid to Chai Point", -6000, reference="UPI1"),
        raw("2026-03-05", "Paid to Chai Point", -6000, reference="UPI2"),
    ]
    batch = process_transactions(rows, RULESET, now=NOW)
    assert len(batch["transactions"]) == 2


def test_reimport_is_detected_as_duplicate() -> None:
    rows = [raw("2026-03-05", "Paid to Chai Point", -6000, reference="UPI/111222333")]
    first = process_transactions(rows, RULESET, now=NOW)
    second = process_transactions(
        rows, RULESET,
        existing=[{"fingerprint": first["transactions"][0]["fingerprint"], "reference": "UPI/111222333"}],
        now=NOW,
    )
    assert second["transactions"] == []
    assert second["duplicates"][0]["reason"] == "reference"


def test_different_reference_but_same_content_is_duplicate() -> None:
    first = process_transactions(
        [raw("2026-03-05", "Paid to Chai Point", -6000, reference="UPI/OLD/111")], RULESET, now=NOW
    )
    second = process_transactions(
        [raw("2026-03-05", "Paid to Chai Point", -6000, reference="UPI/NEW/999")],
        RULESET,
        existing=[{
            "fingerprint": first["transactions"][0]["fingerprint"],
            "reference": "UPI/OLD/111",
        }],
        now=NOW,
    )
    assert second["duplicates"][0]["reason"] == "fingerprint"


# --------------------------------------------------------------------------- #
# Calculations
# --------------------------------------------------------------------------- #
def test_summary_uses_integer_paise() -> None:
    txns = process([
        raw("2026-03-01", "Paid to Swiggy", -33333),
        raw("2026-03-02", "Paid to Uber", -16667),
        raw("2026-03-03", "Salary credit", 10000000),
    ])
    summary = summarize(txns)
    assert summary["expense"] == 50000
    assert summary["income"] == 10000000
    assert summary["net"] == 9950000
    assert summary["savingsRate"] == 99.5
    assert summary["averageExpense"] == 25000


def test_transfers_are_excluded_from_spending() -> None:
    txns = process([
        raw("2026-03-01", "Paid to self transfer to own account", -500000),
        raw("2026-03-02", "Paid to Swiggy", -34900),
    ])
    summary = summarize(txns)
    assert summary["expense"] == 34900
    assert summary["transfers"] == 1


def test_monthly_totals_and_category_breakdown() -> None:
    txns = process([
        raw("2026-02-10", "Paid to Swiggy", -100000),
        raw("2026-03-10", "Paid to Zomato", -200000),
        raw("2026-03-11", "Salary credit", 5000000),
    ])
    months = monthly_totals(txns)
    assert [m["month"] for m in months] == ["2026-02", "2026-03"]
    assert months[1]["expense"] == 200000
    assert months[1]["net"] == 4800000

    categories = category_breakdown(txns, RULESET)
    assert categories[0]["category"] == "food_dining"
    assert categories[0]["total"] == 300000
    assert categories[0]["share"] == 100.0


def test_analytics_bundle_is_consistent() -> None:
    txns = process([
        raw("2026-02-10", "Paid to Swiggy", -100000),
        raw("2026-03-10", "Paid to Zomato", -200000),
        raw("2026-03-11", "Salary credit", 5000000),
    ])
    analytics = build_analytics(txns, RULESET, today="2026-03-20")
    assert sum(c["total"] for c in analytics["expenses"]) == analytics["summary"]["expense"]
    assert sum(m["expense"] for m in analytics["months"]) == analytics["summary"]["expense"]
    assert len(analytics["daily"]) == 30
    assert analytics["currentMonth"] == "2026-03"
    assert analytics["previousMonth"]["month"] == "2026-02"


# --------------------------------------------------------------------------- #
# Recurring
# --------------------------------------------------------------------------- #
def test_recurring_detection_flags_monthly_subscription() -> None:
    rows = [
        raw(f"2026-0{m}-05", "Paid to Netflix", -64900) for m in range(1, 5)
    ] + [
        raw(f"2026-0{m}-07", "Paid to Swiggy", -(30000 + m * 1000)) for m in range(1, 5)
    ]
    candidates = detect_recurring(process(rows), today="2026-03-20")
    netflix = next(c for c in candidates if c["merchant"] == "Netflix")
    assert netflix["cadence"] == "monthly"
    assert netflix["amount"] == 64900
    assert netflix["occurrences"] == 4
    assert netflix["confidence"] > 0.7


def test_recurring_ignores_one_off_spend() -> None:
    candidates = detect_recurring(process([
        raw("2026-01-10", "Paid to Croma", -5000000),
        raw("2026-03-10", "Paid to Croma", -100000),
    ]))
    assert candidates == []


# --------------------------------------------------------------------------- #
# Filters and sorting
# --------------------------------------------------------------------------- #
@pytest.fixture()
def sample():
    return process([
        raw("2026-03-01", "Paid to Swiggy", -34900),
        raw("2026-03-15", "Paid to Amazon", -129999),
        raw("2026-03-18", "Paid to XYZ1234", -5000),
        raw("2026-03-19", "Salary credit", 5000000),
    ])


def test_filters(sample) -> None:
    assert len(filter_transactions(sample, {"from": "2026-03-10"})) == 3
    assert len(filter_transactions(sample, {"categories": ["food_dining"]})) == 1
    assert len(filter_transactions(sample, {"minAmount": 50000, "types": ["expense"]})) == 1
    assert len(filter_transactions(sample, {"maxAmount": 10000})) == 1
    assert len(filter_transactions(sample, {"search": "amazon"})) == 1
    assert len(filter_transactions(sample, {"search": "zing"})) == 0
    assert len(filter_transactions(sample, {"types": ["income"]})) == 1
    assert len(filter_transactions(sample, {"needsReview": True})) == 1
    assert len(filter_transactions(sample, {"recurringOnly": True}, {"Swiggy"})) == 1


def test_sorting(sample) -> None:
    by_amount = sort_transactions(sample, "amount", "desc")
    assert [abs(t["amount"]) for t in by_amount] == [5000000, 129999, 34900, 5000]

    by_date = sort_transactions(sample, "date", "asc")
    assert by_date[0]["date"] == "2026-03-01"
    assert sort_transactions(sample, "merchant", "asc")[0]["merchant"] == "Amazon"


def test_matches_filter_search_covers_description_and_amount(sample) -> None:
    assert matches_filter(sample[0], {"search": "swiggy"})
    assert matches_filter(sample[0], {"search": "349"})


# --------------------------------------------------------------------------- #
# Budgets
# --------------------------------------------------------------------------- #
def test_budget_status_thresholds() -> None:
    txns = process([
        raw("2026-03-02", "Paid to Swiggy", -300000),
        raw("2026-03-03", "Paid to Uber", -900000),
        raw("2026-03-04", "Paid to Blinkit", -80000),
    ])
    budgets = [
        {"id": "b1", "category": "food_dining", "limit": 400000},
        {"id": "b2", "category": "transport", "limit": 1000000},
        {"id": "b3", "category": "groceries", "limit": 50000},
    ]
    statuses = {s["category"]: s for s in budget_status(txns, budgets, "2026-03", RULESET, today=NOW)}
    assert statuses["food_dining"]["status"] == "watch"
    assert statuses["food_dining"]["percentUsed"] == 75.0
    assert statuses["transport"]["status"] == "watch"
    assert statuses["groceries"]["status"] == "over"
    assert statuses["groceries"]["remaining"] == -30000


def test_budget_suggestions_round_up() -> None:
    txns = process([
        raw("2026-01-05", "Paid to Swiggy", -400000),
        raw("2026-02-05", "Paid to Swiggy", -500000),
        raw("2026-03-05", "Paid to Swiggy", -600000),
    ])
    suggestions = suggest_budgets(txns, RULESET, today=NOW)
    food = next(s for s in suggestions if s["category"] == "food_dining")
    assert food["suggested"] >= food["average"]
    assert food["suggested"] % 10000 == 0
