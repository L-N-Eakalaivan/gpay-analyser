"""Text normalisation, merchant clean-up and fingerprinting.

Must stay in sync with ``shared/engine/src/text.ts``. The golden test compares
normalised narrations, merchant names and fingerprints from both engines.
"""
from __future__ import annotations

import math
import re
import unicodedata

_UPC = re.compile(r"\b[a-z0-9._-]{2,}@[a-z]{2,}\b", re.I)
_NON_ALNUM = re.compile(r"[^a-z0-9]+")
_NON_ALNUM_UPPER = re.compile(r"[^A-Z0-9]+")
_MERCHANT_CLEAN = re.compile(r"[^A-Za-z0-9&'. ]+")
_WS = re.compile(r"\s+")

MONTHS = {
    "jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6,
    "jul": 7, "aug": 8, "sep": 9, "sept": 9, "oct": 10, "nov": 11, "dec": 12,
}

MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
]

_ACRONYMS = {"hdfc", "icici", "sbi", "lic", "irctc", "kfc", "pvr", "oyo", "bsnl", "tneb", "mseb", "atm", "upi", "act"}


def js_round(value: float) -> int:
    """Round half away from zero for positives, matching JavaScript's Math.round.

    Python's built-in ``round`` uses banker's rounding (0.5 → 0), which would
    make the mirrored financial calculations disagree with the TypeScript engine.
    """
    return int(math.floor(value + 0.5))


def _strip_accents(text: str) -> str:
    return "".join(ch for ch in unicodedata.normalize("NFKD", text) if not unicodedata.combining(ch))


def normalize_text(value: str) -> str:
    """Lowercase, strip punctuation, collapse whitespace (mirror of TS)."""
    return _WS.sub(" ", _NON_ALNUM.sub(" ", _strip_accents((value or "").lower()))).strip()


def normalize_description(value: str) -> str:
    return _WS.sub(" ", _NON_ALNUM_UPPER.sub(" ", _strip_accents((value or "").upper()))).strip()


def clean_for_merchant(description: str, noise_tokens: list[str]) -> str:
    noise = {t.lower() for t in noise_tokens}
    text = _UPC.sub(" ", description or "")
    tokens = [t for t in _MERCHANT_CLEAN.sub(" ", text).split() if t]

    kept: list[str] = []
    for token in tokens:
        bare = re.sub(r"[^A-Za-z0-9]", "", token)
        if not bare:
            continue
        if bare.isdigit():
            continue
        if len(bare) >= 8 and re.fullmatch(r"[0-9a-fA-F]+", bare) and any(c.isdigit() for c in bare):
            continue
        if len(bare) == 1:
            continue
        if bare.lower() in noise:
            continue
        kept.append(token)
    return _WS.sub(" ", " ".join(kept)).strip()


def title_case(value: str) -> str:
    words = [w for w in value.lower().split() if w][:5]
    out: list[str] = []
    for word in words:
        if len(word) <= 3 and word in _ACRONYMS:
            out.append(word.upper())
        elif word == "h&m":
            out.append("H&M")
        else:
            out.append(word[:1].upper() + word[1:])
    return " ".join(out)


def hash64(text: str) -> str:
    """Two 32-bit FNV-1a passes, identical to the TypeScript implementation."""
    h1 = 0x811C9DC5
    h2 = 0x01000193 ^ 0x5BD1E995
    for i, ch in enumerate(text):
        code = ord(ch)
        h1 ^= code
        h1 = (h1 * 0x01000193) & 0xFFFFFFFF
        h2 ^= (code + i) & 0xFFFFFFFF
        h2 = (h2 * 0x85EBCA6B) & 0xFFFFFFFF
        h2 = (h2 ^ (h2 >> 13)) & 0xFFFFFFFF
    return f"{h1:08x}{h2:08x}"


def fingerprint(date: str, amount_paise: int, normalized: str) -> str:
    return hash64(f"{date}|{int(amount_paise)}|{normalized}")


def month_label(month: str) -> str:
    try:
        year, m = month.split("-")
        return f"{MONTH_NAMES[int(m) - 1][:3]} {year}"
    except (ValueError, IndexError):
        return month
