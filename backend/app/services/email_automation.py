from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import logging
import smtplib
import time
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from typing import Any
from urllib.parse import quote

import httpx
from pymongo.errors import DuplicateKeyError

from app.core.config import get_settings
from app.core.security import utc_now
from app.db.utils import parse_object_id
from app.services.email_templates import (
    EMAIL_TEMPLATES,
    build_template_variables,
    extract_first_name,
    get_configured_template_id,
    get_sender_for_template,
    get_template_spec,
    is_valid_email_address,
    render_local_template,
    sanitize_header_text,
    to_resend_template_variables,
    validate_safe_url,
)
from app.services.resend_client import ResendClient, verify_resend_webhook_signature

logger = logging.getLogger("hy_solution.email_automation")

UNSUB_SECRET_DOMAIN = b"hy-solutions-email-unsubscribe-v1"
PROMOTIONAL_CAMPAIGN_TYPES = {"promotion", "service_announcement", "website_update", "offer", "newsletter"}


def _ensure_aware(dt: Any) -> datetime | None:
    if not isinstance(dt, datetime):
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _hash_key(raw: str) -> str:
    return hashlib.sha256(raw.strip().lower().encode("utf-8")).hexdigest()[:32]


def _unsubscribe_signing_key() -> bytes:
    secret = get_settings().resolve_jwt_secret().encode("utf-8")
    return hmac.new(secret, UNSUB_SECRET_DOMAIN, hashlib.sha256).digest()


def generate_unsubscribe_token(*, email: str, user_id: str | None = None, scope: str = "marketing") -> str:
    payload = {
        "e": email.strip().lower(),
        "u": (user_id or "").strip(),
        "s": scope,
        "iat": int(time.time()),
    }
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    encoded = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(_unsubscribe_signing_key(), encoded.encode("ascii"), hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(sig).decode("ascii").rstrip("=")
    return f"{encoded}.{sig_b64}"


def verify_unsubscribe_token(token: str) -> dict[str, Any] | None:
    cleaned = (token or "").strip()
    if "." not in cleaned or len(cleaned) > 1024:
        return None
    encoded, sig_b64 = cleaned.rsplit(".", 1)
    expected = hmac.new(_unsubscribe_signing_key(), encoded.encode("ascii"), hashlib.sha256).digest()
    expected_b64 = base64.urlsafe_b64encode(expected).decode("ascii").rstrip("=")
    if not hmac.compare_digest(expected_b64, sig_b64):
        return None
    try:
        padding = "=" * (-len(encoded) % 4)
        payload = json.loads(base64.urlsafe_b64decode(encoded + padding).decode("utf-8"))
    except Exception:
        return None
    if not isinstance(payload, dict) or not is_valid_email_address(payload.get("e")):
        return None
    return payload


def build_unsubscribe_url(*, email: str, user_id: str | None = None, scope: str = "marketing") -> str:
    settings = get_settings()
    token = generate_unsubscribe_token(email=email, user_id=user_id, scope=scope)
    return f"{settings.public_site_url.rstrip('/')}/unsubscribe?token={quote(token, safe='')}"


def build_one_click_unsubscribe_api_url(*, email: str, user_id: str | None = None, scope: str = "marketing") -> str:
    settings = get_settings()
    token = generate_unsubscribe_token(email=email, user_id=user_id, scope=scope)
    return f"{settings.backend_public_url.rstrip('/')}/api/v1/emails/unsubscribe?token={quote(token, safe='')}"


async def try_insert_unique(collection: Any, doc: dict[str, Any]) -> bool:
    """
    Atomically insert a document with a deterministic _id.
    Returns True if newly inserted, False if a document with the same _id already exists.
    Works across both Cloud Firestore REST adapter (409) and MongoDB / mongomock (DuplicateKeyError).
    """
    try:
        await collection.insert_one(doc)
        return True
    except DuplicateKeyError:
        return False
    except httpx.HTTPStatusError as exc:
        if exc.response is not None and exc.response.status_code == 409:
            return False
        raise


def _send_smtp_sync(
    *,
    to_email: str,
    subject: str,
    html_body: str,
    text_body: str,
    from_email: str,
    from_name: str,
    headers: dict[str, str] | None = None,
) -> bool:
    settings = get_settings()
    if not settings.smtp_host or not from_email:
        logger.warning("SMTP host or sender email not configured; skipping email to %s.", to_email)
        return False
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"{from_name} <{from_email}>"
    msg["To"] = to_email
    if headers:
        for k, v in headers.items():
            msg[k] = sanitize_header_text(v, max_length=500)
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=12) as server:
        if settings.smtp_use_tls:
            server.starttls()
        if settings.smtp_username:
            server.login(settings.smtp_username, settings.smtp_password)
        server.send_message(msg)
    return True


def has_explicit_marketing_consent(user_doc: dict[str, Any] | None) -> bool:
    if not user_doc:
        return False
    if not user_doc.get("is_active", True):
        return False
    if user_doc.get("marketing_unsubscribed", False):
        return False
    if user_doc.get("marketing_consent") is True:
        return True
    prefs = user_doc.get("notification_preferences")
    if isinstance(prefs, dict):
        return bool(prefs.get("promotional_emails") or prefs.get("newsletter"))
    return False


async def is_email_suppressed(db: Any, email: str) -> dict[str, Any] | None:
    normalized = (email or "").strip().lower()
    if not normalized:
        return None
    doc_id = _hash_key(normalized)
    sup = await db.email_suppression_list.find_one({"_id": doc_id})
    if sup:
        return sup
    return None


async def add_suppression(
    db: Any,
    *,
    email: str,
    reason: str,
    source: str,
    user_id: str | None = None,
) -> dict[str, Any]:
    normalized = email.strip().lower()
    doc_id = _hash_key(normalized)
    now = utc_now()
    existing = await db.email_suppression_list.find_one({"_id": doc_id})
    payload: dict[str, Any] = {
        "email": normalized,
        "reason": reason,
        "source": source,
        "user_id": user_id,
        "updated_at": now,
    }
    if existing:
        await db.email_suppression_list.update_one({"_id": doc_id}, {"$set": payload})
        return {**existing, **payload}
    payload["_id"] = doc_id
    payload["created_at"] = now
    await try_insert_unique(db.email_suppression_list, payload)
    return payload


async def count_emails_sent_today(db: Any, *, category: str | None = None) -> int:
    start_of_day = utc_now().replace(hour=0, minute=0, second=0, microsecond=0)
    query: dict[str, Any] = {"status": "sent", "created_at": {"$gte": start_of_day}}
    if category:
        query["category"] = category
    return await db.email_logs.count_documents(query)


async def send_templated_email(
    db: Any,
    *,
    template_name: str,
    to_email: str,
    user_id: str | None = None,
    full_name: str = "",
    subject: str | None = None,
    variables: dict[str, Any] | None = None,
    campaign_id: str | None = None,
    category: str | None = None,
    idempotency_key: str | None = None,
    check_suppression: bool = False,
    from_email: str | None = None,
    from_name: str | None = None,
    allow_resend_template_fallback: bool = True,
) -> dict[str, Any]:
    """
    Send a branded HY Solutions email using one of the 6 registered templates,
    logging every outcome (sent / failed / skipped) with atomic idempotency protection.
    Never logs or persists API keys or sensitive credentials.
    """
    spec = get_template_spec(template_name)
    settings = get_settings()
    clean_email = (to_email or "").strip().lower()
    if not is_valid_email_address(clean_email):
        return {"ok": False, "status": "failed", "error": "Invalid recipient email address.", "resend_email_id": None}

    resolved_category = category or spec.category
    now = utc_now()
    dedupe_key = (idempotency_key or "").strip() or None
    log_id = _hash_key(dedupe_key) if dedupe_key else None

    if check_suppression or spec.has_unsubscribe:
        sup = await is_email_suppressed(db, clean_email)
        if sup:
            return {
                "ok": False,
                "status": "skipped",
                "reason": f"suppressed:{sup.get('reason', 'unsubscribed')}",
                "error": f"Recipient is suppressed ({sup.get('reason', 'unsubscribed')}).",
                "resend_email_id": None,
            }

    # Atomic idempotency reservation when an idempotency_key is provided
    if log_id:
        existing_log = await db.email_logs.find_one({"_id": log_id})
        if existing_log:
            if existing_log.get("status") in {"sent", "queued"}:
                return {
                    "ok": False,
                    "status": "duplicate",
                    "resend_email_id": existing_log.get("resend_email_id"),
                    "log_id": log_id,
                    "error": "Email already sent for this idempotency key.",
                }
            # Allow retrying a previously failed log entry atomically
            await db.email_logs.update_one(
                {"_id": log_id},
                {
                    "$set": {
                        "status": "queued",
                        "delivery_status": "pending",
                        "error_message": None,
                        "updated_at": now,
                    }
                },
            )
        else:
            reserved = await try_insert_unique(
                db.email_logs,
                {
                    "_id": log_id,
                    "user_id": user_id,
                    "email": clean_email,
                    "template_name": spec.name,
                    "template_id": get_configured_template_id(spec.name) or None,
                    "campaign_id": campaign_id,
                    "resend_email_id": None,
                    "subject": sanitize_header_text(subject or spec.default_subject, max_length=180),
                    "category": resolved_category,
                    "idempotency_key": dedupe_key,
                    "provider": settings.email_provider,
                    "status": "queued",
                    "delivery_status": "pending",
                    "error_message": None,
                    "events": [],
                    "sent_at": None,
                    "created_at": now,
                    "updated_at": now,
                },
            )
            if not reserved:
                return {
                    "ok": False,
                    "status": "duplicate",
                    "resend_email_id": None,
                    "log_id": log_id,
                    "error": "Concurrent duplicate send prevented.",
                }

    # Build safe variables & unsubscribe headers
    merged_vars = dict(variables or {})
    if "FIRST_NAME" not in merged_vars:
        merged_vars["FIRST_NAME"] = extract_first_name(full_name)
    if spec.has_unsubscribe and not merged_vars.get("UNSUBSCRIBE_URL"):
        merged_vars["UNSUBSCRIBE_URL"] = build_unsubscribe_url(email=clean_email, user_id=user_id, scope="marketing")

    resolved_subject = sanitize_header_text(subject or spec.default_subject, max_length=180)
    canonical_vars = build_template_variables(spec.name, merged_vars)
    default_from_email, default_from_name = get_sender_for_template(spec)
    sender_email = from_email or default_from_email
    sender_name = from_name or default_from_name
    from_address = f"{sender_name} <{sender_email}>"

    extra_headers: dict[str, str] = {}
    if spec.has_unsubscribe:
        one_click_url = build_one_click_unsubscribe_api_url(email=clean_email, user_id=user_id, scope="marketing")
        extra_headers["List-Unsubscribe"] = f"<{one_click_url}>"
        extra_headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"

    template_id = get_configured_template_id(spec.name) or None
    ok = False
    resend_email_id: str | None = None
    error_message: str | None = None

    if settings.email_provider == "resend":
        client = ResendClient(settings.resend_api_key)
        tags = [{"name": "template", "value": spec.name[:64]}, {"name": "category", "value": resolved_category[:64]}]
        if campaign_id:
            tags.append({"name": "campaign_id", "value": str(campaign_id)[:64]})

        if template_id:
            res = await client.send_email(
                from_address=from_address,
                to_email=clean_email,
                subject=resolved_subject,
                template_id=template_id,
                template_variables=to_resend_template_variables(canonical_vars),
                headers=extra_headers or None,
                tags=tags,
                idempotency_key=dedupe_key,
            )
            # If Resend template ID is invalid/unpublished and fallback allowed, log clear warning & try local HTML
            if not res.ok and allow_resend_template_fallback and res.status_code in {404, 422} and "template" in (res.error or "").lower():
                logger.warning(
                    "Resend template %s (%s) returned %s (%s); falling back to local HTML.",
                    spec.name,
                    template_id,
                    res.status_code,
                    res.error,
                )
                _, html_body, text_body = render_local_template(spec.name, subject=resolved_subject, variables=merged_vars)
                res = await client.send_email(
                    from_address=from_address,
                    to_email=clean_email,
                    subject=resolved_subject,
                    html_body=html_body,
                    text_body=text_body,
                    headers=extra_headers or None,
                    tags=tags,
                    idempotency_key=f"{dedupe_key}-fb" if dedupe_key else None,
                )
        else:
            _, html_body, text_body = render_local_template(spec.name, subject=resolved_subject, variables=merged_vars)
            res = await client.send_email(
                from_address=from_address,
                to_email=clean_email,
                subject=resolved_subject,
                html_body=html_body,
                text_body=text_body,
                headers=extra_headers or None,
                tags=tags,
                idempotency_key=dedupe_key,
            )

        ok = res.ok
        resend_email_id = res.id
        error_message = res.error if not res.ok else None
        if not ok:
            logger.warning("Resend send failed (%s -> %s): status=%s err=%s", spec.name, clean_email, res.status_code, error_message)

    elif settings.email_provider == "smtp":
        _, html_body, text_body = render_local_template(spec.name, subject=resolved_subject, variables=merged_vars)
        try:
            ok = await asyncio.to_thread(
                _send_smtp_sync,
                to_email=clean_email,
                subject=resolved_subject,
                html_body=html_body,
                text_body=text_body,
                from_email=sender_email,
                from_name=sender_name,
                headers=extra_headers or None,
            )
            if not ok:
                error_message = "SMTP is not configured."
        except Exception as exc:
            ok = False
            error_message = f"SMTP error: {exc}"
            logger.warning("SMTP send failed (%s -> %s): %s", spec.name, clean_email, exc)
    else:
        _, _, text_body = render_local_template(spec.name, subject=resolved_subject, variables=merged_vars)
        ok = True
        logger.info(
            "[EMAIL:console] template=%s template_id=%s from=%s to=%s subject=%s body=%s",
            spec.name,
            template_id or "local",
            from_address,
            clean_email,
            resolved_subject,
            text_body[:400],
        )

    finish_now = utc_now()
    log_updates: dict[str, Any] = {
        "user_id": user_id,
        "email": clean_email,
        "template_name": spec.name,
        "template_id": template_id,
        "campaign_id": campaign_id,
        "resend_email_id": resend_email_id,
        "subject": resolved_subject,
        "category": resolved_category,
        "provider": settings.email_provider,
        "status": "sent" if ok else "failed",
        "delivery_status": "sent" if ok else "failed",
        "error_message": (error_message or "")[:500] or None,
        "sent_at": finish_now if ok else None,
        "updated_at": finish_now,
    }

    if log_id:
        await db.email_logs.update_one({"_id": log_id}, {"$set": log_updates})
        final_log_id = log_id
    else:
        res_ins = await db.email_logs.insert_one(
            {
                **log_updates,
                "idempotency_key": None,
                "events": [],
                "created_at": now,
            }
        )
        final_log_id = str(res_ins.inserted_id)

    return {
        "ok": ok,
        "status": "sent" if ok else "failed",
        "log_id": final_log_id,
        "resend_email_id": resend_email_id,
        "error": error_message,
        "template_id": template_id,
    }


async def schedule_followup_sequence(db: Any, *, user_id: str, verified_at: datetime | None = None) -> list[str]:
    """Schedule Day 3 and Day 7 follow-up jobs idempotently after email verification."""
    settings = get_settings()
    base_time = _ensure_aware(verified_at) or utc_now()
    now = utc_now()
    scheduled: list[str] = []

    steps = [
        ("followup_01", base_time + timedelta(hours=max(1, settings.email_followup_day1_delay_hours))),
        ("followup_02", base_time + timedelta(hours=max(2, settings.email_followup_day2_delay_hours))),
    ]
    for job_type, due_at in steps:
        job_key = f"{job_type}:{user_id}"
        doc_id = f"{job_type}__{user_id}"
        created = await try_insert_unique(
            db.email_jobs,
            {
                "_id": doc_id,
                "job_key": job_key,
                "job_type": job_type,
                "user_id": user_id,
                "campaign_id": None,
                "scheduled_for": due_at,
                "status": "pending",
                "attempts": 0,
                "max_attempts": 3,
                "locked_until": None,
                "last_error": None,
                "processed_at": None,
                "created_at": now,
                "updated_at": now,
            },
        )
        if created:
            scheduled.append(job_key)
    return scheduled


async def cancel_pending_followups(db: Any, *, user_id: str | None = None, email: str | None = None, reason: str = "unsubscribed") -> int:
    now = utc_now()
    cancelled = 0
    if user_id:
        res = await db.email_jobs.update_many(
            {"user_id": user_id, "status": "pending"},
            {"$set": {"status": "cancelled", "last_error": reason, "processed_at": now, "updated_at": now}},
        )
        cancelled += getattr(res, "modified_count", 0)
        try:
            uoid = parse_object_id(user_id, "user")
            await db.users.update_one(
                {"_id": uoid},
                {"$set": {"followup_cancelled": True, "followup_cancelled_at": now, "updated_at": now}},
            )
        except Exception:
            pass
    elif email:
        u = await db.users.find_one({"email": email.strip().lower()})
        if u:
            return await cancel_pending_followups(db, user_id=str(u["_id"]), reason=reason)
    return cancelled


async def send_verified_welcome_email(
    db: Any,
    *,
    user_id: str,
    require_verified: bool = True,
    schedule_followups: bool = True,
) -> bool:
    """
    Send the `hy-welcome-verified` template ONLY after email verification is confirmed.
    Records `welcome_email_sent` status safely and prevents duplicates atomically.
    """
    try:
        user_oid = parse_object_id(user_id, "user")
        user_doc = await db.users.find_one({"_id": user_oid})
    except Exception as exc:
        logger.warning("Failed loading user %s for welcome email: %s", user_id, exc)
        return False

    if not user_doc:
        logger.warning("User %s not found; skipping verified welcome email.", user_id)
        return False

    if require_verified and not user_doc.get("email_verified", False):
        logger.info("Skipping welcome email for %s because email_verified is not true.", user_id)
        return False

    if user_doc.get("welcome_email_sent", False):
        return False

    settings = get_settings()
    email = str(user_doc.get("email", "")).strip().lower()
    full_name = str(user_doc.get("full_name", "")).strip()
    site_url = settings.public_site_url.rstrip("/")

    result = await send_templated_email(
        db,
        template_name="hy-welcome-verified",
        to_email=email,
        user_id=user_id,
        full_name=full_name,
        category="transactional",
        idempotency_key=f"welcome-verified-{user_id}",
        variables={
            "FIRST_NAME": extract_first_name(full_name),
            "WEBSITE_URL": site_url,
            "DASHBOARD_URL": f"{site_url}/portal",
            "BUTTON_TEXT": "OPEN YOUR DASHBOARD",
        },
    )

    now = utc_now()
    if not result.get("ok"):
        if result.get("status") != "duplicate":
            await db.users.update_one(
                {"_id": user_oid},
                {"$set": {"welcome_email_error": str(result.get("error") or "Delivery failed")[:300], "updated_at": now}},
            )
        return False

    updates: dict[str, Any] = {
        "welcome_email_sent": True,
        "welcome_email_sent_at": now,
        "welcome_email_error": None,
        "updated_at": now,
    }
    if result.get("resend_email_id"):
        updates["welcome_email_id"] = result["resend_email_id"]
    await db.users.update_one({"_id": user_oid}, {"$set": updates})

    if schedule_followups and not user_doc.get("marketing_unsubscribed", False) and not user_doc.get("followup_cancelled", False):
        await schedule_followup_sequence(db, user_id=user_id, verified_at=user_doc.get("email_verified_at") or now)

    # Best-effort contact sync to Resend only if user explicitly consented to marketing
    if has_explicit_marketing_consent(user_doc) and settings.email_provider == "resend" and settings.resend_api_key:
        try:
            client = ResendClient(settings.resend_api_key)
            c_res = await client.upsert_contact(
                email=email,
                first_name=str(user_doc.get("first_name") or extract_first_name(full_name)),
                last_name=str(user_doc.get("last_name") or ""),
                unsubscribed=False,
                segment_id=settings.resend_audience_id or None,
            )
            if c_res.ok and c_res.id:
                await db.users.update_one({"_id": user_oid}, {"$set": {"resend_contact_id": c_res.id}})
        except Exception as exc:
            logger.warning("Optional Resend contact sync skipped for %s: %s", email, exc)

    return True


async def send_password_changed_templated_email(
    db: Any,
    *,
    to_email: str,
    full_name: str,
    user_id: str | None = None,
    cta_url: str = "/login",
) -> bool:
    settings = get_settings()
    site_url = settings.public_site_url.rstrip("/")
    resolved_cta = cta_url if cta_url.startswith("http") else f"{site_url}{cta_url}"
    timestamp_label = utc_now().strftime("%d %b %Y, %H:%M UTC")
    res = await send_templated_email(
        db,
        template_name="hy-password-changed",
        to_email=to_email,
        user_id=user_id,
        full_name=full_name,
        category="security",
        variables={
            "FIRST_NAME": extract_first_name(full_name),
            "WEBSITE_URL": site_url,
            "DASHBOARD_URL": f"{site_url}/portal",
            "CAMPAIGN_URL": resolved_cta,
            "BUTTON_TEXT": "SIGN IN",
            "TIMESTAMP_LABEL": timestamp_label,
        },
    )
    return bool(res.get("ok"))


async def process_unsubscribe(
    db: Any,
    *,
    token: str,
    source: str = "unsubscribe_link",
) -> dict[str, Any]:
    payload = verify_unsubscribe_token(token)
    if not payload:
        raise ValueError("Invalid or malformed unsubscribe link.")

    email = str(payload["e"]).strip().lower()
    user_id = str(payload.get("u") or "").strip() or None
    now = utc_now()

    user_doc = None
    if user_id:
        try:
            user_doc = await db.users.find_one({"_id": parse_object_id(user_id, "user")})
        except Exception:
            user_doc = None
    if not user_doc:
        user_doc = await db.users.find_one({"email": email})
        if user_doc:
            user_id = str(user_doc["_id"])

    await add_suppression(db, email=email, reason="unsubscribed", source=source, user_id=user_id)

    cancelled_jobs = 0
    if user_doc:
        prefs = dict(user_doc.get("notification_preferences") or {})
        prefs["promotional_emails"] = False
        prefs["newsletter"] = False
        await db.users.update_one(
            {"_id": user_doc["_id"]},
            {
                "$set": {
                    "marketing_consent": False,
                    "marketing_unsubscribed": True,
                    "marketing_unsubscribed_at": now,
                    "followup_cancelled": True,
                    "followup_cancelled_at": now,
                    "notification_preferences": prefs,
                    "updated_at": now,
                }
            },
        )
        cancelled_jobs = await cancel_pending_followups(db, user_id=str(user_doc["_id"]), reason="unsubscribed")

    # Best-effort sync to Resend Contacts API
    settings = get_settings()
    if settings.email_provider == "resend" and settings.resend_api_key:
        try:
            client = ResendClient(settings.resend_api_key)
            await client.update_contact_unsubscribed(email=email, unsubscribed=True)
        except Exception as exc:
            logger.warning("Failed syncing unsubscribe for %s to Resend: %s", email, exc)

    return {
        "ok": True,
        "email": email,
        "unsubscribed": True,
        "cancelled_followups": cancelled_jobs,
        "message": "You have been unsubscribed from HY Solutions promotional emails and follow-ups.",
    }


async def sync_consented_contacts_to_resend(db: Any, *, segment_id: str | None = None) -> dict[str, Any]:
    settings = get_settings()
    if not settings.resend_api_key:
        return {"ok": False, "error": "RESEND_API_KEY is not configured.", "synced": 0, "skipped": 0, "failed": 0}
    target_segment = (segment_id or settings.resend_audience_id or "").strip() or None
    client = ResendClient(settings.resend_api_key)

    users = await db.users.find({"is_active": True}).to_list(length=1000)
    synced = 0
    skipped = 0
    failed = 0
    for u in users:
        email = str(u.get("email", "")).strip().lower()
        if not is_valid_email_address(email):
            skipped += 1
            continue
        sup = await is_email_suppressed(db, email)
        if sup or not has_explicit_marketing_consent(u):
            skipped += 1
            continue
        res = await client.upsert_contact(
            email=email,
            first_name=str(u.get("first_name") or extract_first_name(str(u.get("full_name", "")))),
            last_name=str(u.get("last_name") or ""),
            unsubscribed=False,
            segment_id=target_segment,
        )
        if res.ok:
            synced += 1
            if res.id:
                await db.users.update_one({"_id": u["_id"]}, {"$set": {"resend_contact_id": res.id, "updated_at": utc_now()}})
        else:
            failed += 1
    return {"ok": True, "segment_id": target_segment, "synced": synced, "skipped": skipped, "failed": failed}


async def resolve_campaign_recipients(
    db: Any,
    campaign: dict[str, Any],
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """
    Resolve eligible recipients while strictly honoring:
    - explicit marketing consent for promotional/announcement/offer/newsletter campaigns
    - global suppression / unsubscribe list
    - account active status
    - deduplication by lowercased email
    """
    mode = str(campaign.get("recipient_mode") or "consented_all")
    template_name = str(campaign.get("template_name") or "hy-promotion")
    spec = EMAIL_TEMPLATES.get(template_name)
    requires_consent = (
        str(campaign.get("campaign_type") or "promotion") in PROMOTIONAL_CAMPAIGN_TYPES
        or bool(spec and spec.requires_marketing_consent)
    )

    candidates: list[dict[str, Any]] = []
    if mode == "selected_users":
        user_ids = [str(uid) for uid in (campaign.get("selected_user_ids") or []) if uid]
        for uid in user_ids:
            try:
                u = await db.users.find_one({"_id": parse_object_id(uid, "user")})
                if u:
                    candidates.append(u)
            except Exception:
                continue
    elif mode == "manual_emails":
        for em in (campaign.get("manual_emails") or []):
            clean = str(em).strip().lower()
            if not is_valid_email_address(clean):
                continue
            existing_u = await db.users.find_one({"email": clean})
            if existing_u:
                candidates.append(existing_u)
            else:
                candidates.append(
                    {
                        "_id": None,
                        "email": clean,
                        "full_name": "",
                        "is_active": True,
                        "marketing_consent": bool(campaign.get("manual_consent_confirmed", False)),
                        "marketing_unsubscribed": False,
                        "notification_preferences": {"promotional_emails": bool(campaign.get("manual_consent_confirmed", False))},
                    }
                )
    else:
        candidates = await db.users.find({"is_active": True}).to_list(length=1000)

    seen: set[str] = set()
    eligible: list[dict[str, Any]] = []
    stats = {
        "targeted": len(candidates),
        "eligible": 0,
        "skipped_unsubscribed": 0,
        "skipped_no_consent": 0,
        "skipped_duplicate": 0,
    }

    for u in candidates:
        email = str(u.get("email", "")).strip().lower()
        if not is_valid_email_address(email):
            continue
        if email in seen:
            stats["skipped_duplicate"] += 1
            continue
        seen.add(email)

        if not u.get("is_active", True):
            stats["skipped_no_consent"] += 1
            continue

        if u.get("marketing_unsubscribed", False) or await is_email_suppressed(db, email):
            stats["skipped_unsubscribed"] += 1
            continue

        prefs = u.get("notification_preferences") if isinstance(u.get("notification_preferences"), dict) else {}
        if mode == "newsletter":
            consented = bool(prefs.get("newsletter"))
        elif mode == "product_updates":
            consented = bool(prefs.get("product_updates")) and not u.get("marketing_unsubscribed", False)
        elif mode == "promotional":
            consented = bool(prefs.get("promotional_emails")) or bool(u.get("marketing_consent") is True)
        elif mode == "verified_customers":
            consented = bool(u.get("email_verified", False)) and (
                has_explicit_marketing_consent(u) if requires_consent else True
            )
        else:
            consented = has_explicit_marketing_consent(u) if requires_consent else True

        if requires_consent and not consented:
            stats["skipped_no_consent"] += 1
            continue

        eligible.append(
            {
                "user_id": str(u["_id"]) if u.get("_id") is not None else None,
                "email": email,
                "full_name": str(u.get("full_name") or ""),
            }
        )

    stats["eligible"] = len(eligible)
    return eligible, stats


async def execute_campaign(
    db: Any,
    *,
    campaign_id: str,
    actor_email: str = "scheduler",
    bypass_confirmation: bool = False,
) -> dict[str, Any]:
    """
    Execute a campaign safely with:
    - explicit confirmation check (unless invoked by scheduler for an already-confirmed scheduled campaign)
    - daily send cap & per-campaign recipient cap
    - rate pacing between batches
    - optional Resend Broadcasts API dispatch when `use_resend_broadcast` is True
    - idempotent per-recipient email_logs tracking
    """
    settings = get_settings()
    cid = parse_object_id(campaign_id, "campaign")
    campaign = await db.email_campaigns.find_one({"_id": cid})
    if not campaign:
        raise ValueError("Campaign not found.")
    if campaign.get("status") in {"sending", "sent", "cancelled"}:
        raise ValueError(f"Campaign cannot be sent while in status '{campaign.get('status')}'.")
    if not bypass_confirmation and not campaign.get("confirmed_at"):
        raise ValueError("Admin confirmation is required before sending a bulk campaign.")

    now = utc_now()
    await db.email_campaigns.update_one(
        {"_id": cid},
        {"$set": {"status": "sending", "started_at": now, "updated_at": now}},
    )

    site_url = settings.public_site_url.rstrip("/")
    template_name = str(campaign.get("template_name") or "hy-promotion")
    subject = sanitize_header_text(str(campaign.get("subject") or ""), max_length=180)
    campaign_title = str(campaign.get("campaign_title") or campaign.get("name") or "")
    campaign_desc = str(campaign.get("campaign_description") or "")
    if campaign.get("custom_html_note"):
        campaign_desc = (campaign_desc + "\n\n" + str(campaign["custom_html_note"])).strip()
    banner_url = validate_safe_url(str(campaign.get("banner_url") or ""), allow_empty=True, allow_relative=True)
    campaign_url = validate_safe_url(str(campaign.get("campaign_url") or f"{site_url}/"), allow_empty=False, allow_relative=True)
    button_text = sanitize_header_text(str(campaign.get("button_text") or "LEARN MORE"), max_length=60)

    # Option 1: Resend Broadcasts API (uses configured Segment/Audience)
    if campaign.get("use_resend_broadcast") and settings.email_provider == "resend":
        segment_id = str(campaign.get("resend_audience_id") or settings.resend_audience_id or "").strip()
        if not segment_id:
            await db.email_campaigns.update_one(
                {"_id": cid},
                {"$set": {"status": "failed", "last_error": "No Resend Audience/Segment ID configured.", "updated_at": utc_now()}},
            )
            return {"ok": False, "status": "failed", "error": "No Resend Audience/Segment ID configured."}

        spec = get_template_spec(template_name)
        from_email, from_name = get_sender_for_template(spec)
        _, html_body, text_body = render_local_template(
            template_name,
            subject=subject,
            variables={
                "FIRST_NAME": "{{{FIRST_NAME|there}}}",
                "WEBSITE_URL": site_url,
                "DASHBOARD_URL": f"{site_url}/portal",
                "CAMPAIGN_TITLE": campaign_title,
                "CAMPAIGN_DESCRIPTION": campaign_desc,
                "CAMPAIGN_URL": campaign_url,
                "BUTTON_TEXT": button_text,
                "BANNER_URL": banner_url,
                "UNSUBSCRIBE_URL": "{{{RESEND_UNSUBSCRIBE_URL}}}",
            },
        )
        # Restore unescaped Resend Broadcast liquid tags after local html.escape
        html_body = html_body.replace("{{{FIRST_NAME|there}}}", "{{{FIRST_NAME|there}}}").replace(
            "{{{RESEND_UNSUBSCRIBE_URL}}}", "{{{RESEND_UNSUBSCRIBE_URL}}}"
        )
        client = ResendClient(settings.resend_api_key)
        created = await client.create_broadcast(
            name=str(campaign.get("name") or campaign_title),
            from_address=f"{from_name} <{from_email}>",
            segment_id=segment_id,
            subject=subject,
            html_body=html_body,
            text_body=text_body,
        )
        if not created.ok or not created.id:
            await db.email_campaigns.update_one(
                {"_id": cid},
                {"$set": {"status": "failed", "last_error": created.error or "Failed creating Resend broadcast.", "updated_at": utc_now()}},
            )
            return {"ok": False, "status": "failed", "error": created.error}

        sent_res = await client.send_broadcast(created.id)
        done_now = utc_now()
        final_status = "sent" if sent_res.ok else "failed"
        await db.email_campaigns.update_one(
            {"_id": cid},
            {
                "$set": {
                    "resend_broadcast_id": created.id,
                    "resend_audience_id": segment_id,
                    "status": final_status,
                    "sent_at": done_now if sent_res.ok else None,
                    "completed_at": done_now,
                    "last_error": None if sent_res.ok else sent_res.error,
                    "updated_at": done_now,
                }
            },
        )
        await db.email_logs.insert_one(
            {
                "user_id": None,
                "email": f"segment:{segment_id}",
                "template_name": template_name,
                "template_id": get_configured_template_id(template_name) or None,
                "campaign_id": str(cid),
                "resend_email_id": created.id,
                "subject": subject,
                "category": "campaign",
                "idempotency_key": f"broadcast-{cid}",
                "provider": "resend_broadcast",
                "status": "sent" if sent_res.ok else "failed",
                "delivery_status": "sent" if sent_res.ok else "failed",
                "error_message": None if sent_res.ok else sent_res.error,
                "events": [],
                "sent_at": done_now if sent_res.ok else None,
                "created_at": done_now,
                "updated_at": done_now,
            }
        )
        return {"ok": sent_res.ok, "status": final_status, "resend_broadcast_id": created.id, "error": sent_res.error}

    # Option 2: Individual batched templated sends with full consent/suppression checks & per-recipient logging
    recipients, stats = await resolve_campaign_recipients(db, campaign)
    max_recipients = max(1, settings.email_campaign_max_recipients)
    if len(recipients) > max_recipients:
        await db.email_campaigns.update_one(
            {"_id": cid},
            {
                "$set": {
                    "status": "failed",
                    "last_error": f"Recipient count ({len(recipients)}) exceeds per-campaign limit ({max_recipients}).",
                    "stats": {**campaign.get("stats", {}), **stats},
                    "updated_at": utc_now(),
                }
            },
        )
        raise ValueError(f"Recipient count ({len(recipients)}) exceeds per-campaign safety limit ({max_recipients}).")

    sent_today = await count_emails_sent_today(db, category="campaign")
    if sent_today + len(recipients) > settings.email_campaign_daily_limit:
        await db.email_campaigns.update_one(
            {"_id": cid},
            {
                "$set": {
                    "status": "failed",
                    "last_error": f"Daily campaign quota exceeded ({sent_today}/{settings.email_campaign_daily_limit}).",
                    "updated_at": utc_now(),
                }
            },
        )
        raise ValueError(
            f"Daily campaign sending limit exceeded ({sent_today} already sent today; limit is {settings.email_campaign_daily_limit})."
        )

    sent_count = 0
    failed_count = 0
    dup_count = stats["skipped_duplicate"]
    unsub_count = stats["skipped_unsubscribed"]
    batch_size = max(1, settings.email_campaign_batch_size)
    # Pace sending gently to respect Resend per-second limits
    per_email_sleep = 0.0
    if settings.email_provider == "resend" and settings.email_campaign_rate_per_minute > 0:
        per_email_sleep = min(1.0, 60.0 / max(1, settings.email_campaign_rate_per_minute))

    for idx, rec in enumerate(recipients):
        res = await send_templated_email(
            db,
            template_name=template_name,
            to_email=rec["email"],
            user_id=rec["user_id"],
            full_name=rec["full_name"],
            subject=subject,
            campaign_id=str(cid),
            category="campaign",
            check_suppression=True,
            idempotency_key=f"campaign-{cid}-{rec['email']}",
            variables={
                "FIRST_NAME": extract_first_name(rec["full_name"]),
                "WEBSITE_URL": site_url,
                "DASHBOARD_URL": f"{site_url}/portal",
                "CAMPAIGN_TITLE": campaign_title,
                "CAMPAIGN_DESCRIPTION": campaign_desc,
                "CAMPAIGN_URL": campaign_url,
                "BUTTON_TEXT": button_text,
                "BANNER_URL": banner_url,
            },
        )
        if res.get("ok"):
            sent_count += 1
        elif res.get("status") == "duplicate":
            dup_count += 1
        elif res.get("status") == "skipped":
            unsub_count += 1
        else:
            failed_count += 1

        if per_email_sleep and (idx + 1) % batch_size == 0:
            await asyncio.sleep(per_email_sleep)

    done_now = utc_now()
    if sent_count > 0 and failed_count == 0:
        final_status = "sent"
    elif sent_count > 0 and failed_count > 0:
        final_status = "partial_failed"
    elif len(recipients) == 0:
        final_status = "sent"
    else:
        final_status = "failed"

    updated_stats = {
        "targeted": stats["targeted"],
        "eligible": stats["eligible"],
        "skipped_unsubscribed": unsub_count,
        "skipped_no_consent": stats["skipped_no_consent"],
        "skipped_duplicate": dup_count,
        "sent": sent_count,
        "failed": failed_count,
        "delivered": 0,
        "bounced": 0,
        "opened": 0,
        "clicked": 0,
    }
    await db.email_campaigns.update_one(
        {"_id": cid},
        {
            "$set": {
                "status": final_status,
                "sent_at": done_now if sent_count > 0 else None,
                "completed_at": done_now,
                "stats": updated_stats,
                "last_error": None if failed_count == 0 else f"{failed_count} delivery failure(s).",
                "updated_at": done_now,
            }
        },
    )
    return {"ok": final_status in {"sent", "partial_failed"}, "status": final_status, "stats": updated_stats}


async def run_due_email_jobs(db: Any, *, max_jobs: int = 50, now_override: datetime | None = None) -> dict[str, Any]:
    """
    Process pending scheduled email jobs (Day 3, Day 7 follow-ups, and scheduled campaigns)
    with lease-based locking so overlapping cron invocations never send duplicates.
    """
    now = _ensure_aware(now_override) or utc_now()
    lease_until = now + timedelta(minutes=5)
    settings = get_settings()
    site_url = settings.public_site_url.rstrip("/")

    pending_jobs = await db.email_jobs.find({"status": "pending"}).sort("scheduled_for", 1).to_list(length=200)
    summary = {"checked": len(pending_jobs), "processed": 0, "sent": 0, "skipped": 0, "cancelled": 0, "failed": 0}

    for job in pending_jobs:
        if summary["processed"] >= max_jobs:
            break
        due_at = _ensure_aware(job.get("scheduled_for"))
        if due_at and due_at > now:
            continue
        locked = _ensure_aware(job.get("locked_until"))
        if locked and locked > now:
            continue

        job_id = job["_id"]
        attempts = int(job.get("attempts", 0)) + 1
        max_attempts = int(job.get("max_attempts", 3))
        await db.email_jobs.update_one(
            {"_id": job_id},
            {"$set": {"status": "processing", "attempts": attempts, "locked_until": lease_until, "updated_at": now}},
        )
        summary["processed"] += 1

        try:
            job_type = str(job.get("job_type") or "")
            if job_type in {"followup_01", "followup_02"}:
                uid = str(job.get("user_id") or "")
                user_doc = await db.users.find_one({"_id": parse_object_id(uid, "user")}) if uid else None
                if not user_doc or not user_doc.get("is_active", True) or not user_doc.get("email_verified", False):
                    await db.email_jobs.update_one(
                        {"_id": job_id},
                        {"$set": {"status": "skipped", "last_error": "Account inactive or unverified.", "processed_at": now, "locked_until": None, "updated_at": now}},
                    )
                    summary["skipped"] += 1
                    continue

                email = str(user_doc.get("email", "")).strip().lower()
                prefs = user_doc.get("notification_preferences") if isinstance(user_doc.get("notification_preferences"), dict) else {}
                sup = await is_email_suppressed(db, email)
                if (
                    sup
                    or user_doc.get("marketing_unsubscribed", False)
                    or user_doc.get("followup_cancelled", False)
                    or prefs.get("product_updates") is False
                ):
                    await db.email_jobs.update_one(
                        {"_id": job_id},
                        {"$set": {"status": "cancelled", "last_error": "Unsubscribed or follow-ups opted out.", "processed_at": now, "locked_until": None, "updated_at": now}},
                    )
                    summary["cancelled"] += 1
                    continue

                sent_flag = "followup_01_sent" if job_type == "followup_01" else "followup_02_sent"
                if user_doc.get(sent_flag, False):
                    await db.email_jobs.update_one(
                        {"_id": job_id},
                        {"$set": {"status": "skipped", "last_error": "Already sent.", "processed_at": now, "locked_until": None, "updated_at": now}},
                    )
                    summary["skipped"] += 1
                    continue

                template_name = "hy-followup-01" if job_type == "followup_01" else "hy-followup-02"
                campaign_url = f"{site_url}/" if job_type == "followup_01" else f"{site_url}/services"
                res = await send_templated_email(
                    db,
                    template_name=template_name,
                    to_email=email,
                    user_id=uid,
                    full_name=str(user_doc.get("full_name", "")),
                    category="followup",
                    check_suppression=True,
                    idempotency_key=f"{job_type}-{uid}",
                    variables={
                        "FIRST_NAME": extract_first_name(str(user_doc.get("full_name", ""))),
                        "WEBSITE_URL": site_url,
                        "DASHBOARD_URL": f"{site_url}/portal",
                        "CAMPAIGN_URL": campaign_url,
                    },
                )
                if res.get("ok") or res.get("status") == "duplicate":
                    sent_at_field = "followup_01_sent_at" if job_type == "followup_01" else "followup_02_sent_at"
                    await db.users.update_one(
                        {"_id": user_doc["_id"]},
                        {"$set": {sent_flag: True, sent_at_field: now, "updated_at": now}},
                    )
                    await db.email_jobs.update_one(
                        {"_id": job_id},
                        {"$set": {"status": "completed", "processed_at": now, "locked_until": None, "last_error": None, "updated_at": now}},
                    )
                    summary["sent"] += 1
                elif res.get("status") == "skipped":
                    await db.email_jobs.update_one(
                        {"_id": job_id},
                        {"$set": {"status": "cancelled", "last_error": res.get("error"), "processed_at": now, "locked_until": None, "updated_at": now}},
                    )
                    summary["cancelled"] += 1
                else:
                    raise RuntimeError(str(res.get("error") or "Follow-up send failed"))

            elif job_type == "campaign_send":
                cid = str(job.get("campaign_id") or "")
                res = await execute_campaign(db, campaign_id=cid, actor_email="scheduler", bypass_confirmation=True)
                await db.email_jobs.update_one(
                    {"_id": job_id},
                    {
                        "$set": {
                            "status": "completed" if res.get("ok") else "failed",
                            "last_error": res.get("error"),
                            "processed_at": now,
                            "locked_until": None,
                            "updated_at": now,
                        }
                    },
                )
                if res.get("ok"):
                    summary["sent"] += 1
                else:
                    summary["failed"] += 1
            else:
                await db.email_jobs.update_one(
                    {"_id": job_id},
                    {"$set": {"status": "skipped", "last_error": f"Unknown job_type: {job_type}", "processed_at": now, "locked_until": None, "updated_at": now}},
                )
                summary["skipped"] += 1

        except Exception as exc:
            next_status = "failed" if attempts >= max_attempts else "pending"
            retry_at = now + timedelta(minutes=min(60, 5 * attempts))
            await db.email_jobs.update_one(
                {"_id": job_id},
                {
                    "$set": {
                        "status": next_status,
                        "scheduled_for": retry_at if next_status == "pending" else job.get("scheduled_for"),
                        "locked_until": None,
                        "last_error": str(exc)[:400],
                        "updated_at": now,
                    }
                },
            )
            summary["failed"] += 1
            logger.warning("Email job %s failed (attempt %d/%d): %s", job_id, attempts, max_attempts, exc)

    return summary


_DELIVERY_STATUS_MAP = {
    "email.sent": "sent",
    "email.delivered": "delivered",
    "email.delivery_delayed": "delivery_delayed",
    "email.opened": "opened",
    "email.clicked": "clicked",
    "email.bounced": "bounced",
    "email.complained": "complained",
    "email.failed": "failed",
}


async def handle_resend_webhook_event(
    db: Any,
    *,
    raw_body: bytes,
    headers: dict[str, str],
) -> dict[str, Any]:
    """
    Verify Svix signature on Resend webhook, persist event idempotently, update email_logs
    delivery status + campaign stats, and auto-suppress hard bounces / complaints.
    """
    settings = get_settings()
    ok, reason = verify_resend_webhook_signature(
        raw_body=raw_body,
        headers=headers,
        secret=settings.resend_webhook_secret,
        tolerance_seconds=settings.email_webhook_tolerance_seconds,
    )
    if not ok:
        raise PermissionError(reason)

    try:
        event = json.loads(raw_body.decode("utf-8"))
    except ValueError as exc:
        raise ValueError("Invalid JSON webhook payload.") from exc

    svix_id = (headers.get("svix-id") or headers.get("SVIX-ID") or "").strip()
    if not svix_id:
        for k, v in headers.items():
            if k.lower() == "svix-id":
                svix_id = v.strip()
                break
    event_type = str(event.get("type") or "").strip().lower()
    data = event.get("data") if isinstance(event.get("data"), dict) else {}
    resend_email_id = str(data.get("email_id") or data.get("id") or "").strip() or None
    now = utc_now()

    webhook_doc_id = _hash_key(f"resend:{svix_id}") if svix_id else _hash_key(f"resend:{event_type}:{resend_email_id}:{time.time_ns()}")
    inserted = await try_insert_unique(
        db.email_webhook_events,
        {
            "_id": webhook_doc_id,
            "provider": "resend",
            "svix_id": svix_id,
            "event_type": event_type,
            "resend_email_id": resend_email_id,
            "received_at": now,
        },
    )
    if not inserted:
        return {"ok": True, "duplicate": True, "event_type": event_type}

    new_delivery_status = _DELIVERY_STATUS_MAP.get(event_type)
    recipient_emails = data.get("to") if isinstance(data.get("to"), list) else []
    primary_email = str(recipient_emails[0]).strip().lower() if recipient_emails else str(data.get("email") or "").strip().lower()

    updated_log = None
    if resend_email_id and new_delivery_status:
        log_doc = await db.email_logs.find_one({"resend_email_id": resend_email_id})
        if log_doc:
            events = list(log_doc.get("events") or [])
            events.append(
                {
                    "type": event_type,
                    "at": now.isoformat(),
                    "reason": str((data.get("bounce") or {}).get("message") or "")[:200] if isinstance(data.get("bounce"), dict) else "",
                }
            )
            update_fields: dict[str, Any] = {
                "delivery_status": new_delivery_status,
                "events": events[-30:],
                "updated_at": now,
            }
            if new_delivery_status in {"bounced", "failed", "complained"}:
                update_fields["status"] = "failed"
                if isinstance(data.get("bounce"), dict) and data["bounce"].get("message"):
                    update_fields["error_message"] = str(data["bounce"]["message"])[:400]
            await db.email_logs.update_one({"_id": log_doc["_id"]}, {"$set": update_fields})
            updated_log = log_doc

            campaign_id = log_doc.get("campaign_id")
            if campaign_id:
                try:
                    cid = parse_object_id(str(campaign_id), "campaign")
                    camp = await db.email_campaigns.find_one({"_id": cid})
                    if camp:
                        stats = dict(camp.get("stats") or {})
                        stat_key = {
                            "delivered": "delivered",
                            "bounced": "bounced",
                            "opened": "opened",
                            "clicked": "clicked",
                        }.get(new_delivery_status)
                        if stat_key:
                            stats[stat_key] = int(stats.get(stat_key, 0)) + 1
                            await db.email_campaigns.update_one({"_id": cid}, {"$set": {"stats": stats, "updated_at": now}})
                except Exception:
                    pass

    # Auto-suppress hard bounces and spam complaints & cancel pending follow-ups
    if event_type in {"email.bounced", "email.complained"} and is_valid_email_address(primary_email):
        reason = "complaint" if event_type == "email.complained" else "hard_bounce"
        await add_suppression(db, email=primary_email, reason=reason, source="resend_webhook")
        await cancel_pending_followups(db, email=primary_email, reason=reason)

    return {
        "ok": True,
        "duplicate": False,
        "event_type": event_type,
        "resend_email_id": resend_email_id,
        "log_updated": bool(updated_log),
    }
