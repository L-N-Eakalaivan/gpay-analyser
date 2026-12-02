"""Statement library: uploads, metadata, groups/labels, selection analytics.

A statement owns its transactions and a copy of the original file. Selecting
several statements never double-counts a payment: analytics run through the
shared engine's `analyze_selection`, which deduplicates across statements.
"""
from __future__ import annotations

import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Response,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse

from ..config import Settings
from ..deps import get_cipher, get_current_user, get_db, get_ruleset, get_settings
from ..engine import analyze_selection, compare_selections, parse_statement, process_transactions
from ..schemas import (
    BulkStatementRequest,
    CompareRequest,
    ImportResult,
    SelectionExportRequest,
    SelectionRequest,
    StatementUpdate,
)
from ..security import FieldCipher
from ..services.exports import library_pdf, transactions_csv, transactions_xlsx
from ..services.library import (
    delete_statements,
    get_statement,
    group_descendants,
    group_rows,
    label_rows,
    list_statements,
    log_import,
    now_iso,
    set_statement_group,
    set_statement_labels,
    statement_labels_map,
    statement_transactions,
    store_original,
)
from ..services.store import (
    corrections_for,
    existing_fingerprints,
    log_sync_event,
    upsert_transaction,
)

router = APIRouter(prefix="/api/statements", tags=["statements"])

XLSX_MEDIA = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _now() -> str:
    return now_iso()


def _ids_from_form(value: str | None) -> list[str]:
    if not value:
        return []
    return [item.strip() for item in value.split(",") if item.strip()]


def _owned_statement(db: sqlite3.Connection, user_id: str, statement_id: str) -> sqlite3.Row:
    row = db.execute(
        "SELECT * FROM statements WHERE id = ? AND user_id = ?",
        (statement_id, user_id),
    ).fetchone()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Statement not found.")
    return row


@router.post("/import", response_model=ImportResult)
async def import_statement_file(
    file: UploadFile = File(...),
    name: str | None = Form(default=None),
    account: str | None = Form(default=None),
    group_id: str | None = Form(default=None, alias="groupId"),
    label_ids: str | None = Form(default=None, alias="labelIds"),
    commit: bool = Form(default=True),
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
    ruleset: dict = Depends(get_ruleset),
    settings: Settings = Depends(get_settings),
) -> ImportResult:
    payload = await file.read()
    if len(payload) > settings.max_upload_bytes:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Statement is larger than 12 MB.")
    if not payload:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The uploaded file is empty.")

    filename = file.filename or "statement.csv"
    parsed = parse_statement(filename, data=payload, account=account)
    existing = existing_fingerprints(db, user["id"])
    corrections = corrections_for(db, user["id"])

    statement_id = str(uuid.uuid4())
    batch = process_transactions(
        parsed.transactions,
        ruleset,
        existing=existing,
        corrections=corrections,
        statement_id=statement_id,
    )

    preview = [
        {
            "date": t["date"],
            "description": t["description"],
            "amount": t["amount"],
            "merchant": t["merchant"],
            "category": t["category"],
            "subcategory": t["subcategory"],
            "type": t["type"],
        }
        for t in batch["transactions"][:200]
    ]

    statement: dict[str, Any] | None = None
    stored_path: str | None = None
    checksum = ""
    if commit and batch["transactions"]:
        now = _now()
        stored_path, file_size, checksum = store_original(settings, statement_id, filename, payload)
        db.execute(
            """
            INSERT INTO statements (
                id, user_id, filename, name, format, account, period_from, period_to,
                imported_count, duplicate_count, skipped_count, stored_path, file_size,
                checksum, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                statement_id,
                user["id"],
                filename,
                (name or "").strip() or Path(filename).stem,
                parsed.meta.get("format", "csv"),
                parsed.meta.get("account") or account,
                parsed.meta.get("periodFrom"),
                parsed.meta.get("periodTo"),
                len(batch["transactions"]),
                len(batch["duplicates"]),
                len(parsed.issues),
                stored_path,
                file_size,
                checksum[:32],
                now,
                now,
            ),
        )
        for txn in batch["transactions"]:
            upsert_transaction(db, cipher, user["id"], txn)
            log_sync_event(db, user["id"], "transaction", txn["id"], "create", None, now)

        set_statement_group(db, user["id"], statement_id, group_id or None)
        set_statement_labels(db, user["id"], statement_id, _ids_from_form(label_ids))

        log_import(
            db,
            user["id"],
            statement_id=statement_id,
            filename=filename,
            stored_path=stored_path,
            fmt=parsed.meta.get("format", "csv"),
            file_size=file_size,
            checksum=checksum,
            imported=len(batch["transactions"]),
            duplicates=len(batch["duplicates"]),
            skipped=len(parsed.issues),
            status="committed",
        )
        db.commit()
        statement = get_statement(db, cipher, user["id"], statement_id)
    elif commit:
        log_import(
            db,
            user["id"],
            statement_id=None,
            filename=filename,
            stored_path=None,
            fmt=parsed.meta.get("format", "csv"),
            file_size=len(payload),
            checksum="",
            imported=0,
            duplicates=len(batch["duplicates"]),
            skipped=len(parsed.issues),
            status="duplicates-only",
        )
        db.commit()

    return ImportResult(
        statementId=statement["id"] if statement else None,
        imported=len(batch["transactions"]),
        duplicates=len(batch["duplicates"]),
        skipped=len(parsed.issues),
        uncategorised=batch["stats"]["uncategorised"],
        totalExpense=batch["stats"]["totalExpense"],
        totalIncome=batch["stats"]["totalIncome"],
        issues=[i.as_dict() for i in parsed.issues],
        meta=parsed.meta,
        preview=preview,
        statement=statement,
    )


@router.get("")
def list_statements_endpoint(
    search: str | None = None,
    group_id: str | None = Query(default=None, alias="groupId"),
    include_descendants: bool = Query(default=True, alias="includeDescendants"),
    label_id: list[str] | None = Query(default=None, alias="labelId"),
    label_mode: str = Query(default="any", pattern="^(any|all)$", alias="labelMode"),
    fmt: list[str] | None = Query(default=None, alias="format"),
    date_from: str | None = Query(default=None, alias="from"),
    date_to: str | None = Query(default=None, alias="to"),
    imported_from: str | None = Query(default=None, alias="importedFrom"),
    imported_to: str | None = Query(default=None, alias="importedTo"),
    min_count: int | None = Query(default=None, ge=0, alias="minCount"),
    max_count: int | None = Query(default=None, ge=0, alias="maxCount"),
    min_expense: int | None = Query(default=None, ge=0, alias="minExpense"),
    max_expense: int | None = Query(default=None, ge=0, alias="maxExpense"),
    min_income: int | None = Query(default=None, ge=0, alias="minIncome"),
    max_income: int | None = Query(default=None, ge=0, alias="maxIncome"),
    sort: str = Query(default="imported", pattern="^(name|date|spending|income|count|imported)$"),
    direction: str = Query(default="desc", pattern="^(asc|desc)$"),
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
) -> dict[str, Any]:
    statements = list_statements(db, cipher, user["id"])
    groups = group_rows(db, user["id"])
    labels = label_rows(db, user["id"])
    label_names = {label["id"]: label["name"] for label in labels}

    if group_id == "ungrouped":
        statements = [s for s in statements if not s["groupId"]]
    elif group_id:
        allowed = {group_id}
        if include_descendants:
            allowed = group_descendants(groups, group_id)
        statements = [s for s in statements if s["groupId"] in allowed]
    if label_id:
        wanted = set(label_id)
        if label_mode == "all":
            statements = [s for s in statements if wanted <= set(s["labelIds"])]
        else:
            statements = [s for s in statements if wanted & set(s["labelIds"])]
    if fmt:
        wanted_formats = {f.lower() for f in fmt}
        statements = [s for s in statements if s["format"].lower() in wanted_formats]
    if date_from or date_to:
        kept = []
        for s in statements:
            start = s["firstDate"] or s["periodFrom"]
            end = s["lastDate"] or s["periodTo"]
            if not start or not end:
                continue
            if date_from and end < date_from:
                continue
            if date_to and start > date_to:
                continue
            kept.append(s)
        statements = kept
    if imported_from:
        statements = [s for s in statements if s["importedAt"][:10] >= imported_from]
    if imported_to:
        statements = [s for s in statements if s["importedAt"][:10] <= imported_to]
    if min_count is not None:
        statements = [s for s in statements if s["transactionCount"] >= min_count]
    if max_count is not None:
        statements = [s for s in statements if s["transactionCount"] <= max_count]
    if min_expense is not None:
        statements = [s for s in statements if s["expense"] >= min_expense]
    if max_expense is not None:
        statements = [s for s in statements if s["expense"] <= max_expense]
    if min_income is not None:
        statements = [s for s in statements if s["income"] >= min_income]
    if max_income is not None:
        statements = [s for s in statements if s["income"] <= max_income]

    if search and search.strip():
        needle = search.strip().lower()
        statements = [
            s
            for s in statements
            if needle
            in " ".join(
                [
                    s["name"],
                    s["filename"],
                    s["description"] or "",
                    s["account"] or "",
                    s["groupPath"],
                    s["format"],
                    " ".join(label_names.get(lid, "") for lid in s["labelIds"]),
                ]
            ).lower()
        ]

    key = {
        "name": lambda s: s["name"].lower(),
        "date": lambda s: s["firstDate"] or "",
        "spending": lambda s: s["expense"],
        "income": lambda s: s["income"],
        "count": lambda s: s["transactionCount"],
        "imported": lambda s: s["importedAt"],
    }[sort]
    statements.sort(key=key, reverse=(direction == "desc"))

    return {
        "items": statements,
        "total": len(statements),
        "groups": groups,
        "labels": labels,
        "totals": {
            "statements": len(statements),
            "transactions": sum(s["transactionCount"] for s in statements),
            "income": sum(s["income"] for s in statements),
            "expense": sum(s["expense"] for s in statements),
            "net": sum(s["net"] for s in statements),
        },
    }


@router.get("/{statement_id}/detail")
def statement_detail(
    statement_id: str,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
    ruleset: dict = Depends(get_ruleset),
) -> dict[str, Any]:
    statement = get_statement(db, cipher, user["id"], statement_id)
    if statement is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Statement not found.")
    transactions = statement_transactions(db, cipher, user["id"], [statement_id])
    meta = [
        {
            "id": statement["id"],
            "name": statement["name"],
            "filename": statement["filename"],
            "format": statement["format"],
            "importedAt": statement["importedAt"],
            "periodFrom": statement["periodFrom"],
            "periodTo": statement["periodTo"],
            "groupId": statement["groupId"],
            "labelIds": statement["labelIds"],
        }
    ]
    analysis = analyze_selection(transactions, ruleset, statements=meta, statement_ids=[statement_id])
    history = db.execute(
        "SELECT filename, format, imported_count, duplicate_count, skipped_count, status, created_at"
        " FROM import_history WHERE user_id = ? AND statement_id = ? ORDER BY created_at DESC",
        (user["id"], statement_id),
    ).fetchall()
    return {
        "statement": statement,
        "transactions": transactions,
        "analysis": analysis,
        "labels": label_rows(db, user["id"]),
        "groups": group_rows(db, user["id"]),
        "history": [dict(row) for row in history],
    }


@router.get("/{statement_id}/file")
def download_original(
    statement_id: str,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
) -> FileResponse:
    row = _owned_statement(db, user["id"], statement_id)
    stored = row["stored_path"]
    if not stored or not Path(stored).exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "The original file is no longer available.")
    suffix = Path(stored).suffix or Path(row["filename"]).suffix
    download_name = f"{row['name'] or Path(row['filename']).stem}{suffix}"
    return FileResponse(
        stored,
        media_type="application/octet-stream",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(download_name)}"},
    )


@router.patch("/{statement_id}")
def update_statement(
    statement_id: str,
    payload: StatementUpdate,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
) -> dict[str, Any]:
    _owned_statement(db, user["id"], statement_id)
    fields = payload.model_fields_set
    updates: list[str] = []
    values: list[Any] = []
    if "name" in fields and payload.name:
        updates.append("name = ?")
        values.append(payload.name.strip())
    if "description" in fields:
        updates.append("description_enc = ?")
        values.append(cipher.encrypt((payload.description or "").strip() or None) if payload.description else None)
    if updates:
        updates.append("updated_at = ?")
        values.append(_now())
        values.append(statement_id)
        db.execute(f"UPDATE statements SET {', '.join(updates)} WHERE id = ?", values)
    if "groupId" in fields:
        try:
            set_statement_group(db, user["id"], statement_id, payload.groupId)
        except ValueError as error:
            raise HTTPException(status.HTTP_404_NOT_FOUND, str(error)) from error
    if "labelIds" in fields and payload.labelIds is not None:
        set_statement_labels(db, user["id"], statement_id, payload.labelIds)
    db.commit()

    statement = get_statement(db, cipher, user["id"], statement_id)
    assert statement is not None
    return statement


@router.post("/bulk")
def bulk_action(
    payload: BulkStatementRequest,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    ids = [sid for sid in dict.fromkeys(payload.ids)]
    owned = [
        row["id"]
        for row in db.execute(
            f"SELECT id FROM statements WHERE user_id = ? AND id IN ({','.join('?' * len(ids))})",
            (user["id"], *ids),
        ).fetchall()
    ]
    if not owned:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No matching statements.")

    if payload.action == "delete":
        result = delete_statements(db, settings, user["id"], owned)
        db.commit()
        return result

    if payload.action == "move":
        if not payload.groupId:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "A target group is required.")
        group = db.execute(
            "SELECT id FROM groups WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
            (payload.groupId, user["id"]),
        ).fetchone()
        if group is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Target group not found.")
        for statement_id in owned:
            set_statement_group(db, user["id"], statement_id, payload.groupId)
        db.commit()
        return {"moved": len(owned), "groupId": payload.groupId}

    if payload.action in {"label", "unlabel"}:
        if not payload.labelId:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "A label is required.")
        label = db.execute(
            "SELECT id FROM labels WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
            (payload.labelId, user["id"]),
        ).fetchone()
        if label is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Label not found.")
        for statement_id in owned:
            if payload.action == "label":
                db.execute(
                    "INSERT OR IGNORE INTO statement_labels (statement_id, label_id) VALUES (?, ?)",
                    (statement_id, payload.labelId),
                )
            else:
                db.execute(
                    "DELETE FROM statement_labels WHERE statement_id = ? AND label_id = ?",
                    (statement_id, payload.labelId),
                )
        db.commit()
        return {"updated": len(owned)}

    raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Unknown action.")


def _selection_meta(
    db: sqlite3.Connection,
    cipher: FieldCipher,
    user_id: str,
    ids: list[str],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    statements = [s for s in list_statements(db, cipher, user_id) if s["id"] in set(ids)]
    if not statements:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No matching statements.")
    meta = [
        {
            "id": s["id"],
            "name": s["name"],
            "filename": s["filename"],
            "format": s["format"],
            "importedAt": s["importedAt"],
            "periodFrom": s["periodFrom"],
            "periodTo": s["periodTo"],
            "groupId": s["groupId"],
            "labelIds": s["labelIds"],
        }
        for s in statements
    ]
    return statements, meta


@router.post("/analyze")
def analyze_statements(
    payload: SelectionRequest,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
    ruleset: dict = Depends(get_ruleset),
) -> dict[str, Any]:
    ids = list(dict.fromkeys(payload.ids))
    statements, meta = _selection_meta(db, cipher, user["id"], ids)
    transactions = statement_transactions(db, cipher, user["id"], ids)
    analysis = analyze_selection(transactions, ruleset, statements=meta, statement_ids=ids)
    return {
        "analysis": analysis,
        "statements": statements,
        "groups": group_rows(db, user["id"]),
        "labels": label_rows(db, user["id"]),
    }


@router.post("/compare")
def compare_statements(
    payload: CompareRequest,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
    ruleset: dict = Depends(get_ruleset),
) -> dict[str, Any]:
    groups = group_rows(db, user["id"])
    all_statements = list_statements(db, cipher, user["id"])
    entries: list[dict[str, Any]] = []
    selection_meta: list[dict[str, Any]] = []

    for selection in payload.selections:
        if selection.type == "group":
            group = next((g for g in groups if g["id"] == selection.id), None)
            if group is None:
                raise HTTPException(status.HTTP_404_NOT_FOUND, "Group not found.")
            ids = [
                s["id"]
                for s in all_statements
                if s["groupId"] in group_descendants(groups, group["id"])
            ]
            name = selection.name or group["name"]
        else:
            ids = [selection.id]
            statement = next((s for s in all_statements if s["id"] == selection.id), None)
            if statement is None:
                raise HTTPException(status.HTTP_404_NOT_FOUND, "Statement not found.")
            name = selection.name or statement["name"]
            selection_meta.append({
                "id": statement["id"],
                "name": statement["name"],
                "filename": statement["filename"],
                "format": statement["format"],
                "importedAt": statement["importedAt"],
                "periodFrom": statement["periodFrom"],
                "periodTo": statement["periodTo"],
                "groupId": statement["groupId"],
                "labelIds": statement["labelIds"],
            })
        transactions = statement_transactions(db, cipher, user["id"], ids)
        entries.append({"id": selection.id, "name": name, "transactions": transactions})

    result = compare_selections(entries, ruleset)
    return result


@router.post("/export")
def export_selection(
    payload: SelectionExportRequest,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
    ruleset: dict = Depends(get_ruleset),
) -> Response:
    ids = list(dict.fromkeys(payload.ids))
    statements, meta = _selection_meta(db, cipher, user["id"], ids)
    transactions = statement_transactions(db, cipher, user["id"], ids)
    title = (payload.title or f"GPay Analyser — {len(ids)} statement(s)").strip()
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d")

    if payload.format == "csv":
        payload_bytes = transactions_csv(transactions)
        media = "text/csv; charset=utf-8"
        extension = "csv"
    elif payload.format == "pdf":
        analysis = analyze_selection(transactions, ruleset, statements=meta, statement_ids=ids)
        payload_bytes = library_pdf(title, statements, analysis, ruleset)
        media = "application/pdf"
        extension = "pdf"
    else:
        payload_bytes = transactions_xlsx(transactions, ruleset, title=title)
        media = XLSX_MEDIA
        extension = "xlsx"

    filename = f"gpay-analyser-selection-{stamp}.{extension}"
    return Response(
        content=payload_bytes,
        media_type=media,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.delete("/{statement_id}")
def delete_statement(
    statement_id: str,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    _owned_statement(db, user["id"], statement_id)
    result = delete_statements(db, settings, user["id"], [statement_id])
    db.commit()
    return {"deleted": True, **result}
