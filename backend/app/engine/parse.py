"""Statement parsing for PDF, CSV and Excel.

Mirrors ``shared/engine/src/parse/*`` so a file imported on the desktop and the
same file imported through the API produce identical rows.
"""
from __future__ import annotations

import csv
import io
import re
from dataclasses import dataclass, field
from datetime import date as date_cls
from typing import Any, Iterable, Sequence

from .text import MONTHS

AMOUNT_RE = re.compile(r"(-|\+)?\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)", re.I)
AMOUNT_SINGLE_RE = re.compile(r"-?\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)", re.I)
MONTH_LOOKUP = {**MONTHS, **{
    "january": 1, "february": 2, "march": 3, "april": 4, "may": 5, "june": 6,
    "july": 7, "august": 8, "september": 9, "october": 10, "november": 11, "december": 12,
}}


@dataclass
class ParsedAmount:
    paise: int
    index: int
    length: int
    explicit_sign: bool
    currency: str | None = None


@dataclass
class ParseIssue:
    line: int
    message: str
    sample: str | None = None

    def as_dict(self) -> dict[str, Any]:
        return {"line": self.line, "message": self.message, "sample": self.sample}


@dataclass
class ParseResult:
    transactions: list[dict[str, Any]] = field(default_factory=list)
    issues: list[ParseIssue] = field(default_factory=list)
    meta: dict[str, Any] = field(default_factory=dict)

    def as_dict(self) -> dict[str, Any]:
        return {
            "transactions": self.transactions,
            "issues": [i.as_dict() for i in self.issues],
            "meta": self.meta,
        }


@dataclass
class RawTransaction:
    date: str
    description: str
    amount: int
    time: str | None = None
    account: str | None = None
    method: str | None = None
    reference: str | None = None
    status: str | None = None

    def as_dict(self) -> dict[str, Any]:
        return {
            "date": self.date,
            "time": self.time,
            "description": self.description,
            "amount": self.amount,
            "account": self.account,
            "method": self.method,
            "reference": self.reference,
            "status": self.status,
        }


# --------------------------------------------------------------------------- #
# Numeric parsing
# --------------------------------------------------------------------------- #
def find_amount_in_line(line: str) -> ParsedAmount | None:
    if not line:
        return None
    matches: list[ParsedAmount] = []
    for match in AMOUNT_RE.finditer(line):
        numeric = match.group(2)
        if not re.search(r"\d", numeric):
            continue
        before = line[match.start() - 1: match.start()] if match.start() > 0 else ""
        after = line[match.end(): match.end() + 1]
        if before == "/" or after in {"/", "-"}:
            continue
        try:
            value = round(float(numeric.replace(",", "")) * 100)
        except ValueError:
            continue
        explicit = (match.group(1) or "").strip() in {"-", "+"}
        paise = -value if match.group(1) == "-" else value
        matches.append(
            ParsedAmount(
                paise=paise,
                index=match.start(),
                length=len(match.group(0)),
                explicit_sign=explicit,
                currency="INR" if ("₹" in match.group(0) or "inr" in match.group(0).lower()) else None,
            )
        )
    return matches[-1] if matches else None


def parse_amount(value: Any) -> int | None:
    if value is None:
        return None
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return round(float(value) * 100)
    text = str(value).strip()
    if not text or re.fullmatch(r"[-–—]", text):
        return None

    negative_parens = bool(re.fullmatch(r"\(.*\)", text))
    dr = bool(re.search(r"\bdr\.?$", text, re.I) or re.match(r"dr\b", text, re.I))
    cr = bool(re.search(r"\bcr\.?$", text, re.I) or re.match(r"cr\b", text, re.I))
    cleaned = re.sub(r"\b(dr|cr)\.?", "", text.replace("(", "").replace(")", ""), flags=re.I)
    match = AMOUNT_SINGLE_RE.search(cleaned)
    if not match:
        return None
    try:
        amount = round(float(match.group(1).replace(",", "")) * 100)
    except ValueError:
        return None
    if cr:
        return abs(amount)
    explicit_negative = (
        negative_parens
        or dr
        or cleaned.lstrip().startswith("-")
        or bool(re.search(r"-\s*(?:₹|rs|inr)?\s*\d", cleaned, re.I))
    )
    return -abs(amount) if explicit_negative else amount


# --------------------------------------------------------------------------- #
# Date parsing
# --------------------------------------------------------------------------- #
def _make_iso(year: int, month: int, day: int) -> str | None:
    try:
        return date_cls(year, month, day).isoformat()
    except ValueError:
        return None


def _expand_year(raw: int) -> int:
    if raw >= 100:
        return raw
    return 2000 + raw if raw <= 70 else 1900 + raw


def parse_date(value: Any, default_year: int | None = None, order: str = "dmy") -> str | None:
    if value is None:
        return None
    if isinstance(value, date_cls):
        return value.isoformat()
    text = str(value).strip()
    if not text:
        return None

    m = re.search(r"(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})", text)
    if m:
        return _make_iso(int(m.group(1)), int(m.group(2)), int(m.group(3)))

    m = re.search(r"(\d{1,2})[\s\-.]+([A-Za-z]{3,9})\.?[\s,\-.]+(\d{2,4})", text)
    if m:
        month = MONTH_LOOKUP.get(m.group(2).lower())
        if month:
            return _make_iso(_expand_year(int(m.group(3))), month, int(m.group(1)))

    m = re.search(r"([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{2,4})", text)
    if m:
        month = MONTH_LOOKUP.get(m.group(1).lower())
        if month:
            return _make_iso(_expand_year(int(m.group(3))), month, int(m.group(2)))

    m = re.search(r"(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})", text)
    if m:
        a, b, year = int(m.group(1)), int(m.group(2)), _expand_year(int(m.group(3)))
        if order == "mdy" and a <= 12:
            return _make_iso(year, a, b)
        return _make_iso(year, b, a)

    m = re.search(r"(\d{1,2})[\s\-.]+([A-Za-z]{3,9})\.?$", text)
    if m:
        month = MONTH_LOOKUP.get(m.group(2).lower())
        year = default_year or date_cls.today().year
        if month:
            return _make_iso(year, month, int(m.group(1)))

    m = re.fullmatch(r"([A-Za-z]{3,9})\.?\s+(\d{1,2})", text)
    if m:
        month = MONTH_LOOKUP.get(m.group(1).lower())
        year = default_year or date_cls.today().year
        if month:
            return _make_iso(year, month, int(m.group(2)))

    return None


def parse_time(value: Any) -> str | None:
    if value is None:
        return None
    m = re.search(r"(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?", str(value), re.I)
    if not m:
        return None
    hour, minute = int(m.group(1)), int(m.group(2))
    suffix = (m.group(4) or "").lower()
    if suffix == "pm" and hour < 12:
        hour += 12
    if suffix == "am" and hour == 12:
        hour = 0
    if hour > 23 or minute > 59:
        return None
    return f"{hour:02d}:{minute:02d}"


# --------------------------------------------------------------------------- #
# CSV / spreadsheet rows
# --------------------------------------------------------------------------- #
HEADER_ALIASES: dict[str, list[str]] = {
    "date": ["date", "transaction date", "txn date", "value date", "posted date", "posted on", "booking date"],
    "time": ["time", "transaction time", "txn time"],
    "description": ["description", "transaction details", "narration", "details", "remarks", "particulars", "note", "merchant", "name"],
    "amount": ["amount", "transaction amount", "amount inr", "amount (inr)", "value", "amount (rs)", "amount rs"],
    "debit": ["debit", "debit amount", "withdrawal", "withdrawal amt", "money out", "paid out", "dr"],
    "credit": ["credit", "credit amount", "deposit", "deposit amt", "money in", "paid in", "cr"],
    "type": ["type", "transaction type", "txn type", "dr/cr", "debit/credit", "direction"],
    "status": ["status", "transaction status", "state"],
    "reference": ["reference", "transaction id", "txn id", "utr", "ref no", "reference no", "upi transaction id", "transaction reference"],
    "account": ["account", "account name", "bank", "account number", "source"],
}
OUT_WORDS = ["debit", "dr", "paid", "payment", "sent", "withdrawal", "out", "expense"]
IN_WORDS = ["credit", "cr", "received", "deposit", "refund", "in", "income"]


def parse_csv(text: str) -> list[list[str]]:
    """RFC 4180 reader (quotes, escaped quotes, embedded newlines)."""
    reader = csv.reader(io.StringIO(text.lstrip("\ufeff")), skipinitialspace=False)
    return [row for row in reader if any(cell.strip() for cell in row)]


def _header_key(cell: str) -> str:
    return re.sub(r"[._]", " ", re.sub(r"\s+", " ", cell.strip().lower()))


def _detect_columns(header: Sequence[str]) -> dict[str, int] | None:
    keys = [_header_key(c) for c in header]
    found: dict[str, int] = {name: -1 for name in HEADER_ALIASES}
    for name, aliases in HEADER_ALIASES.items():
        for idx, key in enumerate(keys):
            if key in aliases and found[name] == -1:
                found[name] = idx
                break
    if found["date"] == -1 or found["description"] == -1:
        return None
    if found["amount"] == -1 and found["debit"] == -1 and found["credit"] == -1:
        return None
    return found


def _sign_from_type(value: str) -> int:
    text = value.lower()
    if any(w == text or w in text for w in IN_WORDS):
        return 1
    if any(w == text or w in text for w in OUT_WORDS):
        return -1
    return 0


def parse_rows(
    rows: Sequence[Sequence[Any]],
    account: str | None = None,
    file_format: str = "csv",
) -> ParseResult:
    issues: list[ParseIssue] = []
    transactions: list[RawTransaction] = []
    columns: dict[str, int] | None = None
    header_index = -1

    for i, row in enumerate(rows[:40]):
        candidate = _detect_columns([str(c or "") for c in row])
        if candidate:
            columns, header_index = candidate, i
            break

    if not columns:
        issues.append(ParseIssue(1, "Could not find a header row with date, description and amount columns."))
        return ParseResult([], issues, {
            "format": file_format, "rowsScanned": len(rows), "account": account,
            "periodFrom": None, "periodTo": None,
        })

    fallback_year: int | None = None
    period: list[str] = []
    inferred_account = account

    for r in range(header_index + 1, len(rows)):
        row = list(rows[r])

        def cell(name: str) -> str:
            idx = columns.get(name, -1)
            return str(row[idx]).strip() if 0 <= idx < len(row) and row[idx] is not None else ""

        iso = parse_date(cell("date"), default_year=fallback_year)
        if not iso:
            continue
        fallback_year = int(iso[:4])
        period.append(iso)

        description = re.sub(r"\s+", " ", cell("description")).strip()
        if not description:
            issues.append(ParseIssue(r + 1, "Row has a date but no description; skipped."))
            continue

        amount: int | None = None
        debit = parse_amount(cell("debit"))
        credit = parse_amount(cell("credit"))
        if debit not in (None, 0):
            amount = -abs(debit)
        elif credit not in (None, 0):
            amount = abs(credit)

        if amount is None and columns.get("amount", -1) >= 0:
            parsed = parse_amount(cell("amount"))
            if parsed is not None:
                type_sign = _sign_from_type(cell("type"))
                if parsed < 0:
                    amount = parsed
                elif type_sign != 0:
                    amount = type_sign * abs(parsed)
                else:
                    text = description.lower()
                    incoming = bool(re.search(r"received|credit|refund|cashback|salary|deposit", text))
                    amount = abs(parsed) if incoming else -abs(parsed)

        if amount is None:
            issues.append(ParseIssue(r + 1, "Could not read an amount; row skipped.", description[:80]))
            continue

        status = cell("status")
        if status and re.search(r"fail|cancel|declin|revers|pending", status, re.I):
            issues.append(ParseIssue(r + 1, f"Skipped {status.lower()} transaction.", description[:80]))
            continue

        if columns.get("account", -1) >= 0 and not inferred_account:
            inferred_account = cell("account") or None

        transactions.append(
            RawTransaction(
                date=iso,
                time=parse_time(cell("time")) if columns.get("time", -1) >= 0 else None,
                description=description,
                amount=amount,
                account=(cell("account") or inferred_account) if columns.get("account", -1) >= 0 else inferred_account,
                method="UPI" if "upi" in description.lower() else None,
                reference=(cell("reference") or None) if columns.get("reference", -1) >= 0 else None,
                status=status or None,
            )
        )

    if not transactions:
        issues.append(ParseIssue(header_index + 1, "No usable transaction rows were found in this file."))

    period.sort()
    return ParseResult(
        transactions=[t.as_dict() for t in transactions],
        issues=issues,
        meta={
            "format": file_format,
            "rowsScanned": len(rows),
            "account": inferred_account,
            "periodFrom": period[0] if period else None,
            "periodTo": period[-1] if period else None,
        },
    )


def parse_csv_statement(text: str, account: str | None = None) -> ParseResult:
    return parse_rows(parse_csv(text), account=account, file_format="csv")


# --------------------------------------------------------------------------- #
# PDF text
# --------------------------------------------------------------------------- #
OUT_PATTERNS = [
    r"\bpaid to\b", r"\bsent to\b", r"\bpaid\b", r"\bdebited\b", r"\byou paid\b",
    r"\bto\s*:", r"\bwithdraw", r"\bdr\b", r"\bdebit\b", r"\bmoney sent\b",
    r"\bupi to\b", r"\btransfer to\b", r"\bpurchase\b",
]
IN_PATTERNS = [
    r"\breceived from\b", r"\bmoney received\b", r"\byou received\b",
    r"\brefund", r"\bcashback\b", r"\bcredited\b", r"\bdeposit", r"\bfrom\s*:",
    r"\bcr\b", r"\bcredit\b", r"\bsalary\b", r"\breversal\b",
]
NOISE_LINE = re.compile(
    r"^(page|statement|account|summary|total|generated|this is a computer|google pay|gpay|transaction statement|s\.?no\b)",
    re.I,
)
DATE_PREFIX_PATTERNS = [
    re.compile(r"^(\d{1,2}[\s\-.]+[A-Za-z]{3,9}\.?,?[\s,\-.]+\d{2,4})"),
    re.compile(r"^([A-Za-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{2,4})"),
    re.compile(r"^(\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})"),
    re.compile(r"^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})"),
]


def _direction(text: str) -> int:
    incoming = any(re.search(p, text, re.I) for p in IN_PATTERNS)
    outgoing = any(re.search(p, text, re.I) for p in OUT_PATTERNS)
    if incoming and not outgoing:
        return 1
    if outgoing and not incoming:
        return -1
    return 0


def split_date_prefix(line: str) -> tuple[str, str] | None:
    for pattern in DATE_PREFIX_PATTERNS:
        match = pattern.match(line)
        if not match:
            continue
        iso = parse_date(match.group(1))
        if not iso:
            continue
        return iso, line[match.end():].strip()
    return None


# --------------------------------------------------------------------------- #
# Google Pay transaction statement layout
# --------------------------------------------------------------------------- #
# A GPay statement is a stacked list, not a table:
#
#   03May,2026 / 10:49AM / PaidtoSelvaMani / UPITransactionID:612375013035
#   / PaidbyStateBankofIndia9998 / ₹100
#
# Depending on the extractor the spaces survive (pdf.js: "Paid to Selva Mani")
# or are dropped entirely (pypdf: "PaidtoSelvaMani"). Everything here works on
# the whitespace-free form so both extractors produce the same transactions.
GPAY_DATE_LINE = re.compile(r"^(\d{1,2})\s*([A-Za-z]{3,9})\s*,?\s*(\d{2,4})\b")
GPAY_ROW_REST = re.compile(r"^(?:paid|received|refund|cashback|upi|₹)", re.I)
GPAY_VERBS = re.compile(r"receivedfrom|paidto|paidby|refundfrom|refundto|refund|cashback", re.I)
GPAY_AMOUNT_END = re.compile(r"-?\s*₹\s*([\d,]+(?:\.\d{1,2})?)\s*\.?\s*$")
GPAY_AMOUNT_ANY = re.compile(r"-?\s*₹\s*([\d,]+(?:\.\d{1,2})?)")
GPAY_REF = re.compile(r"UPI\s*Transaction\s*ID\s*:?\s*(\d{6,})", re.I)
GPAY_PARTY = re.compile(
    r"(Paidto|Receivedfrom|Refundfrom|Refundto|Refund|Cashback)"
    r"(.+?)(?=UPITransactionID|₹|Paidby|Paidto|Receivedfrom|Refund|Cashback|$)",
    re.I,
)
GPAY_INSTRUMENT = re.compile(r"(?:Paidby|Paidto)([A-Za-z][A-Za-z.]*?)(\d{3,4})(?=UPI|₹|$)", re.I)
GPAY_TIME = re.compile(r"(\d{1,2}):(\d{2})(AM|PM)", re.I)
GPAY_MAX_BLOCK_LINES = 10


def _squash(value: str) -> str:
    return re.sub(r"\s+", "", value or "")


def _split_words(value: str) -> str:
    """Re-insert word breaks into run-together PDF text (``SelvaMani``)."""
    spaced = re.sub(r"(?<=[a-z])(of|and|the)(?=[A-Z])", r" \1 ", value or "", flags=re.I)
    spaced = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", spaced)
    spaced = re.sub(r"(?<=[A-Za-z])(?=\d)", " ", spaced)
    return re.sub(r"\s+", " ", spaced).strip()


def _gpay_time(compacted: str) -> str | None:
    match = GPAY_TIME.search(compacted)
    if not match:
        return None
    hour, minute = int(match.group(1)), int(match.group(2))
    suffix = match.group(3).upper()
    if suffix == "PM" and hour < 12:
        hour += 12
    if suffix == "AM" and hour == 12:
        hour = 0
    if hour > 23 or minute > 59:
        return None
    return f"{hour:02d}:{minute:02d}"


def _gpay_record_start(line: str) -> tuple[str, str] | None:
    match = GPAY_DATE_LINE.match(line)
    if not match:
        return None
    iso = parse_date(f"{match.group(1)} {match.group(2)} {match.group(3)}")
    if not iso:
        return None
    rest = _squash(line[match.end():])
    if rest and not GPAY_ROW_REST.match(rest):
        return None
    return iso, rest


def looks_like_gpay_statement(text: str) -> bool:
    squashed = _squash(text).lower()
    return "upitransactionid" in squashed or "transactionstatementperiod" in squashed


def parse_gpay_text(text: str, account: str | None = None) -> ParseResult:
    """Parse the stacked Google Pay statement layout."""
    issues: list[ParseIssue] = []
    transactions: list[RawTransaction] = []
    period: list[str] = []
    lines = [re.sub(r"\s+", " ", l).strip() for l in (text or "").replace("\r", "").split("\n")]

    records: list[tuple[str, list[str], int]] = []
    for index, line in enumerate(lines):
        if not line:
            continue
        start = _gpay_record_start(line)
        if start:
            records.append((start[0], [line], index + 1))
        elif records and len(records[-1][1]) < GPAY_MAX_BLOCK_LINES:
            records[-1][1].append(line)

    resolved_account = account
    for iso, block, line_no in records:
        joined = " ".join(block)
        compacted = _squash(joined)

        amount: int | None = None
        for candidate in reversed(block):
            match = GPAY_AMOUNT_END.search(candidate)
            if match:
                try:
                    amount = round(float(match.group(1).replace(",", "")) * 100)
                except ValueError:
                    amount = None
                if amount is not None:
                    break
        if amount is None:
            match = GPAY_AMOUNT_ANY.search(joined)
            if match:
                try:
                    amount = round(float(match.group(1).replace(",", "")) * 100)
                except ValueError:
                    amount = None
        if not amount:
            issues.append(ParseIssue(line_no, "Could not find an amount for this row; skipped."))
            continue

        first_verb = GPAY_VERBS.search(compacted)
        if not first_verb:
            issues.append(ParseIssue(line_no, "Could not tell if this row was paid or received; skipped."))
            continue
        incoming = first_verb.group(0).lower() not in {"paidto", "paidby"}
        signed = abs(amount) if incoming else -abs(amount)

        party = ""
        match = GPAY_PARTY.search(compacted)
        if match:
            party = _split_words(match.group(2))
        if not party:
            issues.append(ParseIssue(line_no, "Transaction row had no description; skipped."))
            continue
        description = f"{'Received from' if incoming else 'Paid to'} {party}"

        reference = None
        match = GPAY_REF.search(compacted)
        if match:
            reference = match.group(1)

        instrument = None
        match = GPAY_INSTRUMENT.search(compacted)
        if match:
            instrument = f"{_split_words(match.group(1))} {match.group(2)}"
        if instrument and not resolved_account:
            resolved_account = instrument

        period.append(iso)
        transactions.append(
            RawTransaction(
                date=iso,
                time=_gpay_time(compacted),
                description=description,
                amount=signed,
                account=instrument or resolved_account,
                method="UPI" if "upi" in compacted.lower() else None,
                reference=reference,
                status=None,
            )
        )

    if not transactions:
        issues.append(
            ParseIssue(1, "This looks like a Google Pay statement but no transaction rows could be read.")
        )

    period.sort()
    return ParseResult(
        transactions=[t.as_dict() for t in transactions],
        issues=issues,
        meta={
            "format": "pdf",
            "rowsScanned": len(lines),
            "account": resolved_account,
            "periodFrom": period[0] if period else None,
            "periodTo": period[-1] if period else None,
        },
    )


def parse_pdf_text(text: str, account: str | None = None) -> ParseResult:
    if looks_like_gpay_statement(text):
        gpay = parse_gpay_text(text, account=account)
        if gpay.transactions:
            return gpay

    issues: list[ParseIssue] = []
    transactions: list[RawTransaction] = []
    period: list[str] = []
    lines = [re.sub(r"\s+", " ", l).strip() for l in (text or "").replace("\r", "").split("\n")]

    pending: dict[str, Any] | None = None

    def flush() -> None:
        nonlocal pending
        if not pending:
            return
        block = pending["lines"]
        line_no = pending["lineNo"]
        iso = pending["date"]
        pending = None
        if not block:
            return
        joined = " ".join(block)
        if NOISE_LINE.match(joined):
            return
        amount_info = find_amount_in_line(joined)
        if not amount_info:
            issues.append(ParseIssue(line_no, "Could not find an amount for this row; skipped."))
            return

        description = f"{joined[:amount_info.index]} {joined[amount_info.index + amount_info.length:]}"
        description = re.sub(r"\b(?:₹|rs\.?|inr)\b", " ", description, flags=re.I)
        description = re.sub(r"\s+", " ", description).strip(" \t-–—|.,:")
        if not description or len(description) < 2:
            issues.append(ParseIssue(line_no, "Transaction row had no description; skipped."))
            return
        if re.match(r"^(opening|closing)\s+balance", description, re.I):
            return
        if re.fullmatch(r"\d{1,2}[\s\-./][A-Za-z0-9]{2,9}[\s\-./]+\d{2,4}", description):
            return

        direction = _direction(joined)
        amount = amount_info.paise
        if not amount_info.explicit_sign:
            amount = abs(amount) if direction == 1 else -abs(amount)
        if amount == 0:
            issues.append(ParseIssue(line_no, "Zero-amount row skipped."))
            return

        period.append(iso)
        ref_match = re.search(r"\b(?:utr|ref|transaction id)[:\s]*([A-Za-z0-9]{6,})", joined, re.I)
        transactions.append(
            RawTransaction(
                date=iso,
                time=None,
                description=description,
                amount=amount,
                account=account,
                method="UPI" if "upi" in joined.lower() else None,
                reference=ref_match.group(1) if ref_match else None,
                status=None,
            )
        )

    for index, line in enumerate(lines):
        if not line:
            continue
        split = split_date_prefix(line)
        if split:
            flush()
            iso, rest = split
            if rest and find_amount_in_line(rest):
                pending = {"date": iso, "lines": [rest], "lineNo": index + 1}
                flush()
            else:
                pending = {"date": iso, "lines": [rest] if rest else [], "lineNo": index + 1}
            continue
        if not pending:
            continue
        pending["lines"].append(line)
        if find_amount_in_line(line):
            flush()
        elif len(pending["lines"]) > 8:
            issues.append(ParseIssue(pending["lineNo"], "Row exceeded the expected number of lines; skipped."))
            pending = None

    flush()

    if not transactions:
        issues.append(
            ParseIssue(
                1,
                "No transactions recognised. The PDF may be a scanned image (needs OCR) or a layout this parser does not support.",
            )
        )

    period.sort()
    resolved_account = account
    if not resolved_account:
        match = re.search(r"(?:account|a/c)\s*(?:no\.?|number)?[:\s]*([Xx*]{2,}\d{3,6}|\d{6,})", text)
        if match:
            resolved_account = f"A/C {match.group(1)}"

    return ParseResult(
        transactions=[t.as_dict() for t in transactions],
        issues=issues,
        meta={
            "format": "pdf",
            "rowsScanned": len(lines),
            "account": resolved_account,
            "periodFrom": period[0] if period else None,
            "periodTo": period[-1] if period else None,
        },
    )


# --------------------------------------------------------------------------- #
# File entry points
# --------------------------------------------------------------------------- #
def pdf_bytes_to_text(data: bytes) -> str:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    return "\n".join((page.extract_text() or "") for page in reader.pages)


def xlsx_bytes_to_rows(data: bytes) -> list[list[Any]]:
    from openpyxl import load_workbook

    workbook = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    sheet = workbook[workbook.sheetnames[0]]
    return [list(row) for row in sheet.iter_rows(values_only=True)]


def parse_statement(
    filename: str,
    data: bytes | None = None,
    text: str | None = None,
    rows: Sequence[Sequence[Any]] | None = None,
    account: str | None = None,
) -> ParseResult:
    """Detect the format and parse. Used by both the API and the CLI."""
    name = (filename or "").lower()
    try:
        if name.endswith(".pdf"):
            payload = text if text is not None else pdf_bytes_to_text(data or b"")
            return parse_pdf_text(payload, account=account)
        if name.endswith((".xlsx", ".xlsm", ".xls")):
            matrix = rows if rows is not None else xlsx_bytes_to_rows(data or b"")
            return parse_rows(matrix, account=account, file_format="xlsx")
        payload = text if text is not None else (data or b"").decode("utf-8-sig", errors="replace")
        return parse_csv_statement(payload, account=account)
    except Exception as exc:  # noqa: BLE001 - surfaced to the user, not raised
        return ParseResult([], [ParseIssue(0, f"Parser failed: {exc}")], {
            "format": "csv", "rowsScanned": 0, "account": account,
            "periodFrom": None, "periodTo": None,
        })
