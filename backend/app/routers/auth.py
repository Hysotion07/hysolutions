from __future__ import annotations

from datetime import timedelta
import asyncio
import hashlib
import secrets

import jwt
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from google.auth.transport.requests import Request as GoogleAuthRequest
from google.oauth2 import id_token as google_id_token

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
    AccountDeletionRequest,
    AvatarConfig,
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    LogoutRequest,
    NotificationPreferences,
    ProfileUpdateRequest,
    RefreshRequest,
    RegisterRequest,
    ResetPasswordRequest,
    VerifyEmailRequest,
    VerifyFirebaseEmailRequest,
)
from app.services.audit import write_audit_log
from app.services.email_automation import (
    cancel_pending_followups,
    send_verified_welcome_email,
)
from app.services.notifications import (
    create_notification,
    send_email_verification_email,
    send_password_changed_email,
    send_password_reset_email,
    send_security_alert_email,
    send_welcome_email,
)

router = APIRouter(prefix="/api/v1/auth", tags=["Authentication"])

auth_limiter = rate_limit_dependency(
    "auth",
    lambda: get_settings().auth_rate_limit_requests,
    lambda: get_settings().auth_rate_limit_window_seconds,
)


def _split_name(full_name: str) -> tuple[str, str]:
    cleaned = (full_name or "").strip()
    if not cleaned:
        return "", ""
    parts = cleaned.split(None, 1)
    return parts[0], (parts[1] if len(parts) > 1 else "")


def _enrich_user_out(user_doc: dict, *, is_staff: bool, permissions: list[str]) -> dict[str, object]:
    user_out = serialize_doc(user_doc) or {}
    full_name = str(user_out.get("full_name", "")).strip()
    derived_first, derived_last = _split_name(full_name)
    user_out["first_name"] = str(user_out.get("first_name") or derived_first)
    user_out["last_name"] = str(user_out.get("last_name") or derived_last)
    user_out["display_name"] = str(user_out.get("display_name") or full_name)
    user_out["email_verified"] = bool(user_out.get("email_verified", False))
    user_out["marketing_consent"] = bool(user_out.get("marketing_consent", False))
    user_out["marketing_unsubscribed"] = bool(user_out.get("marketing_unsubscribed", False))
    user_out["welcome_email_sent"] = bool(user_out.get("welcome_email_sent", False))
    user_out["theme_preference"] = user_out.get("theme_preference") or "system"
    default_prefs = NotificationPreferences().model_dump()
    existing_prefs = user_out.get("notification_preferences")
    if isinstance(existing_prefs, dict):
        user_out["notification_preferences"] = {**default_prefs, **existing_prefs}
    else:
        user_out["notification_preferences"] = default_prefs
    default_avatar = AvatarConfig().model_dump()
    existing_avatar = user_out.get("avatar_config")
    if isinstance(existing_avatar, dict):
        user_out["avatar_config"] = {**default_avatar, **existing_avatar}
    else:
        user_out["avatar_config"] = default_avatar
    user_out["is_staff"] = is_staff
    user_out["permissions"] = permissions
    return user_out


def _site_base_from_request(request: Request) -> str:
    settings = get_settings()
    origin = (request.headers.get("origin") or "").rstrip("/")
    return origin if origin in settings.cors_origin_list else settings.public_site_url


async def _issue_email_verification_token(db, user_id: str) -> str:
    settings = get_settings()
    await db.email_verification_tokens.update_many(
        {"user_id": user_id, "used": False},
        {"$set": {"used": True}},
    )
    raw_token = generate_opaque_token(32)
    await db.email_verification_tokens.insert_one(
        {
            "user_id": user_id,
            "token_hash": hash_token(raw_token),
            "used": False,
            "expires_at": utc_now() + timedelta(hours=settings.email_verification_expire_hours),
            "created_at": utc_now(),
        }
    )
    return raw_token


async def _issue_token_pair(
    db,
    user_doc: dict,
    *,
    request_meta: dict[str, str] | None = None,
) -> dict[str, object]:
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
    meta = request_meta or {}
    await db.refresh_tokens.insert_one(
        {
            "user_id": user_id,
            "jti": jti,
            "token_hash": hash_token(refresh_token),
            "expires_at": refresh_exp,
            "revoked": False,
            "ip_address": str(meta.get("ip_address", ""))[:64],
            "user_agent": str(meta.get("user_agent", ""))[:200],
            "created_at": utc_now(),
        }
    )

    user_out = _enrich_user_out(user_doc, is_staff=is_staff, permissions=permissions)
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "expires_in": expires_in,
        "user": user_out,
    }


@router.post("/register", status_code=status.HTTP_201_CREATED, dependencies=[Depends(auth_limiter)])
async def register_customer(
    payload: RegisterRequest,
    request: Request,
    background_tasks: BackgroundTasks,
) -> dict[str, object]:
    db = get_db()
    email = payload.email.lower().strip()
    existing = await db.users.find_one({"email": email})
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email address already exists.",
        )

    now = utc_now()
    full_name = payload.full_name.strip()
    first_name, last_name = _split_name(full_name)
    default_prefs = NotificationPreferences().model_dump()
    default_prefs["promotional_emails"] = bool(payload.marketing_consent)
    user_doc = {
        "full_name": full_name,
        "first_name": first_name,
        "last_name": last_name,
        "display_name": full_name,
        "email": email,
        "password_hash": hash_password(payload.password),
        "role": "customer",
        "phone": payload.phone.strip(),
        "company_name": payload.company_name.strip(),
        "address": "",
        "gstin": "",
        "avatar_config": AvatarConfig().model_dump(),
        "theme_preference": "system",
        "notification_preferences": default_prefs,
        "marketing_consent": bool(payload.marketing_consent),
        "marketing_consent_at": now if payload.marketing_consent else None,
        "marketing_unsubscribed": False,
        "welcome_email_sent": False,
        "followup_cancelled": False,
        "is_active": True,
        "email_verified": False,
        "token_version": 0,
        "created_at": now,
        "updated_at": now,
        "last_login_at": now,
    }
    res = await db.users.insert_one(user_doc)
    user_doc["_id"] = res.inserted_id
    user_id = str(res.inserted_id)

    meta = get_request_meta(request)
    await write_audit_log(
        db,
        action="auth.register",
        resource_type="user",
        resource_id=user_id,
        actor_id=user_id,
        actor_email=email,
        actor_role="customer",
        summary=f"Customer account registered: {email}",
        **meta,
    )
    await create_notification(
        db,
        user_id=user_id,
        title="Welcome to HY Solutions",
        message="Your customer portal account is ready. Submit project requirements, review quotations, and track progress anytime.",
        category="welcome",
        link="/portal",
    )
    settings = get_settings()
    verify_token = await _issue_email_verification_token(db, user_id)
    verify_url = f"{_site_base_from_request(request)}/verify-email?token={verify_token}"
    # Welcome email (hy-welcome-verified) is intentionally sent ONLY after email verification.
    background_tasks.add_task(
        send_email_verification_email,
        to_email=email,
        full_name=full_name,
        verify_url=verify_url,
        expire_hours=settings.email_verification_expire_hours,
    )
    return await _issue_token_pair(db, user_doc, request_meta=meta)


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
    return await _issue_token_pair(db, user_doc, request_meta=meta)


@router.post("/refresh", dependencies=[Depends(auth_limiter)])
async def refresh_tokens(payload: RefreshRequest, request: Request) -> dict[str, object]:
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
    return await _issue_token_pair(db, user_doc, request_meta=get_request_meta(request))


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
    return _enrich_user_out(user.raw, is_staff=user.is_staff, permissions=user.permissions)


@router.patch("/me")
async def update_me(
    payload: ProfileUpdateRequest,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    raw_updates = payload.model_dump(exclude_none=True)
    updates: dict[str, object] = {}
    for k, v in raw_updates.items():
        updates[k] = v.strip() if isinstance(v, str) else v

    if not updates:
        return _enrich_user_out(user.raw, is_staff=user.is_staff, permissions=user.permissions)

    # Keep first_name, last_name, full_name, and display_name consistent
    cur_first, cur_last = _split_name(str(user.raw.get("full_name", "")))
    if "first_name" in updates or "last_name" in updates:
        fn = str(updates.get("first_name", user.raw.get("first_name") or cur_first)).strip()
        ln = str(updates.get("last_name", user.raw.get("last_name") or cur_last)).strip()
        updates["first_name"] = fn
        updates["last_name"] = ln
        updates["full_name"] = f"{fn} {ln}".strip() or str(user.raw.get("full_name", ""))
        if "display_name" not in updates and not user.raw.get("display_name"):
            updates["display_name"] = updates["full_name"]
    elif "full_name" in updates:
        fn, ln = _split_name(str(updates["full_name"]))
        updates["first_name"] = fn
        updates["last_name"] = ln

    if "display_name" in updates and not str(updates["display_name"]).strip():
        updates["display_name"] = str(updates.get("full_name") or user.raw.get("full_name") or "")

    now = utc_now()
    cancel_followups_needed = False
    if "notification_preferences" in updates and isinstance(updates["notification_preferences"], dict):
        new_prefs = updates["notification_preferences"]
        opted_in = bool(new_prefs.get("promotional_emails") or new_prefs.get("newsletter"))
        if opted_in:
            updates["marketing_consent"] = True
            updates["marketing_consent_at"] = user.raw.get("marketing_consent_at") or now
            updates["marketing_unsubscribed"] = False
            updates["followup_cancelled"] = False
            # Clear user-initiated unsubscribe suppression if they explicitly re-subscribe (never clear hard bounces/complaints)
            sup_id = hashlib.sha256(user.email.strip().lower().encode("utf-8")).hexdigest()[:32]
            sup_doc = await db.email_suppression_list.find_one({"_id": sup_id})
            if sup_doc and sup_doc.get("reason") == "unsubscribed":
                await db.email_suppression_list.delete_one({"_id": sup_id})
        else:
            prev_consent = bool(user.raw.get("marketing_consent", False))
            if prev_consent or new_prefs.get("product_updates") is False:
                updates["marketing_consent"] = False
                updates["marketing_unsubscribed"] = True
                updates["marketing_unsubscribed_at"] = now
                cancel_followups_needed = True

    updates["updated_at"] = now
    user_oid = parse_object_id(user.id, "user")
    await db.users.update_one({"_id": user_oid}, {"$set": updates})
    if cancel_followups_needed:
        await cancel_pending_followups(db, user_id=user.id, reason="preferences_opt_out")
    updated = await db.users.find_one({"_id": user_oid})

    # Log concise audit record without dumping entire payloads
    changed_fields = sorted(k for k in updates.keys() if k != "updated_at")
    if changed_fields:
        await write_audit_log(
            db,
            action="auth.profile_updated",
            resource_type="user",
            resource_id=user.id,
            actor_id=user.id,
            actor_email=user.email,
            actor_role=user.role,
            summary=f"Updated account fields: {', '.join(changed_fields)}",
            **get_request_meta(request),
        )
    return _enrich_user_out(updated or user.raw, is_staff=user.is_staff, permissions=user.permissions)


@router.post("/send-verification", dependencies=[Depends(auth_limiter)])
async def resend_verification_email(
    request: Request,
    background_tasks: BackgroundTasks,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    settings = get_settings()
    if user.raw.get("email_verified", False):
        return {"message": "Your email address is already verified.", "already_verified": True}

    last_sent = user.raw.get("verification_email_last_sent_at")
    now = utc_now()
    if last_sent:
        last_sent_aware = last_sent.replace(tzinfo=last_sent.tzinfo or now.tzinfo)
        elapsed = (now - last_sent_aware).total_seconds()
        if elapsed < settings.email_verification_cooldown_seconds:
            wait = max(1, int(settings.email_verification_cooldown_seconds - elapsed))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Please wait {wait} seconds before requesting another verification email.",
            )

    raw_token = await _issue_email_verification_token(db, user.id)
    verify_url = f"{_site_base_from_request(request)}/verify-email?token={raw_token}"
    await db.users.update_one(
        {"_id": parse_object_id(user.id, "user")},
        {"$set": {"verification_email_last_sent_at": now}},
    )
    background_tasks.add_task(
        send_email_verification_email,
        to_email=user.email,
        full_name=str(user.raw.get("full_name", "")),
        verify_url=verify_url,
        expire_hours=settings.email_verification_expire_hours,
    )
    await write_audit_log(
        db,
        action="auth.verification_email_sent",
        resource_type="user",
        resource_id=user.id,
        actor_id=user.id,
        actor_email=user.email,
        actor_role=user.role,
        summary="Email verification link sent.",
        **get_request_meta(request),
    )
    return {"message": "Verification email sent. Please check your inbox and spam folder.", "already_verified": False}


@router.post("/verify-email", dependencies=[Depends(auth_limiter)])
async def verify_email(
    payload: VerifyEmailRequest,
    request: Request,
    background_tasks: BackgroundTasks,
) -> dict[str, object]:
    db = get_db()
    token_hash = hash_token(payload.token)
    record = await db.email_verification_tokens.find_one({"token_hash": token_hash, "used": False})
    if not record:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or already-used verification link.",
        )
    expires_at = record.get("expires_at")
    now = utc_now()
    if expires_at and expires_at.replace(tzinfo=expires_at.tzinfo or now.tzinfo) < now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This verification link has expired. Please request a new one.",
        )

    user_oid = parse_object_id(str(record["user_id"]), "user")
    user_doc = await db.users.find_one({"_id": user_oid})
    if not user_doc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Account not found.")

    await db.users.update_one(
        {"_id": user_oid},
        {"$set": {"email_verified": True, "email_verified_at": now, "updated_at": now}},
    )
    await db.email_verification_tokens.update_one({"_id": record["_id"]}, {"$set": {"used": True}})
    await write_audit_log(
        db,
        action="auth.email_verified",
        resource_type="user",
        resource_id=str(user_oid),
        actor_id=str(user_oid),
        actor_email=str(user_doc.get("email", "")),
        actor_role=str(user_doc.get("role", "customer")),
        summary="Email address verified via secure link.",
        **get_request_meta(request),
    )
    background_tasks.add_task(
        send_verified_welcome_email,
        db,
        user_id=str(user_oid),
        require_verified=True,
    )
    return {
        "message": "Your email address has been verified successfully.",
        "email_verified": True,
    }


@router.post("/verify-firebase-email", dependencies=[Depends(auth_limiter)])
async def verify_firebase_email(
    payload: VerifyFirebaseEmailRequest,
    request: Request,
) -> dict[str, object]:
    """
    Verify a Firebase Authentication ID token server-side, confirm email_verified=true,
    update/link the user record in Firestore, and trigger the `hy-welcome-verified` email
    idempotently (never stores or logs the raw Firebase ID token).
    """
    settings = get_settings()
    try:
        claims = await asyncio.to_thread(
            google_id_token.verify_firebase_token,
            payload.id_token,
            GoogleAuthRequest(),
            audience=settings.firebase_project_id,
        )
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired Firebase ID token.",
        )

    if not isinstance(claims, dict):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Firebase token claims.")

    email_verified = claims.get("email_verified") is True
    firebase_uid = str(claims.get("user_id") or claims.get("sub") or "").strip()
    email = str(claims.get("email") or "").strip().lower()
    if not firebase_uid or not email:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Firebase token is missing email or uid.")

    if not email_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Firebase email address is not verified yet. Please click the verification link first.",
        )

    db = get_db()
    now = utc_now()
    user_doc = await db.users.find_one({"firebase_uid": firebase_uid})
    if not user_doc:
        user_doc = await db.users.find_one({"email": email})

    if user_doc:
        updates: dict[str, object] = {
            "firebase_uid": firebase_uid,
            "email_verified": True,
            "email_verified_at": user_doc.get("email_verified_at") or now,
            "updated_at": now,
        }
        if payload.marketing_consent is True and not user_doc.get("marketing_unsubscribed", False):
            prefs = dict(user_doc.get("notification_preferences") or NotificationPreferences().model_dump())
            prefs["promotional_emails"] = True
            updates["notification_preferences"] = prefs
            updates["marketing_consent"] = True
            updates["marketing_consent_at"] = user_doc.get("marketing_consent_at") or now
        await db.users.update_one({"_id": user_doc["_id"]}, {"$set": updates})
        user_id = str(user_doc["_id"])
    else:
        full_name = (payload.full_name or str(claims.get("name") or "") or email.split("@", 1)[0]).strip()[:120]
        first_name, last_name = _split_name(full_name)
        consented = bool(payload.marketing_consent)
        prefs = NotificationPreferences().model_dump()
        prefs["promotional_emails"] = consented
        new_user = {
            "full_name": full_name,
            "first_name": first_name,
            "last_name": last_name,
            "display_name": full_name,
            "email": email,
            "firebase_uid": firebase_uid,
            "password_hash": hash_password(secrets.token_urlsafe(32)),
            "role": "customer",
            "phone": "",
            "company_name": "",
            "address": "",
            "gstin": "",
            "avatar_config": AvatarConfig().model_dump(),
            "theme_preference": "system",
            "notification_preferences": prefs,
            "marketing_consent": consented,
            "marketing_consent_at": now if consented else None,
            "marketing_unsubscribed": False,
            "welcome_email_sent": False,
            "followup_cancelled": False,
            "is_active": True,
            "email_verified": True,
            "email_verified_at": now,
            "token_version": 0,
            "created_at": now,
            "updated_at": now,
            "last_login_at": now,
        }
        res_ins = await db.users.insert_one(new_user)
        user_id = str(res_ins.inserted_id)

    await write_audit_log(
        db,
        action="auth.firebase_email_verified",
        resource_type="user",
        resource_id=user_id,
        actor_id=user_id,
        actor_email=email,
        actor_role=str((user_doc or {}).get("role", "customer")),
        summary="Email address verified via Firebase ID token.",
        **get_request_meta(request),
    )

    welcome_sent = await send_verified_welcome_email(db, user_id=user_id, require_verified=True)
    refreshed = await db.users.find_one({"_id": parse_object_id(user_id, "user")}) or {}
    return {
        "message": "Firebase email verification confirmed.",
        "email_verified": True,
        "welcome_email_sent": bool(refreshed.get("welcome_email_sent", False)),
        "welcome_email_triggered_now": bool(welcome_sent),
        "user_id": user_id,
    }


@router.get("/sessions")
async def list_sessions(
    refresh_token: str = "",
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    now = utc_now()
    current_hash = hash_token(refresh_token) if refresh_token else ""
    docs = await db.refresh_tokens.find({"user_id": user.id, "revoked": False}).to_list(length=50)
    sessions = []
    for d in docs:
        exp = d.get("expires_at")
        if exp and exp.replace(tzinfo=exp.tzinfo or now.tzinfo) < now:
            continue
        item = {
            "id": str(d["_id"]),
            "ip_address": str(d.get("ip_address", "")),
            "user_agent": str(d.get("user_agent", "")),
            "created_at": d.get("created_at").isoformat() if hasattr(d.get("created_at"), "isoformat") else d.get("created_at"),
            "expires_at": exp.isoformat() if hasattr(exp, "isoformat") else exp,
            "is_current": bool(current_hash and d.get("token_hash") == current_hash),
        }
        sessions.append(item)
    sessions.sort(key=lambda x: str(x.get("created_at") or ""), reverse=True)
    return {"items": sessions}


@router.delete("/sessions/{session_id}")
async def revoke_session(
    session_id: str,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, str]:
    db = get_db()
    session_oid = parse_object_id(session_id, "session")
    existing = await db.refresh_tokens.find_one({"_id": session_oid})
    if not existing or str(existing.get("user_id")) != user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found.")
    await db.refresh_tokens.update_one({"_id": session_oid}, {"$set": {"revoked": True}})
    await write_audit_log(
        db,
        action="auth.session_revoked",
        resource_type="user",
        resource_id=user.id,
        actor_id=user.id,
        actor_email=user.email,
        actor_role=user.role,
        summary="Signed out an active session.",
        **get_request_meta(request),
    )
    return {"message": "Session revoked."}


@router.post("/sessions/revoke-all")
async def revoke_all_sessions(
    request: Request,
    background_tasks: BackgroundTasks,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, str]:
    db = get_db()
    new_tv = user.token_version + 1
    await db.users.update_one(
        {"_id": parse_object_id(user.id, "user")},
        {"$set": {"token_version": new_tv, "updated_at": utc_now()}},
    )
    await db.refresh_tokens.update_many({"user_id": user.id, "revoked": False}, {"$set": {"revoked": True}})
    await write_audit_log(
        db,
        action="auth.sessions_revoked_all",
        resource_type="user",
        resource_id=user.id,
        actor_id=user.id,
        actor_email=user.email,
        actor_role=user.role,
        summary="Signed out all active devices.",
        **get_request_meta(request),
    )
    background_tasks.add_task(
        send_security_alert_email,
        to_email=user.email,
        full_name=str(user.raw.get("full_name", "")),
        subject="Security Alert: All Devices Signed Out",
        heading="All Active Sessions Revoked",
        message="You signed out of all active devices on your HY Solutions account. You will need to sign in again to continue.",
        callout=f"Action recorded at: {utc_now().strftime('%d %b %Y, %H:%M UTC')}",
        cta_url="/login",
        cta_label="SIGN IN",
    )
    return {"message": "All active sessions have been signed out."}


@router.get("/activity")
async def get_my_activity(user: AuthenticatedUser = Depends(get_current_user)) -> dict[str, object]:
    db = get_db()
    docs = (
        await db.audit_logs.find({"actor_id": user.id})
        .sort("created_at", -1)
        .limit(15)
        .to_list(length=15)
    )
    items = [
        {
            "id": str(d.get("_id", "")),
            "action": str(d.get("action", "")),
            "summary": str(d.get("summary", "")),
            "ip_address": str(d.get("ip_address", "")),
            "created_at": d.get("created_at").isoformat() if hasattr(d.get("created_at"), "isoformat") else d.get("created_at"),
        }
        for d in docs
    ]
    return {"items": items}


@router.post("/account-deletion-request", dependencies=[Depends(auth_limiter)])
async def request_account_deletion(
    payload: AccountDeletionRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, str]:
    db = get_db()
    if not verify_password(payload.current_password, str(user.raw.get("password_hash", ""))):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect.")

    existing = await db.account_deletion_requests.find_one({"user_id": user.id, "status": "pending"})
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account deletion request is already pending for your account.",
        )

    now = utc_now()
    await db.account_deletion_requests.insert_one(
        {
            "user_id": user.id,
            "user_email": user.email,
            "reason": payload.reason.strip(),
            "status": "pending",
            "created_at": now,
            "updated_at": now,
        }
    )
    await db.users.update_one(
        {"_id": parse_object_id(user.id, "user")},
        {"$set": {"deletion_requested_at": now, "updated_at": now}},
    )
    await write_audit_log(
        db,
        action="auth.deletion_requested",
        resource_type="user",
        resource_id=user.id,
        actor_id=user.id,
        actor_email=user.email,
        actor_role=user.role,
        summary="Submitted account deletion request.",
        **get_request_meta(request),
    )
    background_tasks.add_task(
        send_security_alert_email,
        to_email=user.email,
        full_name=str(user.raw.get("full_name", "")),
        subject="Account Deletion Request Received — HY Solutions",
        heading="Account Deletion Request Received",
        message="We received a request to delete your HY Solutions account. Our team will review active projects and statutory billing obligations before processing your request.",
        callout="You can cancel this request anytime from Account Settings -> Privacy before it is processed.",
    )
    return {"message": "Account deletion request submitted. Our team will follow up via email."}


@router.delete("/account-deletion-request")
async def cancel_account_deletion(
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, str]:
    db = get_db()
    await db.account_deletion_requests.update_many(
        {"user_id": user.id, "status": "pending"},
        {"$set": {"status": "cancelled", "updated_at": utc_now()}},
    )
    await db.users.update_one(
        {"_id": parse_object_id(user.id, "user")},
        {"$set": {"deletion_requested_at": None, "updated_at": utc_now()}},
    )
    await write_audit_log(
        db,
        action="auth.deletion_cancelled",
        resource_type="user",
        resource_id=user.id,
        actor_id=user.id,
        actor_email=user.email,
        actor_role=user.role,
        summary="Cancelled pending account deletion request.",
        **get_request_meta(request),
    )
    return {"message": "Account deletion request cancelled."}


@router.post("/change-password")
async def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    if not verify_password(payload.current_password, str(user.raw.get("password_hash", ""))):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect.")

    new_tv = user.token_version + 1
    user_oid = parse_object_id(user.id, "user")
    await db.users.update_one(
        {"_id": user_oid},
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
    background_tasks.add_task(
        send_password_changed_email,
        to_email=user.email,
        full_name=str(user.raw.get("full_name", "")),
        cta_url="/login",
        db=db,
        user_id=user.id,
    )
    updated_user = await db.users.find_one({"_id": user_oid}) or user.raw
    pair = await _issue_token_pair(db, updated_user, request_meta=meta)
    return {
        "message": "Password updated successfully. Other active devices have been signed out.",
        **pair,
    }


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
        reset_url = f"{_site_base_from_request(request)}/reset-password?token={raw_token}"
        await send_password_reset_email(
            to_email=email,
            full_name=str(user_doc.get("full_name", "")),
            reset_url=reset_url,
            expire_minutes=settings.password_reset_expire_minutes,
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
async def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    background_tasks: BackgroundTasks,
) -> dict[str, str]:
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
    background_tasks.add_task(
        send_password_changed_email,
        to_email=str(user_doc.get("email", "")),
        full_name=str(user_doc.get("full_name", "")),
        cta_url="/login",
        db=db,
        user_id=str(user_oid),
    )
    return {"message": "Password has been reset successfully. You may now sign in."}
