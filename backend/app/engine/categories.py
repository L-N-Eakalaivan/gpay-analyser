"""Categorisation driven by ``shared/categories.json`` — the same file the
desktop and Android apps ship, so all three agree on every transaction."""
from __future__ import annotations

import json
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .text import clean_for_merchant, normalize_description, normalize_text, title_case

if getattr(sys, "frozen", False):
    # PyInstaller sidecar: ``shared/categories.json`` is added to the bundle root.
    DEFAULT_RULESET_PATH = (
        Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent)) / "shared" / "categories.json"
    )
else:
    DEFAULT_RULESET_PATH = Path(__file__).resolve().parents[3] / "shared" / "categories.json"

INCOME_HINTS = [
    "received from", "money received", "credit", "cr ", "refund", "cashback",
    "salary", "reversal", "interest credit", "you received",
]
TRANSFER_HINTS = [
    "self transfer", "to self", "from self", "own account", "credit card bill",
    "card bill payment", "wallet top up", "add money", "load wallet",
]


@dataclass
class CategorizationResult:
    category: str
    subcategory: str
    merchant: str
    type: str
    source: str
    confidence: float

    def as_dict(self) -> dict[str, Any]:
        return {
            "category": self.category,
            "subcategory": self.subcategory,
            "merchant": self.merchant,
            "type": self.type,
            "source": self.source,
            "confidence": self.confidence,
        }


def load_ruleset(path: Path | str | None = None) -> dict[str, Any]:
    target = Path(path) if path else DEFAULT_RULESET_PATH
    data = json.loads(Path(target).read_text(encoding="utf-8"))
    if not data.get("categories"):
        raise ValueError("Category ruleset has no categories.")
    if not data.get("defaultCategory"):
        raise ValueError("Category ruleset has no default category.")
    data.setdefault("rules", [])
    data.setdefault("incomeRules", [])
    data.setdefault("transferRules", [])
    data.setdefault("merchantAliases", {})
    data.setdefault("noiseTokens", [])
    return data


def _contains_any(haystack: str, needles: list[str]) -> bool:
    return any(n in haystack for n in needles)


# Keyword matching against narrations (mirror of shared/engine/src/categorize.ts).
#
# Banks write the same merchant with wildly different spacing — "Sri Murugan
# Super Market", "SRIMURUGANSUPERMARKET", "Tamilnadu State Transport
# Corporation Ltd" — so a keyword matches when either it appears as whole words
# or its punctuation-free form appears inside the punctuation-free narration.
# The second rule needs 5+ characters so short words such as "cab", "gas" or
# "bus" cannot match inside "cable", "gaseous" or "business".
MIN_SQUEEZED_KEYWORD_LENGTH = 4

# Keywords this long also tolerate one dropped character (see _typo_variants).
MIN_TYPO_TOLERANT_LENGTH = 7

_NEEDLE_CACHE: dict[str, tuple[str, str]] = {}
_TYPO_CACHE: dict[str, list[str]] = {}


def _prepare_keyword(keyword: str) -> tuple[str, str]:
    cached = _NEEDLE_CACHE.get(keyword)
    if cached is not None:
        return cached
    words = normalize_description(keyword or "").lower()
    prepared = (words, re.sub(r"[^a-z0-9]+", "", words))
    _NEEDLE_CACHE[keyword] = prepared
    return prepared


def _typo_variants(squeezed: str) -> list[str]:
    """Narrations drop characters ("MAHARAJAASTFOOD" for "maharaja
    fastfood" is a real Google Pay row), so long keywords also match with any
    one character missing. Built once per keyword and cached."""
    cached = _TYPO_CACHE.get(squeezed)
    if cached is not None:
        return cached
    variants = {squeezed[:i] + squeezed[i + 1:] for i in range(len(squeezed))}
    prepared = list(variants)
    _TYPO_CACHE[squeezed] = prepared
    return prepared


def create_keyword_matcher(text: str):
    words = f" {normalize_description(text).lower()} "
    squeezed = re.sub(r"[^a-z0-9]+", "", words)

    def matches(keyword: str) -> bool:
        needle, needle_squeezed = _prepare_keyword(keyword)
        if not needle:
            return False
        if f" {needle} " in words:
            return True
        if len(needle_squeezed) < MIN_SQUEEZED_KEYWORD_LENGTH:
            return False
        if needle_squeezed in squeezed:
            return True
        if len(needle_squeezed) < MIN_TYPO_TOLERANT_LENGTH:
            return False
        return any(variant in squeezed for variant in _typo_variants(needle_squeezed))

    return matches


def find_category(ruleset: dict[str, Any], category_id: str) -> dict[str, Any]:
    for category in ruleset["categories"]:
        if category["id"] == category_id:
            return category
    default_id = ruleset["defaultCategory"]
    for category in ruleset["categories"]:
        if category["id"] == default_id:
            return category
    return ruleset["categories"][-1]


def resolve_merchant(description: str, ruleset: dict[str, Any]) -> str:
    cleaned = clean_for_merchant(description, ruleset["noiseTokens"])
    matches = create_keyword_matcher(cleaned)
    aliases = sorted(
        ruleset["merchantAliases"].keys(),
        key=lambda a: len(_prepare_keyword(a)[1]),
        reverse=True,
    )
    for alias in aliases:
        if matches(alias):
            return ruleset["merchantAliases"][alias]
    if not cleaned:
        return "Unknown"
    return title_case(cleaned)


def infer_type(description: str, amount: int) -> str:
    text = normalize_description(description)
    lower = text.lower()
    incoming = amount >= 0
    if _contains_any(lower, TRANSFER_HINTS):
        return "transfer"
    if incoming and _contains_any(lower, INCOME_HINTS):
        return "income"
    if incoming and _contains_any(lower, ["received", "deposit", "credit"]):
        return "income"
    if incoming:
        return "income"
    return "expense"


def categorize(
    description: str,
    amount: int,
    ruleset: dict[str, Any],
    learned_merchant_rules: dict[str, dict[str, str]] | None = None,
) -> CategorizationResult:
    normalized = normalize_description(description)
    matches = create_keyword_matcher(normalized)
    merchant = resolve_merchant(description, ruleset)
    txn_type = infer_type(description, amount)

    learned = (learned_merchant_rules or {}).get(merchant.lower())
    if learned:
        return CategorizationResult(
            category=learned["category"],
            subcategory=learned["subcategory"],
            merchant=merchant,
            type=txn_type,
            source="merchant",
            confidence=0.98,
        )

    if txn_type == "transfer":
        rule = next((r for r in ruleset["transferRules"] if any(matches(k) for k in r["keywords"])), None)
        return CategorizationResult(
            category="transfers",
            subcategory=(rule or {}).get("subcategory", "Sent to Person"),
            merchant=merchant,
            type=txn_type,
            source="rule",
            confidence=0.9,
        )

    if txn_type == "income":
        rule = None
        for candidate in sorted(ruleset["incomeRules"], key=lambda r: r["priority"], reverse=True):
            if any(matches(k) for k in candidate["keywords"]):
                rule = candidate
                break
        return CategorizationResult(
            category="income",
            subcategory=(rule or {}).get("subcategory", "Other Income"),
            merchant=merchant,
            type=txn_type,
            source="rule",
            confidence=0.95 if rule else 0.7,
        )

    hits = [r for r in ruleset["rules"] if any(matches(k) for k in r["keywords"])]
    hits.sort(key=lambda r: r["priority"], reverse=True)
    if hits:
        best = hits[0]
        return CategorizationResult(
            category=best["category"],
            subcategory=best["subcategory"],
            merchant=merchant,
            type=txn_type,
            source="rule",
            confidence=min(0.95, 0.5 + best["priority"] / 200),
        )

    return CategorizationResult(
        category=ruleset["defaultCategory"],
        subcategory="Needs Review",
        merchant=merchant,
        type=txn_type,
        source="default",
        confidence=0.3,
    )


def learn_merchant_rules(
    corrections: list[dict[str, str]],
    min_support: int = 1,
) -> dict[str, dict[str, str]]:
    buckets: dict[str, dict[str, int]] = {}
    for correction in corrections:
        key = normalize_text(correction["merchant"])
        signature = f"{correction['category']}|{correction['subcategory']}"
        inner = buckets.setdefault(key, {})
        inner[signature] = inner.get(signature, 0) + 1
    out: dict[str, dict[str, str]] = {}
    for merchant, inner in buckets.items():
        signature, count = max(inner.items(), key=lambda kv: kv[1])
        if count < min_support:
            continue
        category, subcategory = signature.split("|", 1)
        out[merchant] = {"category": category, "subcategory": subcategory}
    return out
