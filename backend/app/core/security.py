from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

import bcrypt
import jwt

from app.core.config import get_settings


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def hash_password(password: str) -> str:
    raw = password.encode("utf-8")
    if len(raw) > 72:
        raise ValueError("Password must be 72 bytes or fewer.")
    hashed = bcrypt.hashpw(raw, bcrypt.gensalt(rounds=12))
    return hashed.decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))
    except (ValueError, TypeError):
        return False


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def generate_opaque_token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def create_access_token(
    *,
    subject: str,
    role: str,
    token_version: int = 0,
    extra: dict[str, Any] | None = None,
) -> tuple[str, int]:
    settings = get_settings()
    expires_delta = timedelta(minutes=settings.access_token_expire_minutes)
    now = utc_now()
    expire = now + expires_delta
    payload: dict[str, Any] = {
        "sub": subject,
        "role": role,
        "tv": token_version,
        "typ": "access",
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
        "jti": secrets.token_hex(12),
    }
    if extra:
        payload.update(extra)
    encoded = jwt.encode(payload, settings.resolve_jwt_secret(), algorithm=settings.jwt_algorithm)
    return encoded, int(expires_delta.total_seconds())


def create_refresh_token(*, subject: str, token_version: int = 0) -> tuple[str, str, datetime]:
    settings = get_settings()
    expires_at = utc_now() + timedelta(days=settings.refresh_token_expire_days)
    jti = secrets.token_hex(16)
    payload: dict[str, Any] = {
        "sub": subject,
        "tv": token_version,
        "typ": "refresh",
        "jti": jti,
        "iat": int(utc_now().timestamp()),
        "exp": int(expires_at.timestamp()),
    }
    encoded = jwt.encode(payload, settings.resolve_jwt_secret(), algorithm=settings.jwt_algorithm)
    return encoded, jti, expires_at


def decode_token(token: str, expected_type: str = "access") -> dict[str, Any]:
    settings = get_settings()
    payload = jwt.decode(
        token,
        settings.resolve_jwt_secret(),
        algorithms=[settings.jwt_algorithm],
    )
    if payload.get("typ") != expected_type:
        raise jwt.InvalidTokenError(f"Expected {expected_type} token.")
    if not payload.get("sub"):
        raise jwt.InvalidTokenError("Missing subject claim.")
    return payload
