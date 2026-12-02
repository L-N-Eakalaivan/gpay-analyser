"""Crypto primitives, token handling and log redaction."""
from __future__ import annotations

import logging

import pytest

from app.security import (
    FieldCipher,
    RedactingFilter,
    create_token,
    decode_token,
    hash_password,
    redact,
    verify_password,
)


def test_password_hashing_roundtrip() -> None:
    stored = hash_password("correct-horse-battery")
    assert stored.startswith("pbkdf2$")
    assert "correct-horse-battery" not in stored
    assert verify_password("correct-horse-battery", stored)
    assert not verify_password("wrong", stored)


def test_short_passwords_are_rejected() -> None:
    with pytest.raises(ValueError):
        hash_password("short")


def test_tokens_are_signed_and_expire() -> None:
    secret = b"x" * 32
    token = create_token("user-1", secret, ttl_hours=1)
    payload = decode_token(token, secret)
    assert payload and payload["sub"] == "user-1"

    assert decode_token(token, b"y" * 32) is None

    header, body, signature = token.split(".")
    forged = f"{header}.{body}.{'a' * len(signature)}"
    assert decode_token(forged, secret) is None

    expired = create_token("user-1", secret, ttl_hours=-1)
    assert decode_token(expired, secret) is None


def test_field_encryption_roundtrip(tmp_path) -> None:
    cipher = FieldCipher(tmp_path / "key")
    ciphertext = cipher.encrypt("Paid to Swiggy ₹349")
    assert ciphertext and ciphertext.startswith("enc:")
    assert "Swiggy" not in ciphertext
    assert cipher.decrypt(ciphertext) == "Paid to Swiggy ₹349"
    assert cipher.decrypt(None) is None
    assert cipher.encrypt(None) is None


def test_encryption_is_stable_across_instances(tmp_path) -> None:
    path = tmp_path / "key"
    first = FieldCipher(path)
    second = FieldCipher(path)
    assert second.decrypt(first.encrypt("hello")) == "hello"


def test_redaction_removes_financial_detail() -> None:
    line = "import ok paid to Swiggy amount ₹349.00 upi swiggy@ybl acct 123456789012"
    cleaned = redact(line)
    assert "Swiggy" not in cleaned
    assert "349" not in cleaned
    assert "swiggy@ybl" not in cleaned
    assert "123456789012" not in cleaned


def test_logging_filter_redacts_messages() -> None:
    record = logging.LogRecord(
        "test", logging.INFO, __file__, 1,
        "paid to Zomato amount ₹500.00", (), None,
    )
    RedactingFilter().filter(record)
    assert "Zomato" not in record.getMessage()
