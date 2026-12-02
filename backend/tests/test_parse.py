from __future__ import annotations

import io

import pytest
from openpyxl import Workbook

from app.engine import (
    parse_amount,
    parse_csv,
    parse_csv_statement,
    parse_date,
    parse_pdf_text,
    parse_statement,
)


@pytest.mark.parametrize(
    "raw, expected",
    [
        ("12 Nov 2025", "2025-11-12"),
        ("12 Nov, 2025", "2025-11-12"),
        ("Nov 12, 2025", "2025-11-12"),
        ("2025-11-12", "2025-11-12"),
        ("12/11/2025", "2025-11-12"),
        ("12-11-25", "2025-11-12"),
        ("31/02/2025", None),
        ("garbage", None),
    ],
)
def test_parse_date(raw: str, expected: str | None) -> None:
    assert parse_date(raw) == expected


def test_parse_date_mdy_order() -> None:
    assert parse_date("12/25/2025", order="mdy") == "2025-12-25"


@pytest.mark.parametrize(
    "raw, expected",
    [
        ("₹1,23,456.78", 12345678),
        ("-₹349.00", -34900),
        ("Rs. 1,000", 100000),
        ("(1,234.56)", -123456),
        ("1,234.00 Cr", 123400),
        ("2,000 Dr", -200000),
        ("1500.00", 150000),
        (450.5, 45050),
        ("", None),
    ],
)
def test_parse_amount(raw, expected) -> None:
    assert parse_amount(raw) == expected


def test_parse_csv_handles_quotes_and_newlines() -> None:
    rows = parse_csv('a,"b,1","c""d"\n1,"multi\nline",3\n')
    assert rows[0] == ["a", "b,1", 'c"d']
    assert rows[1] == ["1", "multi\nline", "3"]


def test_csv_statement_signs_and_skips_failures(gpay_csv: str) -> None:
    parsed = parse_csv_statement(gpay_csv, account="GPay")
    assert len(parsed.transactions) == 5
    assert len(parsed.issues) == 1

    first = parsed.transactions[0]
    assert first["amount"] == -34900
    assert first["time"] == "09:12"
    assert first["account"] == "GPay"
    assert first["reference"] == "UPI900000000001"

    salary = next(t for t in parsed.transactions if "Salary" in t["description"])
    assert salary["amount"] == 8500000


def test_pdf_text_single_and_stacked_layouts() -> None:
    text = "\n".join([
        "Google Pay Transaction Statement",
        "Account: XX1234",
        "12 Nov 2025  Paid to Swiggy  ₹349.00",
        "13 Nov 2025",
        "Paid to Netflix",
        "₹649.00",
        "14 Nov 2025 Money received from Priya ₹2,000.00",
        "15 Nov 2025 Paid to Amazon ₹1,29,999.00",
        "Closing balance ₹10,000.00",
    ])
    parsed = parse_pdf_text(text, account="GPay")
    assert [t["amount"] for t in parsed.transactions] == [-34900, -64900, 200000, -12999900]
    assert [t["description"] for t in parsed.transactions] == [
        "Paid to Swiggy",
        "Paid to Netflix",
        "Money received from Priya",
        "Paid to Amazon",
    ]


# The two shapes a Google Pay statement PDF takes: the text extractor either
# drops every space (pypdf) or keeps them (pdf.js). Both must parse the same.
GPAY_COMPACT = "\n".join([
    "Transactionstatement",
    "8838485484,kal.dems.rest@gmail.com",
    "Page1of33",
    "Transactionstatementperiod",
    "01May2026-31October2026",
    "Sent",
    "₹2,68,038.33",
    "Received",
    "₹91,511",
    "Date&time Transactiondetails Amount",
    "03May,2026",
    "10:49AM",
    "PaidtoSelvaMani",
    "UPITransactionID:612375013035",
    "PaidbyStateBankofIndia9998",
    "₹100",
    "12May,2026",
    "03:44PM",
    "ReceivedfromVelmuruganP",
    "UPITransactionID:123011101569",
    "PaidtoStateBankofIndia9998",
    "₹50,000",
    "13May,2026",
    "12:21AM",
    "PaidtoAMIGOSBROADBANDPRIVATELIMITED",
    "UPITransactionID:613378763289",
    "PaidbyStateBankofIndia9998",
    "₹471",
])

GPAY_SPACED = "\n".join([
    "Transaction statement",
    "8838485484, kal.dems.rest@gmail.com",
    "Transaction statement period  Sent  Received",
    "01 May 2026 - 31 October 2026  ₹2,68,038.33  ₹91,511",
    "Date & time  Transaction details  Amount",
    "03 May, 2026  Paid to Selva Mani  ₹100",
    "10:49 AM  UPI Transaction ID: 612375013035",
    "Paid by State Bank of India 9998",
    "12 May, 2026  Received from Velmurugan P  ₹50,000",
    "03:44 PM  UPI Transaction ID: 123011101569",
    "Paid to State Bank of India 9998",
    "13 May, 2026  Paid to AMIGOS BROADBAND PRIVATE LIMITED  ₹471",
    "12:21 AM  UPI Transaction ID: 613378763289",
    "Paid by State Bank of India 9998",
    "Page 1 of 33",
    "Transaction statement",
])


def test_gpay_statement_layout(monkeypatch) -> None:
    compact = parse_pdf_text(GPAY_COMPACT)
    assert len(compact.transactions) == 3
    assert [t["date"] for t in compact.transactions] == ["2026-05-03", "2026-05-12", "2026-05-13"]
    assert [t["time"] for t in compact.transactions] == ["10:49", "15:44", "00:21"]
    assert [t["amount"] for t in compact.transactions] == [-10000, 5000000, -47100]
    assert [t["reference"] for t in compact.transactions] == [
        "612375013035", "123011101569", "613378763289",
    ]
    assert compact.transactions[0]["description"] == "Paid to Selva Mani"
    assert compact.transactions[1]["description"] == "Received from Velmurugan P"
    assert compact.transactions[0]["account"] == "State Bank of India 9998"
    assert compact.issues == []
    assert compact.meta["periodFrom"] == "2026-05-03"
    assert compact.meta["periodTo"] == "2026-05-13"


def test_gpay_statement_layout_survives_spaced_extraction() -> None:
    spaced = parse_pdf_text(GPAY_SPACED)
    assert len(spaced.transactions) == 3
    assert [t["amount"] for t in spaced.transactions] == [-10000, 5000000, -47100]
    assert [t["time"] for t in spaced.transactions] == ["10:49", "15:44", "00:21"]
    assert spaced.transactions[0]["description"] == "Paid to Selva Mani"
    assert spaced.transactions[0]["account"] == "State Bank of India 9998"


def test_pdf_without_transactions_reports_issue() -> None:
    parsed = parse_pdf_text("This file has no transaction table.")
    assert parsed.transactions == []
    assert parsed.issues


def test_xlsx_statement_bytes() -> None:
    workbook = Workbook()
    sheet = workbook.active
    sheet.append(["Transaction Date", "Narration", "Debit", "Credit", "Reference"])
    sheet.append(["2025-11-12", "UPI/SWIGGY/123456", 349.00, None, "UTR1"])
    sheet.append(["2025-11-13", "SALARY NOVEMBER", None, 85000.00, None])
    buffer = io.BytesIO()
    workbook.save(buffer)

    parsed = parse_statement("statement.xlsx", data=buffer.getvalue())
    assert parsed.meta["format"] == "xlsx"
    assert len(parsed.transactions) == 2
    assert parsed.transactions[0]["amount"] == -34900
    assert parsed.transactions[1]["amount"] == 8500000


def test_missing_header_reports_issue() -> None:
    parsed = parse_csv_statement("foo,bar\n1,2\n")
    assert parsed.transactions == []
    assert parsed.issues[0].message.startswith("Could not find a header row")


def test_parse_statement_handles_corrupt_file() -> None:
    parsed = parse_statement("statement.pdf", data=b"not really a pdf")
    assert parsed.transactions == []
    assert any("Parser failed" in issue.message for issue in parsed.issues)
