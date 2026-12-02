"""Account creation and login. No third-party identity provider is involved."""
from __future__ import annotations

import sqlite3
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status

from ..config import Settings
from ..deps import get_cipher, get_current_user, get_db, get_settings
from ..schemas import AuthResponse, LoginRequest, RegisterRequest
from ..security import FieldCipher, create_token, hash_password, verify_password
from ..services.store import ensure_settings

router = APIRouter(prefix="/api/auth", tags=["auth"])

LOCAL_EMAIL = "local@device"
LOOPBACK_HOSTS = {"127.0.0.1", "::1", "localhost", "testclient"}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _token_for(user_id: str, cipher: FieldCipher, settings: Settings) -> str:
    return create_token(user_id, cipher.secret_bytes, ttl_hours=settings.token_ttl_hours)


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(
    payload: RegisterRequest,
    request: Request,
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
    settings: Settings = Depends(get_settings),
) -> AuthResponse:
    limiter = request.app.state.limiter
    if not limiter.allow(f"register:{request.client.host if request.client else 'local'}"):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many attempts. Try again shortly.")

    email = payload.email.lower().strip()
    existing = db.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
    if existing:
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists.")

    user_id = str(uuid.uuid4())
    db.execute(
        "INSERT INTO users (id, email, password_hash, display_name, created_at)"
        " VALUES (?, ?, ?, ?, ?)",
        (user_id, email, hash_password(payload.password), payload.display_name, _now()),
    )
    ensure_settings(db, user_id)
    db.commit()

    return AuthResponse(
        token=_token_for(user_id, cipher, settings),
        user={"id": user_id, "email": email, "displayName": payload.display_name},
    )


@router.post("/login", response_model=AuthResponse)
def login(
    payload: LoginRequest,
    request: Request,
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
    settings: Settings = Depends(get_settings),
) -> AuthResponse:
    limiter = request.app.state.limiter
    key = f"login:{request.client.host if request.client else 'local'}:{payload.email.lower()}"
    if not limiter.allow(key):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many attempts. Try again shortly.")

    email = payload.email.lower().strip()
    row = db.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
    if row is None or not verify_password(payload.password, row["password_hash"]):
        # Same message for unknown email and bad password: no account enumeration.
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password.")

    db.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (_now(), row["id"]))
    ensure_settings(db, row["id"])
    db.commit()

    return AuthResponse(
        token=_token_for(row["id"], cipher, settings),
        user={"id": row["id"], "email": row["email"], "displayName": row["display_name"]},
    )


@router.get("/me")
def me(user: dict = Depends(get_current_user)) -> dict:
    return user


@router.post("/local", response_model=AuthResponse)
def local_session(
    request: Request,
    db: sqlite3.Connection = Depends(get_db),
    cipher: FieldCipher = Depends(get_cipher),
    settings: Settings = Depends(get_settings),
) -> AuthResponse:
    """Device-local session for the desktop app (no password, no account setup).

    Only reachable over loopback, so enabling sync does not expose a
    password-less login to the network. The local account is created on first
    use with a random throwaway password that is never shown.
    """
    host = request.client.host if request.client else ""
    if host not in LOOPBACK_HOSTS:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Local sessions are only available on this device.",
        )

    row = db.execute("SELECT * FROM users WHERE email = ?", (LOCAL_EMAIL,)).fetchone()
    if row is None:
        user_id = str(uuid.uuid4())
        db.execute(
            "INSERT INTO users (id, email, password_hash, display_name, created_at)"
            " VALUES (?, ?, ?, ?, ?)",
            (user_id, LOCAL_EMAIL, hash_password(uuid.uuid4().hex + uuid.uuid4().hex), "Local profile", _now()),
        )
        ensure_settings(db, user_id)
        db.commit()
        row = db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()

    return AuthResponse(
        token=_token_for(row["id"], cipher, settings),
        user={"id": row["id"], "email": row["email"], "displayName": row["display_name"]},
    )
