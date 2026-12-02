"""File exports: Excel, CSV and PDF."""
from __future__ import annotations

import sqlite3
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Query, Response

from ..deps import get_cipher, get_current_user, get_db, get_ruleset
from ..engine import filter_transactions, sort_transactions
from ..security import FieldCipher
from ..services.exports import monthly_pdf, transactions_csv, transactions_xlsx
from ..services.store import list_transactions

router = APIRouter(prefix="/api/export", tags=["export"])

XLSX_MEDIA = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


@router.get("/transactions.xlsx")
def export_xlsx(
    date_from: str | None = Query(default=None, alias="from"),
    date_to: str | None = Query(default=None, alias="to"),
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
    ruleset: dict = Depends(get_ruleset),
) -> Response:
    rows = filter_transactions(
        list_transactions(db, cipher, user["id"]),
        {"from": date_from, "to": date_to},
    )
    payload = transactions_xlsx(rows, ruleset)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d")
    return Response(
        content=payload,
        media_type=XLSX_MEDIA,
        headers={"Content-Disposition": f'attachment; filename="gpay-analyser-{stamp}.xlsx"'},
    )


@router.get("/transactions.csv")
def export_csv(
    date_from: str | None = Query(default=None, alias="from"),
    date_to: str | None = Query(default=None, alias="to"),
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
) -> Response:
    rows = sort_transactions(
        filter_transactions(
            list_transactions(db, cipher, user["id"]),
            {"from": date_from, "to": date_to},
        )
    )
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d")
    return Response(
        content=transactions_csv(rows),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="gpay-analyser-{stamp}.csv"'},
    )


@router.get("/report.pdf")
def export_pdf(
    month: str = Query(..., pattern=r"^\d{4}-\d{2}$"),
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
    ruleset: dict = Depends(get_ruleset),
) -> Response:
    rows = list_transactions(db, cipher, user["id"])
    payload = monthly_pdf(month, rows, ruleset, account_label=user["email"])
    return Response(
        content=payload,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="gpay-report-{month}.pdf"'},
    )
