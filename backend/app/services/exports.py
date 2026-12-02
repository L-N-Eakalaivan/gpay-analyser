"""Excel and PDF report generation."""
from __future__ import annotations

import io
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from ..engine import build_analytics, monthly_totals, summarize

HEADER_FILL = PatternFill("solid", fgColor="0F172A")
HEADER_FONT = Font(color="FFFFFF", bold=True)


def _style_header(worksheet, columns: int) -> None:
    for col in range(1, columns + 1):
        cell = worksheet.cell(row=1, column=col)
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT
        cell.alignment = Alignment(horizontal="left")
    worksheet.freeze_panes = "A2"


def _autosize(worksheet) -> None:
    for column_cells in worksheet.columns:
        letter = get_column_letter(column_cells[0].column)
        longest = max((len(str(c.value)) for c in column_cells if c.value is not None), default=10)
        worksheet.column_dimensions[letter].width = min(max(12, longest + 2), 52)


def transactions_xlsx(
    transactions: list[dict[str, Any]],
    ruleset: dict[str, Any],
    *,
    title: str = "GPay Analyser",
) -> bytes:
    """Workbook with Transactions, Monthly and Category sheets (amounts in INR)."""
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Transactions"
    headers = [
        "Date", "Merchant", "Description", "Category", "Subcategory",
        "Type", "Amount (INR)", "Account", "Reference", "Source",
    ]
    sheet.append(headers)
    for txn in sorted(transactions, key=lambda t: t["date"], reverse=True):
        sheet.append([
            txn["date"],
            txn["merchant"],
            txn.get("description", ""),
            txn["category"],
            txn["subcategory"],
            txn["type"],
            round(txn["amount"] / 100, 2),
            txn.get("account") or "",
            txn.get("reference") or "",
            txn.get("source", "rule"),
        ])
    for row in sheet.iter_rows(min_row=2, min_col=7, max_col=7):
        row[0].number_format = '#,##0.00'
    _style_header(sheet, len(headers))
    _autosize(sheet)

    summary_sheet = workbook.create_sheet("Monthly")
    months = monthly_totals(transactions)
    summary_sheet.append(["Month", "Income (INR)", "Expense (INR)", "Net (INR)", "Transactions"])
    for month in months:
        summary_sheet.append([
            month["month"],
            month["income"] / 100,
            month["expense"] / 100,
            month["net"] / 100,
            month["count"],
        ])
    for row in summary_sheet.iter_rows(min_row=2, min_col=2, max_col=4):
        for cell in row:
            cell.number_format = '#,##0.00'
    _style_header(summary_sheet, 5)
    _autosize(summary_sheet)

    category_sheet = workbook.create_sheet("Categories")
    analytics = build_analytics(transactions, ruleset)
    category_sheet.append(["Category", "Total (INR)", "Transactions", "Share %"])
    for category in analytics["expenses"]:
        category_sheet.append([
            category["name"], category["total"] / 100, category["count"], category["share"],
        ])
    for row in category_sheet.iter_rows(min_row=2, min_col=2, max_col=2):
        row[0].number_format = '#,##0.00'
    _style_header(category_sheet, 4)
    _autosize(category_sheet)

    buffer = io.BytesIO()
    workbook.properties.creator = title
    workbook.save(buffer)
    return buffer.getvalue()


def transactions_csv(transactions: list[dict[str, Any]]) -> bytes:
    import csv

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow([
        "Date", "Merchant", "Description", "Category", "Subcategory",
        "Type", "Amount", "Account", "Reference",
    ])
    for txn in sorted(transactions, key=lambda t: t["date"]):
        writer.writerow([
            txn["date"], txn["merchant"], txn.get("description", ""), txn["category"],
            txn["subcategory"], txn["type"], f"{txn['amount'] / 100:.2f}",
            txn.get("account") or "", txn.get("reference") or "",
        ])
    return buffer.getvalue().encode("utf-8")


def _rs(paise: int) -> str:
    """Rupee text without the ₹ glyph, which the built-in PDF fonts lack."""
    value = paise / 100
    sign = "-" if value < 0 else ""
    return f"{sign}Rs {abs(value):,.2f}"


def library_pdf(
    title: str,
    statements: list[dict[str, Any]],
    analysis: dict[str, Any],
    ruleset: dict[str, Any],
) -> bytes:
    """Combined report for a statement selection (deduplicated totals)."""
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    summary = analysis["summary"]
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=18 * mm,
        bottomMargin=18 * mm,
        title=title,
        author="GPay Analyser",
    )
    styles = getSampleStyleSheet()
    heading = ParagraphStyle(
        "Heading", parent=styles["Heading1"], fontSize=18, spaceAfter=4,
        textColor=colors.HexColor("#0B1220"),
    )
    sub = ParagraphStyle(
        "Sub", parent=styles["Normal"], fontSize=9, textColor=colors.HexColor("#64748B"),
    )
    table_style = TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F172A")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTSIZE", (0, 0), (-1, -1), 8.5),
        ("ALIGN", (1, 0), (-1, -1), "RIGHT"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
        ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#E2E8F0")),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ])

    story: list[Any] = [
        Paragraph(title, heading),
        Paragraph(
            f"{len(statements)} statement(s) · {analysis.get('from') or '—'} to "
            f"{analysis.get('to') or '—'} · generated locally",
            sub,
        ),
        Spacer(1, 6 * mm),
        Table(
            [
                ["Received", "Sent", "Net", "Transactions"],
                [
                    _rs(summary["income"]),
                    _rs(summary["sent"]),
                    _rs(summary["net"]),
                    str(summary["count"]),
                ],
            ],
            colWidths=[42 * mm] * 4,
            style=table_style,
        ),
        Spacer(1, 3 * mm),
        Table(
            [
                ["Average", "Median", "Refunds", "Transfers"],
                [
                    _rs(summary["average"]),
                    _rs(summary["median"]),
                    _rs(summary["refunds"]),
                    f"{summary['transfers']} · {_rs(summary['transferTotal'])}",
                ],
            ],
            colWidths=[42 * mm] * 4,
            style=table_style,
        ),
        Spacer(1, 7 * mm),
        Paragraph("Statements included", styles["Heading3"]),
    ]

    statement_rows = [["Statement", "Period", "Txns", "Sent", "Received"]]
    for statement in statements:
        statement_rows.append([
            statement["name"],
            f"{statement.get('firstDate') or '—'} → {statement.get('lastDate') or '—'}",
            str(statement["transactionCount"]),
            _rs(statement["expense"]),
            _rs(statement["income"]),
        ])
    story.append(Table(
        statement_rows,
        colWidths=[62 * mm, 44 * mm, 16 * mm, 30 * mm, 30 * mm],
        repeatRows=1,
        style=table_style,
    ))

    if analysis.get("duplicates"):
        story += [
            Spacer(1, 4 * mm),
            Paragraph(
                f"{len(analysis['duplicates'])} overlapping transaction(s) were counted once.",
                sub,
            ),
        ]

    story += [Spacer(1, 7 * mm), Paragraph("Spending by category", styles["Heading3"])]
    category_rows = [["Category", "Spent", "Txns", "Share"]]
    for category in analysis["categories"][:15]:
        category_rows.append([
            category["name"], _rs(category["total"]), str(category["count"]),
            f"{category['share']:.1f}%",
        ])
    if len(category_rows) == 1:
        category_rows.append(["No expenses", _rs(0), "0", "0%"])
    story.append(Table(
        category_rows,
        colWidths=[72 * mm, 44 * mm, 20 * mm, 22 * mm],
        repeatRows=1,
        style=table_style,
    ))

    story += [Spacer(1, 7 * mm), Paragraph("Top merchants", styles["Heading3"])]
    merchant_rows = [["Merchant", "Spent", "Payments", "Average"]]
    for merchant in analysis["merchants"][:15]:
        merchant_rows.append([
            merchant["merchant"], _rs(merchant["total"]), str(merchant["count"]),
            _rs(merchant["average"]),
        ])
    if len(merchant_rows) == 1:
        merchant_rows.append(["No merchant activity", _rs(0), "0", _rs(0)])
    story.append(Table(
        merchant_rows,
        colWidths=[72 * mm, 42 * mm, 20 * mm, 26 * mm],
        repeatRows=1,
        style=table_style,
    ))

    story += [
        Spacer(1, 8 * mm),
        Paragraph(
            "Generated on this device. GPay Analyser never stores UPI PINs, OTPs or "
            "banking credentials.",
            sub,
        ),
    ]
    doc.build(story)
    return buffer.getvalue()


def monthly_pdf(
    month: str,
    transactions: list[dict[str, Any]],
    ruleset: dict[str, Any],
    *,
    account_label: str = "All accounts",
) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    month_txns = [t for t in transactions if t["date"].startswith(month)]
    summary = summarize(month_txns)
    analytics = build_analytics(month_txns, ruleset)

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=18 * mm,
        bottomMargin=18 * mm,
        title=f"GPay Analyser — {month}",
        author="GPay Analyser",
    )
    styles = getSampleStyleSheet()
    heading = ParagraphStyle("Heading", parent=styles["Heading1"], fontSize=18, spaceAfter=4, textColor=colors.HexColor("#0B1220"))
    sub = ParagraphStyle("Sub", parent=styles["Normal"], fontSize=9, textColor=colors.HexColor("#64748B"))

    story: list[Any] = [
        Paragraph(f"Monthly report — {month}", heading),
        Paragraph(f"GPay Analyser · {account_label} · generated locally", sub),
        Spacer(1, 8 * mm),
    ]

    summary_table = Table(
        [
            ["Income", "Expenses", "Net savings", "Savings rate"],
            [_rs(summary["income"]), _rs(summary["expense"]), _rs(summary["net"]), f"{summary['savingsRate']:.1f}%"],
        ],
        colWidths=[42 * mm] * 4,
    )
    summary_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F172A")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, -1), "Helvetica"),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("ALIGN", (0, 0), (-1, -1), "CENTER"),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
    ]))
    story += [summary_table, Spacer(1, 8 * mm), Paragraph("Spending by category", styles["Heading3"])]

    rows = [["Category", "Spent", "Txns", "Share"]]
    for category in analytics["expenses"][:12]:
        rows.append([category["name"], _rs(category["total"]), str(category["count"]), f"{category['share']:.1f}%"])
    if len(rows) == 1:
        rows.append(["No expenses recorded", _rs(0), "0", "0%"])

    category_table = Table(rows, colWidths=[70 * mm, 45 * mm, 22 * mm, 22 * mm], repeatRows=1)
    category_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F172A")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTSIZE", (0, 0), (-1, -1), 8.5),
        ("ALIGN", (1, 0), (-1, -1), "RIGHT"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
        ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#E2E8F0")),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    story += [category_table, Spacer(1, 8 * mm), Paragraph("Top merchants", styles["Heading3"])]

    merchant_rows = [["Merchant", "Spent", "Visits", "Average"]]
    for merchant in analytics["merchants"][:10]:
        merchant_rows.append([
            merchant["merchant"], _rs(merchant["total"]), str(merchant["count"]), _rs(merchant["average"]),
        ])
    if len(merchant_rows) == 1:
        merchant_rows.append(["No merchant activity", _rs(0), "0", _rs(0)])

    merchant_table = Table(merchant_rows, colWidths=[70 * mm, 42 * mm, 22 * mm, 30 * mm], repeatRows=1)
    merchant_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F172A")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTSIZE", (0, 0), (-1, -1), 8.5),
        ("ALIGN", (1, 0), (-1, -1), "RIGHT"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
        ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#E2E8F0")),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    story += [merchant_table, Spacer(1, 6 * mm)]

    if analytics["recurring"]:
        story.append(Paragraph("Recurring payments", styles["Heading3"]))
        recurring_rows = [["Merchant", "Amount", "Cadence", "Next expected"]]
        for item in analytics["recurring"][:8]:
            recurring_rows.append([
                item["merchant"], _rs(item["amount"]), item["cadence"].title(), item["nextExpected"],
            ])
        recurring_table = Table(recurring_rows, colWidths=[60 * mm, 40 * mm, 32 * mm, 32 * mm], repeatRows=1)
        recurring_table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F172A")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTSIZE", (0, 0), (-1, -1), 8.5),
            ("ALIGN", (1, 0), (-1, -1), "RIGHT"),
            ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#E2E8F0")),
        ]))
        story.append(recurring_table)

    story += [
        Spacer(1, 8 * mm),
        Paragraph(
            "Generated on this device. GPay Analyser never stores UPI PINs, OTPs or banking credentials.",
            sub,
        ),
    ]
    doc.build(story)
    return buffer.getvalue()
