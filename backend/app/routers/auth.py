from __future__ import annotations

from datetime import timedelta

import jwt
from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.core.config import get_settings
from app.core.deps import AuthenticatedUser, get_current_user, get_request_meta
from app.core.permissions import ADMIN_ROLES
from app.core.rate_limit import rate_limit_dependency
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    generate_opaque_token,
    hash_password,
    hash_token,
    utc_now,
    verify_password,
)
from app.db.mongo import get_db
from app.db.utils import parse_object_id, serialize_doc
from app.schemas.common import (
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    LogoutRequest,
    ProfileUpdateRequest,
    RefreshRequest,
    RegisterRequest,
    ResetPasswordRequest,
)
from app.services.audit import write_audit_log
from app.services.notifications import create_notification, send_email

router = APIRouter(prefix="/api/v1/auth", tags=["Authentication"])

auth_limiter = rate_limit_dependency(
    "auth",
    lambda: get_settings().auth_rate_limit_requests,
    lambda: get_settings().auth_rate_limit_window_seconds,
)


async def _issue_token_pair(db, user_doc: dict) -> dict[str, object]:
    user_id = str(user_doc["_id"])
    role_slug = str(user_doc.get("role", "customer"))
    token_version = int(user_doc.get("token_version", 0))
    role_doc = await db.roles.find_one({"slug": role_slug})
    is_staff = bool(role_doc.get("is_staff", role_slug in ADMIN_ROLES)) if role_doc else role_slug in ADMIN_ROLES
    permissions = list(role_doc.get("permissions", [])) if role_doc else []

    access_token, expires_in = create_access_token(
        subject=user_id,
        role=role_slug,
        token_version=token_version,
        extra={"is_staff": is_staff},
    )
    refresh_token, jti, refresh_exp = create_refresh_token(subject=user_id, token_version=token_version)
    await db.refresh_tokens.insert_one(
        {
            "user_id": user_id,
            "jti": jti,
            "token_hash": hash_token(refresh_token),
            "expires_at": refresh_exp,
            "revoked": False,
            "created_at": utc_now(),
        }
    )

    user_out = serialize_doc(user_doc) or {}
    user_out["is_staff"] = is_staff
    user_out["permissions"] = permissions
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "expires_in": expires_in,
        "user": user_out,
    }


@router.post("/register", status_code=status.HTTP_201_CREATED, dependencies=[Depends(auth_limiter)])
async def register_customer(payload: RegisterRequest, request: Request) -> dict[str, object]:
    db = get_db()
    email = payload.email.lower().strip()
    existing = await db.users.find_one({"email": email})
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        )

    now = utc_now()
    user_doc = {
        "full_name": payload.full_name.strip(),
        "email": email,
        "password_hash": hash_password(payload.password),
        "role": "customer",
        "phone": payload.phone.strip(),
        "company_name": payload.company_name.strip(),
        "address": "",
        "gstin": "",
        "is_active": True,
        "email_verified": False,
        "token_version": 0,
        "created_at": now,
        "updated_at": now,
        "last_login_at": now,
    }
    res = await db.users.insert_one(user_doc)
    user_doc["_id"] = res.inserted_id

    meta = get_request_meta(request)
    await write_audit_log(
        db,
        action="auth.register",
        resource_type="user",
        resource_id=str(res.inserted_id),
        actor_id=str(res.inserted_id),
        actor_email=email,
        actor_role="customer",
        summary=f"Customer account registered: {email}",
        **meta,
    )
    await create_notification(
        db,
        user_id=str(res.inserted_id),
        title="Welcome to HY Solution 2.0",
        message="Your customer portal account is ready. Submit project requirements, review quotations, and track progress anytime.",
        category="welcome",
        link="/portal",
        email_to=email,
        send_email_alert=True,
    )
    return await _issue_token_pair(db, user_doc)


@router.post("/login", dependencies=[Depends(auth_limiter)])
async def login(payload: LoginRequest, request: Request) -> dict[str, object]:
    db = get_db()
    email = payload.email.lower().strip()
    user_doc = await db.users.find_one({"email": email})
    if not user_doc or not verify_password(payload.password, str(user_doc.get("password_hash", ""))):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not user_doc.get("is_active", True):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account has been deactivated. Please contact support.",
        )

    now = utc_now()
    await db.users.update_one({"_id": user_doc["_id"]}, {"$set": {"last_login_at": now}})
    user_doc["last_login_at"] = now

    meta = get_request_meta(request)
    await write_audit_log(
        db,
        action="auth.login",
        resource_type="user",
        resource_id=str(user_doc["_id"]),
        actor_id=str(user_doc["_id"]),
        actor_email=email,
        actor_role=str(user_doc.get("role", "customer")),
        summary=f"User signed in: {email}",
        **meta,
    )
    return await _issue_token_pair(db, user_doc)


@router.post("/refresh", dependencies=[Depends(auth_limiter)])
async def refresh_tokens(payload: RefreshRequest) -> dict[str, object]:
    db = get_db()
    try:
        claims = decode_token(payload.refresh_token, expected_type="refresh")
    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired refresh token.",
        )

    token_hash = hash_token(payload.refresh_token)
    stored = await db.refresh_tokens.find_one({"token_hash": token_hash, "revoked": False})
    if not stored:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token has been revoked or rotated.",
        )

    user_doc = await db.users.find_one({"_id": parse_object_id(str(claims["sub"]), "user")})
    if not user_doc or not user_doc.get("is_active", True):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account unavailable.")
    if int(user_doc.get("token_version", 0)) != int(claims.get("tv", 0)):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired.")

    # Rotate refresh token
    await db.refresh_tokens.update_one({"_id": stored["_id"]}, {"$set": {"revoked": True}})
    return await _issue_token_pair(db, user_doc)


@router.post("/logout")
async def logout(payload: LogoutRequest, user: AuthenticatedUser = Depends(get_current_user)) -> dict[str, str]:
    db = get_db()
    if payload.refresh_token:
        await db.refresh_tokens.update_one(
            {"token_hash": hash_token(payload.refresh_token), "user_id": user.id},
            {"$set": {"revoked": True}},
        )
    else:
        await db.refresh_tokens.update_many(
            {"user_id": user.id, "revoked": False},
            {"$set": {"revoked": True}},
        )
    return {"message": "Signed out successfully."}


@router.get("/me")
async def get_me(user: AuthenticatedUser = Depends(get_current_user)) -> dict[str, object]:
    data = serialize_doc(user.raw) or {}
    data["is_staff"] = user.is_staff
    data["permissions"] = user.permissions
    return data


@router.patch("/me")
async def update_me(
    payload: ProfileUpdateRequest,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    updates = {k: v.strip() if isinstance(v, str) else v for k, v in payload.model_dump(exclude_none=True).items()}
    if not updates:
        data = serialize_doc(user.raw) or {}
        data["is_staff"] = user.is_staff
        data["permissions"] = user.permissions
        return data

    updates["updated_at"] = utc_now()
    await db.users.update_one({"_id": parse_object_id(user.id, "user")}, {"$set": updates})
    updated = await db.users.find_one({"_id": parse_object_id(user.id, "user")})
    out = serialize_doc(updated) or {}
    out["is_staff"] = user.is_staff
    out["permissions"] = user.permissions
    return out


@router.post("/change-password")
async def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, str]:
    db = get_db()
    if not verify_password(payload.current_password, str(user.raw.get("password_hash", ""))):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect.")

    new_tv = user.token_version + 1
    await db.users.update_one(
        {"_id": parse_object_id(user.id, "user")},
        {
            "$set": {
                "password_hash": hash_password(payload.new_password),
                "token_version": new_tv,
                "updated_at": utc_now(),
            }
        },
    )
    await db.refresh_tokens.update_many({"user_id": user.id}, {"$set": {"revoked": True}})
    meta = get_request_meta(request)
    await write_audit_log(
        db,
        action="auth.password_changed",
        resource_type="user",
        resource_id=user.id,
        actor_id=user.id,
        actor_email=user.email,
        actor_role=user.role,
        summary="User changed their password.",
        **meta,
    )
    return {"message": "Password updated successfully. Please sign in again on other devices."}


@router.post("/forgot-password", dependencies=[Depends(auth_limiter)])
async def forgot_password(payload: ForgotPasswordRequest, request: Request) -> dict[str, str]:
    db = get_db()
    settings = get_settings()
    email = payload.email.lower().strip()
    user_doc = await db.users.find_one({"email": email})
    # Always return generic message to avoid account enumeration
    if user_doc and user_doc.get("is_active", user_doc.get("isActive", True)):
        user_id = str(user_doc["_id"])
        # Invalidate any prior unused reset links for this user
        await db.password_reset_tokens.update_many(
            {"user_id": user_id, "used": False},
            {"$set": {"used": True}},
        )
        raw_token = generate_opaque_token(32)
        await db.password_reset_tokens.insert_one(
            {
                "user_id": user_id,
                "token_hash": hash_token(raw_token),
                "used": False,
                "expires_at": utc_now() + timedelta(minutes=settings.password_reset_expire_minutes),
                "created_at": utc_now(),
            }
        )
        origin = (request.headers.get("origin") or "").rstrip("/")
        site_base = origin if origin in settings.cors_origin_list else settings.public_site_url
        reset_url = f"{site_base}/reset-password?token={raw_token}"
        await send_email(
            to_email=email,
            subject="Reset your HY Solution password",
            body_text=f"We received a request to reset your password. Use the button below to choose a new password. This link expires in {settings.password_reset_expire_minutes} minutes.",
            action_url=reset_url,
            action_label="Reset Password",
        )
        await write_audit_log(
            db,
            action="auth.password_reset_requested",
            resource_type="user",
            resource_id=user_id,
            actor_id=user_id,
            actor_email=email,
            actor_role=str(user_doc.get("role", "customer")),
            summary=f"Password reset link issued for {email}",
            **get_request_meta(request),
        )
    return {"message": "If an account exists for that email, a password reset link has been sent."}


@router.post("/reset-password", dependencies=[Depends(auth_limiter)])
async def reset_password(payload: ResetPasswordRequest, request: Request) -> dict[str, str]:
    db = get_db()
    token_hash = hash_token(payload.token)
    record = await db.password_reset_tokens.find_one({"token_hash": token_hash, "used": False})
    if not record:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired reset token.")
    expires_at = record.get("expires_at")
    if expires_at and expires_at.replace(tzinfo=expires_at.tzinfo or utc_now().tzinfo) < utc_now():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Reset token has expired.")

    user_oid = parse_object_id(str(record["user_id"]), "user")
    user_doc = await db.users.find_one({"_id": user_oid})
    if not user_doc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Account not found.")

    await db.users.update_one(
        {"_id": user_oid},
        {
            "$set": {
                "password_hash": hash_password(payload.new_password),
                "token_version": int(user_doc.get("token_version", 0)) + 1,
                "updated_at": utc_now(),
            }
        },
    )
    await db.password_reset_tokens.update_one({"_id": record["_id"]}, {"$set": {"used": True}})
    await db.refresh_tokens.update_many({"user_id": str(user_oid)}, {"$set": {"revoked": True}})
    await write_audit_log(
        db,
        action="auth.password_reset_completed",
        resource_type="user",
        resource_id=str(user_oid),
        actor_id=str(user_oid),
        actor_email=str(user_doc.get("email", "")),
        actor_role=str(user_doc.get("role", "customer")),
        summary="Password reset completed using verified token.",
        **get_request_meta(request),
    )
    await send_email(
        to_email=str(user_doc.get("email", "")),
        subject="Your HY Solution password was changed",
        body_text="Your account password was recently reset. If this was not you, contact support@hysolutions.co.in immediately.",
        action_url="/login",
        action_label="Sign In",
    )
    return {"message": "Password has been reset successfully. You may now sign in."}
