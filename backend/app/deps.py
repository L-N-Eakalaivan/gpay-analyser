"""FastAPI dependencies: settings, cipher, ruleset, current user."""
from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Any

from fastapi import Depends, Header, HTTPException, Request, status

from .config import Settings
from .db import connect
from .engine import load_ruleset
from .security import FieldCipher, decode_token


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_cipher(request: Request) -> FieldCipher:
    return request.app.state.cipher


def ruleset_stamp(path: Path) -> int | None:
    """Modification time of the ruleset file, or None when it is unreadable."""
    try:
        return path.stat().st_mtime_ns
    except OSError:
        return None


def get_ruleset(request: Request):
    """The category ruleset, reloaded whenever ``shared/categories.json`` changes.

    The taxonomy is data, not code: an edited ruleset must take effect on the
    next request instead of waiting for a restart. Otherwise "re-run
    categorisation" silently applies the old rules and reports nothing changed.
    """
    settings: Settings = request.app.state.settings
    path = Path(settings.ruleset_path)
    stamp = ruleset_stamp(path)
    if stamp is not None and stamp != getattr(request.app.state, "ruleset_stamp", None):
        request.app.state.ruleset = load_ruleset(path)
        request.app.state.ruleset_stamp = stamp
    return request.app.state.ruleset


def get_db(settings: Settings = Depends(get_settings)):
    conn = connect(settings)
    try:
        yield conn
    finally:
        conn.close()


def _bearer(authorization: str | None) -> str | None:
    if not authorization:
        return None
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token:
        return None
    return token.strip()


def get_current_user(
    request: Request,
    authorization: str | None = Header(default=None),
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
) -> dict[str, Any]:
    token = _bearer(authorization)
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing bearer token.")
    payload = decode_token(token, cipher.secret_bytes)
    if not payload:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token.")
    row = db.execute("SELECT * FROM users WHERE id = ?", (payload["sub"],)).fetchone()
    if row is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Account no longer exists.")
    return {"id": row["id"], "email": row["email"], "displayName": row["display_name"]}


def require_local_sync_allowed(settings: Settings = Depends(get_settings)) -> None:
    if not settings.allow_cloud_sync:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Sync is disabled on this server. Local-only mode keeps all data on this device.",
        )
