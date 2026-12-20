from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.permissions import ADMIN_ROLES, role_has_permission
from app.core.security import decode_token
from app.db.mongo import get_db
from app.db.utils import parse_object_id

bearer_scheme = HTTPBearer(auto_error=False)


@dataclass
class AuthenticatedUser:
    id: str
    email: str
    full_name: str
    role: str
    is_staff: bool
    is_active: bool
    permissions: list[str]
    token_version: int
    raw: dict[str, Any]

    def has_permission(self, perm: str) -> bool:
        return role_has_permission(self.permissions, perm)


async def _load_role_info(db: Any, role_slug: str) -> tuple[bool, list[str]]:
    role_doc = await db.roles.find_one({"slug": role_slug})
    if not role_doc:
        return role_slug in ADMIN_ROLES, []
    return bool(role_doc.get("is_staff", role_slug in ADMIN_ROLES)), list(role_doc.get("permissions", []))


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> AuthenticatedUser:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    token = credentials.credentials
    try:
        payload = decode_token(token, expected_type="access")
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Access token has expired.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    db = get_db()
    user_oid = parse_object_id(str(payload["sub"]), "user")
    user_doc = await db.users.find_one({"_id": user_oid})
    if not user_doc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account not found.",
        )
    if not user_doc.get("is_active", True):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account has been deactivated.",
        )
    if int(user_doc.get("token_version", 0)) != int(payload.get("tv", 0)):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session is no longer valid. Please sign in again.",
        )

    role_slug = str(user_doc.get("role", "customer"))
    is_staff, permissions = await _load_role_info(db, role_slug)
    return AuthenticatedUser(
        id=str(user_doc["_id"]),
        email=str(user_doc["email"]),
        full_name=str(user_doc.get("full_name", "")),
        role=role_slug,
        is_staff=is_staff,
        is_active=True,
        permissions=permissions,
        token_version=int(user_doc.get("token_version", 0)),
        raw=user_doc,
    )


async def get_optional_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> AuthenticatedUser | None:
    if credentials is None or credentials.scheme.lower() != "bearer":
        return None
    try:
        return await get_current_user(credentials)
    except HTTPException:
        return None


def require_staff(user: AuthenticatedUser = Depends(get_current_user)) -> AuthenticatedUser:
    if not user.is_staff:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrative staff access required.",
        )
    return user


def require_permission(permission: str) -> Callable[..., AuthenticatedUser]:
    async def _dependency(user: AuthenticatedUser = Depends(get_current_user)) -> AuthenticatedUser:
        if not user.is_staff or not user.has_permission(permission):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Permission denied: requires '{permission}'.",
            )
        return user

    return _dependency


def require_any_permission(*permissions: str) -> Callable[..., AuthenticatedUser]:
    async def _dependency(user: AuthenticatedUser = Depends(get_current_user)) -> AuthenticatedUser:
        if not user.is_staff or not any(user.has_permission(p) for p in permissions):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient permissions for this action.",
            )
        return user

    return _dependency


def assert_customer_access_or_perm(
    user: AuthenticatedUser,
    resource_customer_id: str | None,
    staff_permission: str,
) -> None:
    if user.is_staff and user.has_permission(staff_permission):
        return
    if resource_customer_id and resource_customer_id == user.id:
        return
    # Return 404/403 so customers cannot enumerate other customers' resources
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="You do not have access to this resource.",
    )


def get_request_meta(request: Request) -> dict[str, str]:
    forwarded = request.headers.get("x-forwarded-for")
    ip = forwarded.split(",")[0].strip() if forwarded else (request.client.host if request.client else "unknown")
    return {
        "ip_address": ip,
        "user_agent": request.headers.get("user-agent", "")[:300],
    }
