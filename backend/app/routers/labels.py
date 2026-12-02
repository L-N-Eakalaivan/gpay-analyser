"""Custom labels: many per statement, independent of groups."""
from __future__ import annotations

import sqlite3
import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status

from ..deps import get_current_user, get_db
from ..schemas import LabelIn, LabelUpdate
from ..services.library import label_rows, now_iso

router = APIRouter(prefix="/api/labels", tags=["labels"])


def _counts(db: sqlite3.Connection, user_id: str) -> dict[str, int]:
    rows = db.execute(
        "SELECT sl.label_id, COUNT(*) AS c FROM statement_labels sl"
        " JOIN statements s ON s.id = sl.statement_id"
        " WHERE s.user_id = ? GROUP BY sl.label_id",
        (user_id,),
    ).fetchall()
    return {row["label_id"]: int(row["c"]) for row in rows}


def _duplicate(db: sqlite3.Connection, user_id: str, name: str, exclude: str | None = None) -> bool:
    rows = db.execute(
        "SELECT id FROM labels WHERE user_id = ? AND deleted_at IS NULL"
        " AND LOWER(name) = ?",
        (user_id, name.strip().lower()),
    ).fetchall()
    return any(row["id"] != exclude for row in rows)


@router.get("")
def list_labels(
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
) -> dict[str, Any]:
    counts = _counts(db, user["id"])
    labels = label_rows(db, user["id"])
    for label in labels:
        label["count"] = counts.get(label["id"], 0)
    return {"labels": labels}


@router.post("", status_code=status.HTTP_201_CREATED)
def add_label(
    payload: LabelIn,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
) -> dict[str, Any]:
    name = payload.name.strip()
    if _duplicate(db, user["id"], name):
        raise HTTPException(status.HTTP_409_CONFLICT, "A label with that name already exists.")
    now = now_iso()
    label_id = f"lbl_{uuid.uuid4().hex[:16]}"
    db.execute(
        "INSERT INTO labels (id, user_id, name, color, created_at, updated_at)"
        " VALUES (?, ?, ?, ?, ?, ?)",
        (label_id, user["id"], name, payload.color, now, now),
    )
    db.commit()
    return {
        "id": label_id,
        "name": name,
        "color": payload.color,
        "createdAt": now,
        "updatedAt": now,
        "count": 0,
    }


@router.patch("/{label_id}")
def update_label(
    label_id: str,
    payload: LabelUpdate,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
) -> dict[str, Any]:
    row = db.execute(
        "SELECT * FROM labels WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
        (label_id, user["id"]),
    ).fetchone()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Label not found.")

    fields = payload.model_fields_set
    updates: list[str] = []
    values: list[Any] = []
    if "name" in fields and payload.name:
        if _duplicate(db, user["id"], payload.name, exclude=label_id):
            raise HTTPException(status.HTTP_409_CONFLICT, "A label with that name already exists.")
        updates.append("name = ?")
        values.append(payload.name.strip())
    if "color" in fields and payload.color:
        updates.append("color = ?")
        values.append(payload.color)
    if updates:
        updates.append("updated_at = ?")
        values.append(now_iso())
        values.append(label_id)
        db.execute(f"UPDATE labels SET {', '.join(updates)} WHERE id = ?", values)
        db.commit()

    fresh = next(label for label in label_rows(db, user["id"]) if label["id"] == label_id)
    fresh["count"] = _counts(db, user["id"]).get(label_id, 0)
    return fresh


@router.delete("/{label_id}")
def remove_label(
    label_id: str,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
) -> dict[str, Any]:
    row = db.execute(
        "SELECT id FROM labels WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
        (label_id, user["id"]),
    ).fetchone()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Label not found.")
    now = now_iso()
    db.execute(
        "UPDATE labels SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?",
        (now, now, label_id, user["id"]),
    )
    db.execute("DELETE FROM statement_labels WHERE label_id = ?", (label_id,))
    db.commit()
    return {"deleted": True, "statementsKept": True}
