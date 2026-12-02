"""Custom groups: unlimited nesting, icons, colours and safe deletion."""
from __future__ import annotations

import sqlite3
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status

from ..deps import get_current_user, get_db
from ..schemas import GroupIn, GroupUpdate
from ..services.library import (
    create_group,
    delete_group,
    group_descendants,
    group_rows,
    now_iso,
    statement_group_map,
)

router = APIRouter(prefix="/api/groups", tags=["groups"])


def _payload(db: sqlite3.Connection, user_id: str) -> dict[str, Any]:
    groups = group_rows(db, user_id)
    mapping = statement_group_map(db, user_id)
    direct: dict[str, int] = {}
    for group_id in mapping.values():
        if group_id:
            direct[group_id] = direct.get(group_id, 0) + 1

    counts = {}
    for group in groups:
        subtree = group_descendants(groups, group["id"])
        counts[group["id"]] = sum(1 for gid in mapping.values() if gid in subtree)

    for group in groups:
        group["count"] = counts.get(group["id"], 0)
        group["directCount"] = direct.get(group["id"], 0)

    return {"groups": groups, "ungrouped": sum(1 for gid in mapping.values() if not gid)}


@router.get("")
def list_groups(user: dict = Depends(get_current_user), db: sqlite3.Connection = Depends(get_db)) -> dict[str, Any]:
    return _payload(db, user["id"])


@router.post("", status_code=status.HTTP_201_CREATED)
def add_group(
    payload: GroupIn,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
) -> dict[str, Any]:
    try:
        group = create_group(
            db,
            user["id"],
            name=payload.name.strip(),
            parent_id=payload.parentId,
            color=payload.color,
            icon=payload.icon,
            description=(payload.description or "").strip() or None,
        )
    except ValueError as error:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(error)) from error
    db.commit()
    group["count"] = 0
    group["directCount"] = 0
    return group


def _owned(db: sqlite3.Connection, user_id: str, group_id: str) -> sqlite3.Row:
    row = db.execute(
        "SELECT * FROM groups WHERE id = ? AND user_id = ? AND deleted_at IS NULL",
        (group_id, user_id),
    ).fetchone()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Group not found.")
    return row


@router.patch("/{group_id}")
def update_group(
    group_id: str,
    payload: GroupUpdate,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
) -> dict[str, Any]:
    row = _owned(db, user["id"], group_id)
    fields = payload.model_fields_set
    updates: list[str] = []
    values: list[Any] = []

    if "name" in fields and payload.name is not None:
        updates.append("name = ?")
        values.append(payload.name.strip())
    if "color" in fields and payload.color:
        updates.append("color = ?")
        values.append(payload.color)
    if "icon" in fields and payload.icon:
        updates.append("icon = ?")
        values.append(payload.icon)
    if "description" in fields:
        updates.append("description = ?")
        values.append((payload.description or "").strip() or None)
    if "parentId" in fields:
        parent = payload.parentId
        if parent == group_id:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "A group cannot contain itself.")
        if parent:
            groups = group_rows(db, user["id"])
            if parent not in {g["id"] for g in groups}:
                raise HTTPException(status.HTTP_404_NOT_FOUND, "Parent group not found.")
            if parent in group_descendants(groups, group_id):
                raise HTTPException(
                    status.HTTP_422_UNPROCESSABLE_ENTITY,
                    "A group cannot be moved inside its own subgroup.",
                )
        updates.append("parent_id = ?")
        values.append(parent)
    if updates:
        updates.append("updated_at = ?")
        values.append(now_iso())
        values.append(group_id)
        db.execute(f"UPDATE groups SET {', '.join(updates)} WHERE id = ?", values)
        db.commit()

    payload_body = _payload(db, user["id"])
    updated = next(
        (g for g in payload_body["groups"] if g["id"] == group_id),
        None,
    )
    if updated is None:  # pragma: no cover - just deleted
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Group not found.")
    return updated


@router.delete("/{group_id}")
def remove_group(
    group_id: str,
    user: dict = Depends(get_current_user),
    db: sqlite3.Connection = Depends(get_db),
) -> dict[str, Any]:
    subtree = group_descendants(group_rows(db, user["id"]), group_id)
    before = 0
    if subtree:
        placeholders = ",".join("?" * len(subtree))
        before = db.execute(
            f"SELECT COUNT(*) AS c FROM statement_groups WHERE group_id IN ({placeholders})",
            tuple(subtree),
        ).fetchone()["c"]
    if not delete_group(db, user["id"], group_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Group not found.")
    db.commit()
    return {
        "deleted": True,
        "statementsKept": int(before),
        "message": "Group removed. Its statements and subgroups were kept.",
    }
