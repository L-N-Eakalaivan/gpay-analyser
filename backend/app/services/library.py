"""Statement library persistence: files, groups, labels and selection queries."""
from __future__ import annotations

import hashlib
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable

from ..config import Settings
from ..security import FieldCipher

ALLOWED_SUFFIXES = {".pdf", ".csv", ".xlsx", ".xls"}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def files_dir(settings: Settings) -> Path:
    directory = settings.data_dir / "statements"
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def store_original(
    settings: Settings,
    statement_id: str,
    filename: str,
    payload: bytes,
) -> tuple[str, int, str]:
    """Copy the uploaded file next to the database so exports stay reproducible.

    The original is kept forever, even when its statement row is deleted: the
    import history points at it and a user may need the source document.
    """
    suffix = Path(filename).suffix.lower()
    if suffix not in ALLOWED_SUFFIXES:
        suffix = ".dat"
    target = files_dir(settings) / f"{statement_id}{suffix}"
    target.write_bytes(payload)
    checksum = hashlib.sha256(payload).hexdigest()
    return str(target), len(payload), checksum


def archive_original(settings: Settings, stored_path: str | None) -> None:
    if not stored_path:
        return
    source = Path(stored_path)
    if not source.exists():
        return
    archive = files_dir(settings) / "archive"
    archive.mkdir(parents=True, exist_ok=True)
    destination = archive / f"{now_iso().replace(':', '')}-{source.name}"
    try:
        source.replace(destination)
    except OSError:  # pragma: no cover - file locked on Windows
        pass


def stats_by_statement(db: sqlite3.Connection, user_id: str) -> dict[str, dict[str, Any]]:
    rows = db.execute(
        """
        SELECT statement_id,
               COUNT(*) AS count,
               MIN(date) AS first_date,
               MAX(date) AS last_date,
               SUM(CASE WHEN type = 'expense' THEN ABS(amount) ELSE 0 END) AS expense,
               SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END) AS income
        FROM transactions
        WHERE user_id = ? AND deleted_at IS NULL AND statement_id IS NOT NULL
        GROUP BY statement_id
        """,
        (user_id,),
    ).fetchall()
    out: dict[str, dict[str, Any]] = {}
    for row in rows:
        income = int(row["income"] or 0)
        expense = int(row["expense"] or 0)
        out[row["statement_id"]] = {
            "count": int(row["count"]),
            "income": income,
            "expense": expense,
            "net": income - expense,
            "firstDate": row["first_date"],
            "lastDate": row["last_date"],
        }
    return out


def label_rows(db: sqlite3.Connection, user_id: str) -> list[dict[str, Any]]:
    rows = db.execute(
        "SELECT * FROM labels WHERE user_id = ? AND deleted_at IS NULL ORDER BY name COLLATE NOCASE",
        (user_id,),
    ).fetchall()
    return [
        {
            "id": r["id"],
            "name": r["name"],
            "color": r["color"],
            "createdAt": r["created_at"],
            "updatedAt": r["updated_at"],
        }
        for r in rows
    ]


def group_rows(db: sqlite3.Connection, user_id: str) -> list[dict[str, Any]]:
    rows = db.execute(
        "SELECT * FROM groups WHERE user_id = ? AND deleted_at IS NULL"
        " ORDER BY sort_order, name COLLATE NOCASE",
        (user_id,),
    ).fetchall()
    return [
        {
            "id": r["id"],
            "name": r["name"],
            "parentId": r["parent_id"],
            "color": r["color"],
            "icon": r["icon"],
            "description": r["description"],
            "sortOrder": r["sort_order"],
            "createdAt": r["created_at"],
            "updatedAt": r["updated_at"],
        }
        for r in rows
    ]


def group_descendants(groups: list[dict[str, Any]], root_id: str) -> set[str]:
    ids = {root_id}
    changed = True
    while changed:
        changed = False
        for group in groups:
            if group["parentId"] in ids and group["id"] not in ids:
                ids.add(group["id"])
                changed = True
    return ids


def group_path(group_id: str | None, groups: list[dict[str, Any]]) -> str:
    if not group_id:
        return "Ungrouped"
    by_id = {g["id"]: g for g in groups}
    names: list[str] = []
    cursor = by_id.get(group_id)
    guard = 0
    while cursor and guard < 25:
        names.insert(0, cursor["name"])
        parent = cursor["parentId"]
        cursor = by_id.get(parent) if parent else None
        guard += 1
    return " / ".join(names) or "Ungrouped"


def statement_group_map(db: sqlite3.Connection, user_id: str) -> dict[str, str | None]:
    rows = db.execute(
        "SELECT sg.statement_id, sg.group_id FROM statement_groups sg"
        " JOIN statements s ON s.id = sg.statement_id WHERE s.user_id = ?",
        (user_id,),
    ).fetchall()
    return {r["statement_id"]: r["group_id"] for r in rows}


def statement_labels_map(db: sqlite3.Connection, user_id: str) -> dict[str, list[str]]:
    rows = db.execute(
        "SELECT sl.statement_id, sl.label_id FROM statement_labels sl"
        " JOIN statements s ON s.id = sl.statement_id"
        " JOIN labels l ON l.id = sl.label_id"
        " WHERE s.user_id = ? AND l.deleted_at IS NULL",
        (user_id,),
    ).fetchall()
    out: dict[str, list[str]] = {}
    for row in rows:
        out.setdefault(row["statement_id"], []).append(row["label_id"])
    return out


def statement_payload(
    row: sqlite3.Row,
    cipher: FieldCipher,
    stats: dict[str, Any] | None,
    group_id: str | None,
    label_ids: list[str],
    groups: list[dict[str, Any]],
) -> dict[str, Any]:
    stats = stats or {}
    return {
        "id": row["id"],
        "name": row["name"] or row["filename"],
        "filename": row["filename"],
        "description": cipher.decrypt(row["description_enc"]),
        "format": row["format"],
        "account": row["account"],
        "importedAt": row["created_at"],
        "updatedAt": row["updated_at"] or row["created_at"],
        "periodFrom": row["period_from"],
        "periodTo": row["period_to"],
        "transactionCount": int(stats.get("count") or 0),
        "income": int(stats.get("income") or 0),
        "expense": int(stats.get("expense") or 0),
        "net": int(stats.get("net") or 0),
        "firstDate": stats.get("firstDate"),
        "lastDate": stats.get("lastDate"),
        "importedCount": row["imported_count"],
        "duplicateCount": row["duplicate_count"],
        "skippedCount": row["skipped_count"],
        "fileSize": int(row["file_size"] or 0),
        "groupId": group_id,
        "groupPath": group_path(group_id, groups),
        "labelIds": sorted(label_ids),
    }


def list_statements(
    db: sqlite3.Connection,
    cipher: FieldCipher,
    user_id: str,
) -> list[dict[str, Any]]:
    groups = group_rows(db, user_id)
    group_map = statement_group_map(db, user_id)
    labels_map = statement_labels_map(db, user_id)
    stats = stats_by_statement(db, user_id)
    rows = db.execute(
        "SELECT * FROM statements WHERE user_id = ? ORDER BY created_at DESC",
        (user_id,),
    ).fetchall()
    return [
        statement_payload(
            row,
            cipher,
            stats.get(row["id"]),
            group_map.get(row["id"]),
            labels_map.get(row["id"], []),
            groups,
        )
        for row in rows
    ]


def get_statement(
    db: sqlite3.Connection,
    cipher: FieldCipher,
    user_id: str,
    statement_id: str,
) -> dict[str, Any] | None:
    row = db.execute(
        "SELECT * FROM statements WHERE id = ? AND user_id = ?",
        (statement_id, user_id),
    ).fetchone()
    if row is None:
        return None
    for statement in list_statements(db, cipher, user_id):
        if statement["id"] == statement_id:
            return statement
    return None


def set_statement_group(
    db: sqlite3.Connection,
    user_id: str,
    statement_id: str,
    group_id: str | None,
) -> None:
    if group_id:
        owned = db.execute(
            "SELECT id FROM groups WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
            (group_id, user_id),
        ).fetchone()
        if owned is None:
            raise ValueError("Unknown group.")
        db.execute(
            "INSERT INTO statement_groups (statement_id, group_id, assigned_at) VALUES (?, ?, ?)"
            " ON CONFLICT(statement_id) DO UPDATE SET group_id = excluded.group_id,"
            " assigned_at = excluded.assigned_at",
            (statement_id, group_id, now_iso()),
        )
    else:
        db.execute(
            "INSERT INTO statement_groups (statement_id, group_id, assigned_at) VALUES (?, NULL, ?)"
            " ON CONFLICT(statement_id) DO UPDATE SET group_id = NULL",
            (statement_id, now_iso()),
        )


def set_statement_labels(
    db: sqlite3.Connection,
    user_id: str,
    statement_id: str,
    label_ids: Iterable[str],
) -> None:
    wanted: list[str] = []
    for label_id in label_ids:
        owned = db.execute(
            "SELECT id FROM labels WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
            (label_id, user_id),
        ).fetchone()
        if owned is not None:
            wanted.append(label_id)
    db.execute("DELETE FROM statement_labels WHERE statement_id = ?", (statement_id,))
    for label_id in dict.fromkeys(wanted):
        db.execute(
            "INSERT OR IGNORE INTO statement_labels (statement_id, label_id) VALUES (?, ?)",
            (statement_id, label_id),
        )


def delete_statements(
    db: sqlite3.Connection,
    settings: Settings,
    user_id: str,
    ids: Iterable[str],
) -> dict[str, Any]:
    """Remove statement rows; transactions are tombstoned for sync, files kept."""
    now = now_iso()
    removed = 0
    transactions = 0
    for statement_id in ids:
        row = db.execute(
            "SELECT id, stored_path FROM statements WHERE id = ? AND user_id = ?",
            (statement_id, user_id),
        ).fetchone()
        if row is None:
            continue
        cursor = db.execute(
            "UPDATE transactions SET deleted_at = ?, updated_at = ?"
            " WHERE user_id = ? AND statement_id = ? AND deleted_at IS NULL",
            (now, now, user_id, statement_id),
        )
        transactions += cursor.rowcount
        archive_original(settings, row["stored_path"])
        db.execute("DELETE FROM statements WHERE id = ? AND user_id = ?", (statement_id, user_id))
        removed += 1
    return {"deleted": removed, "transactionsRemoved": transactions}


def create_group(
    db: sqlite3.Connection,
    user_id: str,
    *,
    name: str,
    parent_id: str | None,
    color: str,
    icon: str,
    description: str | None,
) -> dict[str, Any]:
    now = now_iso()
    group_id = f"grp_{uuid.uuid4().hex[:16]}"
    if parent_id:
        parent = db.execute(
            "SELECT id FROM groups WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
            (parent_id, user_id),
        ).fetchone()
        if parent is None:
            raise ValueError("Parent group not found.")
    db.execute(
        "INSERT INTO groups (id, user_id, name, parent_id, color, icon, description,"
        " sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (group_id, user_id, name, parent_id, color, icon, description, 0, now, now),
    )
    return {
        "id": group_id,
        "name": name,
        "parentId": parent_id,
        "color": color,
        "icon": icon,
        "description": description,
        "sortOrder": 0,
        "createdAt": now,
        "updatedAt": now,
    }


def delete_group(db: sqlite3.Connection, user_id: str, group_id: str) -> bool:
    row = db.execute(
        "SELECT id, parent_id FROM groups WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
        (group_id, user_id),
    ).fetchone()
    if row is None:
        return False
    now = now_iso()
    db.execute(
        "UPDATE groups SET parent_id = ?, updated_at = ? WHERE parent_id = ? AND user_id = ?",
        (row["parent_id"], now, group_id, user_id),
    )
    db.execute(
        "UPDATE groups SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?",
        (now, now, group_id, user_id),
    )
    # Statements survive: they simply become ungrouped.
    db.execute(
        "UPDATE statement_groups SET group_id = NULL WHERE group_id = ?"
        " AND statement_id IN (SELECT id FROM statements WHERE user_id = ?)",
        (group_id, user_id),
    )
    return True


def statement_transactions(
    db: sqlite3.Connection,
    cipher: FieldCipher,
    user_id: str,
    statement_ids: list[str],
) -> list[dict[str, Any]]:
    """Transactions for a selection, with the engine-only fields included."""
    from .store import TXN_COLUMNS, row_to_transaction

    wanted = [sid for sid in dict.fromkeys(statement_ids) if sid]
    if not wanted:
        return []
    placeholders = ",".join("?" * len(wanted))
    rows = db.execute(
        f"SELECT {TXN_COLUMNS} FROM transactions WHERE user_id = ?"
        f" AND deleted_at IS NULL AND statement_id IN ({placeholders})",
        (user_id, *wanted),
    ).fetchall()

    from ..engine import normalize_description

    out: list[dict[str, Any]] = []
    for row in rows:
        txn = row_to_transaction(row, cipher)
        txn["fingerprint"] = row["fingerprint"]
        txn["normalized"] = normalize_description(txn["description"])
        out.append(txn)
    return out


def log_import(
    db: sqlite3.Connection,
    user_id: str,
    *,
    statement_id: str | None,
    filename: str,
    stored_path: str | None,
    fmt: str,
    file_size: int,
    checksum: str,
    imported: int,
    duplicates: int,
    skipped: int,
    status: str,
) -> None:
    db.execute(
        "INSERT INTO import_history (id, user_id, statement_id, filename, stored_path, format,"
        " file_size, checksum, imported_count, duplicate_count, skipped_count, status, created_at)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (
            f"imp_{uuid.uuid4().hex[:16]}",
            user_id,
            statement_id,
            filename,
            stored_path,
            fmt,
            file_size,
            checksum,
            imported,
            duplicates,
            skipped,
            status,
            now_iso(),
        ),
    )
