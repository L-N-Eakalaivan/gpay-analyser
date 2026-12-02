"""Cryptography, authentication and log redaction.

Design notes
------------
* Passwords: PBKDF2-HMAC-SHA256 with 240k iterations and a per-user salt. No
  reversible storage, no third-party auth service.
* Tokens: HS256 JWTs signed with an installation key that never leaves the
  device, so the API can run fully offline.
* Data at rest: sensitive free-text (merchant narration, notes) is encrypted
  with Fernet (AES-128-CBC + HMAC-SHA256).
* Logging: a regex based redactor is applied to every record so narrations,
  UPI handles and long account numbers can never reach a log file.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import time
from pathlib import Path
from typing import Any

from cryptography.fernet import Fernet, InvalidToken

PBKDF2_ITERATIONS = 240_000
_ENC_PREFIX = "enc:"


# --------------------------------------------------------------------------- #
# Password hashing
# --------------------------------------------------------------------------- #
def hash_password(password: str) -> str:
    if len(password) < 8:
        raise ValueError("Password must be at least 8 characters.")
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS)
    return "pbkdf2${}${}${}".format(
        PBKDF2_ITERATIONS,
        base64.b64encode(salt).decode(),
        base64.b64encode(digest).decode(),
    )


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, iterations, salt_b64, hash_b64 = stored.split("$")
        if scheme != "pbkdf2":
            return False
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(hash_b64)
        digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, int(iterations))
        return hmac.compare_digest(digest, expected)
    except (ValueError, TypeError):
        return False


# --------------------------------------------------------------------------- #
# Token signing
# --------------------------------------------------------------------------- #
def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def _unb64url(data: str) -> bytes:
    return base64.urlsafe_b64decode(data + "=" * (-len(data) % 4))


def create_token(subject: str, secret: bytes, ttl_hours: int = 168, extra: dict[str, Any] | None = None) -> str:
    header = {"alg": "HS256", "typ": "JWT"}
    payload: dict[str, Any] = {
        "sub": subject,
        "iat": int(time.time()),
        "exp": int(time.time()) + ttl_hours * 3600,
        "jti": secrets.token_hex(8),
    }
    if extra:
        payload.update(extra)
    segments = [
        _b64url(json.dumps(header, separators=(",", ":")).encode()),
        _b64url(json.dumps(payload, separators=(",", ":")).encode()),
    ]
    signing_input = ".".join(segments).encode()
    signature = hmac.new(secret, signing_input, hashlib.sha256).digest()
    segments.append(_b64url(signature))
    return ".".join(segments)


def decode_token(token: str, secret: bytes) -> dict[str, Any] | None:
    try:
        header_b64, payload_b64, signature_b64 = token.split(".")
        signing_input = f"{header_b64}.{payload_b64}".encode()
        expected = hmac.new(secret, signing_input, hashlib.sha256).digest()
        if not hmac.compare_digest(expected, _unb64url(signature_b64)):
            return None
        header = json.loads(_unb64url(header_b64))
        if header.get("alg") != "HS256":
            return None
        payload = json.loads(_unb64url(payload_b64))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        if not payload.get("sub"):
            return None
        return payload
    except (ValueError, TypeError, KeyError, json.JSONDecodeError):
        return None


# --------------------------------------------------------------------------- #
# Field encryption
# --------------------------------------------------------------------------- #
class FieldCipher:
    """Fernet wrapper that keeps a stable key on disk with 0600 permissions."""

    def __init__(self, key_path: Path):
        self.key_path = Path(key_path)
        self._fernet = Fernet(self._load_or_create_key())

    def _load_or_create_key(self) -> bytes:
        if self.key_path.exists():
            return self.key_path.read_bytes().strip()
        self.key_path.parent.mkdir(parents=True, exist_ok=True)
        key = Fernet.generate_key()
        self.key_path.write_bytes(key)
        try:
            os.chmod(self.key_path, 0o600)
        except OSError:  # pragma: no cover - Windows best effort
            pass
        return key

    @property
    def secret_bytes(self) -> bytes:
        """Signing secret derived from the installation key."""
        return hashlib.sha256(self._fernet._signing_key).digest()

    def encrypt(self, value: str | None) -> str | None:
        if value is None:
            return None
        if value.startswith(_ENC_PREFIX):
            return value
        return _ENC_PREFIX + self._fernet.encrypt(value.encode("utf-8")).decode()

    def decrypt(self, value: str | None) -> str | None:
        if value is None:
            return None
        if not value.startswith(_ENC_PREFIX):
            return value  # legacy / plaintext rows
        try:
            return self._fernet.decrypt(value[len(_ENC_PREFIX):].encode()).decode()
        except InvalidToken:
            return "[unreadable — encryption key mismatch]"


# --------------------------------------------------------------------------- #
# Log redaction
# --------------------------------------------------------------------------- #
_REDACTIONS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\b[\w.\-]{2,}@[a-z]{2,}\b", re.I), "<upi-id>"),
    (re.compile(r"\b\d{2,4}[-/.]\d{1,2}[-/.]\d{2,4}\b"), "<date>"),
    (re.compile(r"(?i)\b(?:amount|rs\.?|inr|₹)\s*[\d,]+(?:\.\d{1,2})?"), "<amount>"),
    (re.compile(r"\b\d{6,}\b"), "<number>"),
    (re.compile(r"(?i)\b(?:paid to|received from|sent to)\s+[^,;\n]+"), "<narration>"),
)


def redact(text: str) -> str:
    """Remove financial detail from a log line (defence in depth)."""
    cleaned = text
    for pattern, replacement in _REDACTIONS:
        cleaned = pattern.sub(replacement, cleaned)
    return cleaned


class RedactingFilter(logging.Filter):
    """Applies :func:`redact` to every record passing through."""

    def filter(self, record: logging.LogRecord) -> bool:  # noqa: D401 - stdlib API
        try:
            message = record.getMessage()
        except Exception:  # pragma: no cover - defensive
            return True
        record.msg = redact(message)
        record.args = ()
        return True


def configure_logging(level: int = logging.INFO) -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s"))
    handler.addFilter(RedactingFilter())
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(level)
    # uvicorn's access logger keeps its own formatter (it needs the raw args
    # tuple), so it is intentionally left alone. It only records method, path
    # and status — never narrations, amounts or account numbers.
