from __future__ import annotations

import hmac
from datetime import datetime, timezone
from typing import Any
from urllib.parse import parse_qs

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status

from app.core.config import get_settings
from app.core.deps import (
    AuthenticatedUser,
    get_optional_user,
    get_request_meta,
    require_permission,
)
from app.core.rate_limit import rate_limit_dependency
from app.core.security import utc_now
from app.db.mongo import get_db
from app.db.utils import build_pagination_meta, parse_object_id, safe_regex, serialize_doc, serialize_list
from app.schemas.common import (
    EmailCampaignCreateRequest,
    EmailCampaignScheduleRequest,
    EmailCampaignSendConfirmRequest,
    EmailCampaignUpdateRequest,
    EmailTemplatePreviewRequest,
    EmailTestSendRequest,
    ResendAudienceSyncRequest,
)
from app.services.audit import write_audit_log
from app.services.email_automation import (
    build_unsubscribe_url,
    count_emails_sent_today,
    execute_campaign,
    handle_resend_webhook_event,
    has_explicit_marketing_consent,
    process_unsubscribe,
    resolve_campaign_recipients,
    run_due_email_jobs,
    send_templated_email,
    sync_consented_contacts_to_resend,
    try_insert_unique,
    verify_unsubscribe_token,
)
from app.services.email_templates import (
    EMAIL_TEMPLATES,
    get_template_spec,
    list_templates_metadata,
    render_local_template,
    sanitize_header_text,
    validate_safe_url,
)
from app.services.resend_client import ResendClient

router = APIRouter(prefix="/api/v1", tags=["Email Automation & Campaigns"])

campaign_send_limiter = rate_limit_dependency(
    "email_campaign_send",
    lambda: get_settings().email_campaign_rate_limit_requests,
    lambda: get_settings().email_campaign_rate_limit_window_seconds,
)

test_send_limiter = rate_limit_dependency(
    "email_test_send",
    lambda: get_settings().email_test_rate_limit_requests,
    lambda: get_settings().email_test_rate_limit_window_seconds,
)


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _validate_campaign_urls_and_text(data: dict[str, Any]) -> dict[str, Any]:
    cleaned = dict(data)
    for text_field, max_len in (("name", 120), ("subject", 180), ("campaign_title", 160), ("button_text", 60)):
        if text_field in cleaned and cleaned[text_field] is not None:
            cleaned[text_field] = sanitize_header_text(str(cleaned[text_field]), max_length=max_len)
    if "banner_url" in cleaned and cleaned["banner_url"] is not None:
        try:
            cleaned["banner_url"] = validate_safe_url(str(cleaned["banner_url"]), allow_empty=True, allow_relative=True)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invalid banner URL: {exc}")
    if "campaign_url" in cleaned and cleaned["campaign_url"] is not None:
        try:
            cleaned["campaign_url"] = validate_safe_url(str(cleaned["campaign_url"]), allow_empty=False, allow_relative=True)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invalid campaign destination URL: {exc}")
    if "manual_emails" in cleaned and cleaned["manual_emails"] is not None:
        cleaned["manual_emails"] = sorted({str(e).strip().lower() for e in cleaned["manual_emails"]})
    if "selected_user_ids" in cleaned and cleaned["selected_user_ids"] is not None:
        cleaned["selected_user_ids"] = sorted({str(uid).strip() for uid in cleaned["selected_user_ids"] if str(uid).strip()})
    return cleaned


def _require_confirmation(confirm: bool, phrase: str) -> None:
    if not confirm or (phrase or "").strip().upper() != "SEND":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bulk campaign action requires confirm=true and confirmation_phrase='SEND'.",
        )


# -------------------- OVERVIEW, TEMPLATES & AUDIENCES --------------------


@router.get("/emails/overview")
async def get_email_overview(
    _: AuthenticatedUser = Depends(require_permission("emails:read")),
) -> dict[str, object]:
    db = get_db()
    settings = get_settings()

    total_sent = await db.email_logs.count_documents({"status": "sent"})
    total_failed = await db.email_logs.count_documents({"status": "failed"})
    total_delivered = await db.email_logs.count_documents({"delivery_status": "delivered"})
    total_bounced = await db.email_logs.count_documents({"delivery_status": "bounced"})
    total_opened = await db.email_logs.count_documents({"delivery_status": "opened"})
    total_clicked = await db.email_logs.count_documents({"delivery_status": "clicked"})
    total_campaigns = await db.email_campaigns.count_documents({})
    scheduled_campaigns = await db.email_campaigns.count_documents({"status": "scheduled"})
    pending_jobs = await db.email_jobs.count_documents({"status": "pending"})
    suppressed_count = await db.email_suppression_list.count_documents({})
    sent_today = await count_emails_sent_today(db, category="campaign")

    all_active_users = await db.users.find({"is_active": True}).to_list(length=1000)
    consented_count = sum(1 for u in all_active_users if has_explicit_marketing_consent(u))
    verified_count = sum(1 for u in all_active_users if u.get("email_verified", False))

    templates = list_templates_metadata()
    configured_templates = sum(1 for t in templates if t["resend_configured"])

    return {
        "metrics": {
            "total_sent": total_sent,
            "total_failed": total_failed,
            "total_delivered": total_delivered,
            "total_bounced": total_bounced,
            "total_opened": total_opened,
            "total_clicked": total_clicked,
            "total_campaigns": total_campaigns,
            "scheduled_campaigns": scheduled_campaigns,
            "pending_jobs": pending_jobs,
            "suppressed_contacts": suppressed_count,
            "consented_contacts": consented_count,
            "verified_users": verified_count,
            "campaign_sent_today": sent_today,
            "campaign_daily_limit": settings.email_campaign_daily_limit,
            "campaign_max_recipients": settings.email_campaign_max_recipients,
        },
        "provider": {
            "email_provider": settings.email_provider,
            "resend_configured": bool(settings.resend_api_key),
            "resend_webhook_configured": bool(settings.resend_webhook_secret),
            "resend_audience_id": settings.resend_audience_id or None,
            "cron_secret_configured": bool(settings.email_cron_secret),
            "scheduler_loop_enabled": settings.enable_email_scheduler_loop,
            "templates_total": len(templates),
            "templates_configured": configured_templates,
        },
        "templates": templates,
    }


@router.get("/emails/templates")
async def list_email_templates(
    _: AuthenticatedUser = Depends(require_permission("emails:read")),
) -> dict[str, object]:
    return {"items": list_templates_metadata()}


@router.post("/emails/templates/preview")
async def preview_email_template(
    payload: EmailTemplatePreviewRequest,
    _: AuthenticatedUser = Depends(require_permission("emails:read")),
) -> dict[str, object]:
    settings = get_settings()
    site_url = settings.public_site_url.rstrip("/")
    try:
        banner_url = validate_safe_url(payload.banner_url, allow_empty=True, allow_relative=True)
        campaign_url = validate_safe_url(payload.campaign_url, allow_empty=False, allow_relative=True)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    spec = get_template_spec(payload.template_name)
    subject, html_body, text_body = render_local_template(
        payload.template_name,
        subject=payload.subject or spec.default_subject,
        variables={
            "FIRST_NAME": payload.first_name,
            "WEBSITE_URL": site_url,
            "DASHBOARD_URL": f"{site_url}/portal",
            "CAMPAIGN_TITLE": payload.campaign_title or spec.default_values.get("CAMPAIGN_TITLE", ""),
            "CAMPAIGN_DESCRIPTION": payload.campaign_description or spec.default_values.get("CAMPAIGN_DESCRIPTION", ""),
            "BANNER_URL": banner_url,
            "CAMPAIGN_URL": campaign_url,
            "BUTTON_TEXT": payload.button_text or spec.default_values.get("BUTTON_TEXT", "LEARN MORE"),
            "UNSUBSCRIBE_URL": f"{site_url}/unsubscribe?token=preview-example-token",
        },
    )
    return {"template_name": spec.name, "subject": subject, "html": html_body, "text": text_body}


@router.get("/emails/audiences")
async def list_resend_audiences(
    _: AuthenticatedUser = Depends(require_permission("emails:read")),
) -> dict[str, object]:
    db = get_db()
    settings = get_settings()
    active_users = await db.users.find({"is_active": True}).to_list(length=1000)
    consented_count = sum(1 for u in active_users if has_explicit_marketing_consent(u))
    suppressed_count = await db.email_suppression_list.count_documents({})

    remote_segments: list[dict[str, Any]] = []
    remote_error: str | None = None
    if settings.resend_api_key:
        client = ResendClient(settings.resend_api_key)
        res = await client.list_audiences()
        if res.ok and res.data:
            raw_list = res.data.get("data") or []
            if isinstance(raw_list, list):
                remote_segments = [
                    {"id": str(s.get("id", "")), "name": str(s.get("name", "")), "created_at": s.get("created_at")}
                    for s in raw_list
                    if isinstance(s, dict)
                ]
        else:
            remote_error = res.error

    return {
        "default_audience_id": settings.resend_audience_id or None,
        "consented_contacts": consented_count,
        "suppressed_contacts": suppressed_count,
        "segments": remote_segments,
        "remote_error": remote_error,
    }


@router.post("/emails/audiences/sync")
async def sync_resend_audience(
    payload: ResendAudienceSyncRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("emails:write")),
) -> dict[str, object]:
    db = get_db()
    result = await sync_consented_contacts_to_resend(db, segment_id=payload.segment_id or None)
    await write_audit_log(
        db,
        action="email.audience_sync",
        resource_type="email_audience",
        resource_id=str(result.get("segment_id") or "global"),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Synced {result.get('synced', 0)} consented contact(s) to Resend (skipped={result.get('skipped', 0)}, failed={result.get('failed', 0)}).",
        **get_request_meta(request),
    )
    return result


# -------------------- CAMPAIGNS --------------------


@router.get("/emails/campaigns")
async def list_campaigns(
    status_filter: str = Query(default="", alias="status"),
    q: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: AuthenticatedUser = Depends(require_permission("emails:read")),
) -> dict[str, object]:
    db = get_db()
    query: dict[str, Any] = {}
    if status_filter:
        query["status"] = status_filter
    if q:
        rx = safe_regex(q)
        query["$or"] = [{"name": rx}, {"subject": rx}, {"campaign_title": rx}]
    total = await db.email_campaigns.count_documents(query)
    docs = (
        await db.email_campaigns.find(query)
        .sort("created_at", -1)
        .skip((page - 1) * page_size)
        .limit(page_size)
        .to_list(length=page_size)
    )
    return {"items": serialize_list(docs), "meta": build_pagination_meta(total, page, page_size)}


@router.post("/emails/campaigns", status_code=status.HTTP_201_CREATED)
async def create_campaign(
    payload: EmailCampaignCreateRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("emails:write")),
) -> dict[str, object]:
    db = get_db()
    if payload.template_name not in EMAIL_TEMPLATES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unsupported template name.")
    cleaned = _validate_campaign_urls_and_text(payload.model_dump())
    now = utc_now()
    doc: dict[str, Any] = {
        **cleaned,
        "status": "draft",
        "scheduled_at": None,
        "sent_at": None,
        "started_at": None,
        "completed_at": None,
        "confirmation_required": True,
        "confirmed_at": None,
        "confirmed_by": None,
        "resend_broadcast_id": None,
        "last_error": None,
        "stats": {
            "targeted": 0,
            "eligible": 0,
            "skipped_unsubscribed": 0,
            "skipped_no_consent": 0,
            "skipped_duplicate": 0,
            "sent": 0,
            "delivered": 0,
            "bounced": 0,
            "opened": 0,
            "clicked": 0,
            "failed": 0,
        },
        "created_by_id": actor.id,
        "created_by_email": actor.email,
        "created_at": now,
        "updated_at": now,
    }
    res = await db.email_campaigns.insert_one(doc)
    doc["_id"] = res.inserted_id
    await write_audit_log(
        db,
        action="email.campaign_create",
        resource_type="email_campaign",
        resource_id=str(res.inserted_id),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Created email campaign '{doc['name']}' using {doc['template_name']}",
        **get_request_meta(request),
    )
    return serialize_doc(doc) or {}


@router.get("/emails/campaigns/{campaign_id}")
async def get_campaign(
    campaign_id: str,
    _: AuthenticatedUser = Depends(require_permission("emails:read")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(campaign_id, "campaign")
    doc = await db.email_campaigns.find_one({"_id": oid})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Campaign not found.")
    out = serialize_doc(doc) or {}
    _, recipient_preview = await resolve_campaign_recipients(db, doc)
    out["recipient_preview"] = recipient_preview
    return out


@router.patch("/emails/campaigns/{campaign_id}")
async def update_campaign(
    campaign_id: str,
    payload: EmailCampaignUpdateRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("emails:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(campaign_id, "campaign")
    existing = await db.email_campaigns.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Campaign not found.")
    if existing.get("status") in {"sending", "sent"}:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Sent or active campaigns cannot be edited.")

    raw_updates = payload.model_dump(exclude_none=True)
    if not raw_updates:
        return serialize_doc(existing) or {}
    updates = _validate_campaign_urls_and_text(raw_updates)
    updates["updated_at"] = utc_now()
    # Any edit invalidates previous confirmation so admin must re-confirm before bulk sending
    updates["confirmed_at"] = None
    updates["confirmed_by"] = None
    await db.email_campaigns.update_one({"_id": oid}, {"$set": updates})
    updated = await db.email_campaigns.find_one({"_id": oid})
    await write_audit_log(
        db,
        action="email.campaign_update",
        resource_type="email_campaign",
        resource_id=campaign_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Updated email campaign '{existing.get('name', campaign_id)}'",
        **get_request_meta(request),
    )
    return serialize_doc(updated) or {}


@router.delete("/emails/campaigns/{campaign_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_campaign(
    campaign_id: str,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("emails:write")),
) -> None:
    db = get_db()
    oid = parse_object_id(campaign_id, "campaign")
    existing = await db.email_campaigns.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Campaign not found.")
    if existing.get("status") in {"sending", "sent", "partial_failed"}:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot delete campaign history after sending. Cancel scheduled campaigns instead.")
    await db.email_jobs.update_many(
        {"campaign_id": str(oid), "status": "pending"},
        {"$set": {"status": "cancelled", "last_error": "Campaign deleted", "updated_at": utc_now()}},
    )
    await db.email_campaigns.delete_one({"_id": oid})
    await write_audit_log(
        db,
        action="email.campaign_delete",
        resource_type="email_campaign",
        resource_id=campaign_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Deleted draft campaign '{existing.get('name', campaign_id)}'",
        **get_request_meta(request),
    )


@router.post("/emails/campaigns/{campaign_id}/preview")
async def preview_campaign(
    campaign_id: str,
    _: AuthenticatedUser = Depends(require_permission("emails:read")),
) -> dict[str, object]:
    db = get_db()
    settings = get_settings()
    site_url = settings.public_site_url.rstrip("/")
    oid = parse_object_id(campaign_id, "campaign")
    campaign = await db.email_campaigns.find_one({"_id": oid})
    if not campaign:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Campaign not found.")

    desc = str(campaign.get("campaign_description") or "")
    if campaign.get("custom_html_note"):
        desc = (desc + "\n\n" + str(campaign["custom_html_note"])).strip()

    subject, html_body, text_body = render_local_template(
        str(campaign.get("template_name") or "hy-promotion"),
        subject=str(campaign.get("subject") or ""),
        variables={
            "FIRST_NAME": "Aarav",
            "WEBSITE_URL": site_url,
            "DASHBOARD_URL": f"{site_url}/portal",
            "CAMPAIGN_TITLE": str(campaign.get("campaign_title") or ""),
            "CAMPAIGN_DESCRIPTION": desc,
            "BANNER_URL": str(campaign.get("banner_url") or ""),
            "CAMPAIGN_URL": str(campaign.get("campaign_url") or f"{site_url}/"),
            "BUTTON_TEXT": str(campaign.get("button_text") or "LEARN MORE"),
            "UNSUBSCRIBE_URL": f"{site_url}/unsubscribe?token=preview-example-token",
        },
    )
    _, recipient_preview = await resolve_campaign_recipients(db, campaign)
    return {"subject": subject, "html": html_body, "text": text_body, "recipient_preview": recipient_preview}


@router.post("/emails/campaigns/{campaign_id}/test-send", dependencies=[Depends(test_send_limiter)])
async def send_campaign_test_email(
    campaign_id: str,
    payload: EmailTestSendRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("emails:write")),
) -> dict[str, object]:
    db = get_db()
    settings = get_settings()
    site_url = settings.public_site_url.rstrip("/")
    oid = parse_object_id(campaign_id, "campaign")
    campaign = await db.email_campaigns.find_one({"_id": oid})
    if not campaign:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Campaign not found.")

    desc = str(campaign.get("campaign_description") or "")
    if campaign.get("custom_html_note"):
        desc = (desc + "\n\n" + str(campaign["custom_html_note"])).strip()

    res = await send_templated_email(
        db,
        template_name=str(campaign.get("template_name") or "hy-promotion"),
        to_email=str(payload.to_email).lower().strip(),
        user_id=actor.id,
        full_name=payload.first_name,
        subject=f"[TEST] {campaign.get('subject') or ''}",
        campaign_id=str(oid),
        category="test",
        check_suppression=False,
        variables={
            "FIRST_NAME": payload.first_name,
            "WEBSITE_URL": site_url,
            "DASHBOARD_URL": f"{site_url}/portal",
            "CAMPAIGN_TITLE": str(campaign.get("campaign_title") or ""),
            "CAMPAIGN_DESCRIPTION": desc,
            "BANNER_URL": str(campaign.get("banner_url") or ""),
            "CAMPAIGN_URL": str(campaign.get("campaign_url") or f"{site_url}/"),
            "BUTTON_TEXT": str(campaign.get("button_text") or "LEARN MORE"),
            "UNSUBSCRIBE_URL": build_unsubscribe_url(email=str(payload.to_email).lower().strip(), user_id=actor.id),
        },
    )
    await write_audit_log(
        db,
        action="email.campaign_test_send",
        resource_type="email_campaign",
        resource_id=str(oid),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Sent test email for '{campaign.get('name')}' to {payload.to_email} (ok={res.get('ok')})",
        **get_request_meta(request),
    )
    if not res.get("ok"):
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(res.get("error") or "Failed sending test email."),
        )
    return res


@router.post("/emails/campaigns/{campaign_id}/schedule")
async def schedule_campaign(
    campaign_id: str,
    payload: EmailCampaignScheduleRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("emails:write")),
) -> dict[str, object]:
    _require_confirmation(payload.confirm, payload.confirmation_phrase)
    db = get_db()
    oid = parse_object_id(campaign_id, "campaign")
    campaign = await db.email_campaigns.find_one({"_id": oid})
    if not campaign:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Campaign not found.")
    if campaign.get("status") in {"sending", "sent"}:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Campaign has already been sent.")

    when = _ensure_utc(payload.scheduled_at)
    now = utc_now()
    if when <= now:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Scheduled time must be in the future (UTC).")

    await db.email_campaigns.update_one(
        {"_id": oid},
        {
            "$set": {
                "status": "scheduled",
                "scheduled_at": when,
                "confirmed_at": now,
                "confirmed_by": actor.email,
                "updated_at": now,
            }
        },
    )

    job_id = f"campaign__{oid}"
    existing_job = await db.email_jobs.find_one({"_id": job_id})
    if existing_job:
        await db.email_jobs.update_one(
            {"_id": job_id},
            {
                "$set": {
                    "scheduled_for": when,
                    "status": "pending",
                    "attempts": 0,
                    "locked_until": None,
                    "last_error": None,
                    "updated_at": now,
                }
            },
        )
    else:
        await try_insert_unique(
            db.email_jobs,
            {
                "_id": job_id,
                "job_key": f"campaign:{oid}",
                "job_type": "campaign_send",
                "user_id": None,
                "campaign_id": str(oid),
                "scheduled_for": when,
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

    await write_audit_log(
        db,
        action="email.campaign_schedule",
        resource_type="email_campaign",
        resource_id=str(oid),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Scheduled campaign '{campaign.get('name')}' for {when.isoformat()}",
        **get_request_meta(request),
    )
    updated = await db.email_campaigns.find_one({"_id": oid})
    return serialize_doc(updated) or {}


@router.post("/emails/campaigns/{campaign_id}/send", dependencies=[Depends(campaign_send_limiter)])
async def send_campaign_now(
    campaign_id: str,
    payload: EmailCampaignSendConfirmRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("emails:write")),
) -> dict[str, object]:
    _require_confirmation(payload.confirm, payload.confirmation_phrase)
    db = get_db()
    oid = parse_object_id(campaign_id, "campaign")
    campaign = await db.email_campaigns.find_one({"_id": oid})
    if not campaign:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Campaign not found.")
    if campaign.get("status") in {"sending", "sent", "cancelled"}:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Campaign cannot be sent while in status '{campaign.get('status')}'.")

    now = utc_now()
    await db.email_campaigns.update_one(
        {"_id": oid},
        {"$set": {"confirmed_at": now, "confirmed_by": actor.email, "updated_at": now}},
    )
    # Cancel any pending scheduled job so cron won't re-send
    await db.email_jobs.update_many(
        {"campaign_id": str(oid), "status": "pending"},
        {"$set": {"status": "cancelled", "last_error": "Sent manually on demand", "updated_at": now}},
    )

    try:
        result = await execute_campaign(db, campaign_id=str(oid), actor_email=actor.email)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    await write_audit_log(
        db,
        action="email.campaign_send",
        resource_type="email_campaign",
        resource_id=str(oid),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Executed campaign '{campaign.get('name')}' (status={result.get('status')})",
        metadata={"stats": result.get("stats")},
        **get_request_meta(request),
    )
    updated = await db.email_campaigns.find_one({"_id": oid})
    return {"result": result, "campaign": serialize_doc(updated)}


@router.post("/emails/campaigns/{campaign_id}/cancel")
async def cancel_campaign(
    campaign_id: str,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("emails:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(campaign_id, "campaign")
    campaign = await db.email_campaigns.find_one({"_id": oid})
    if not campaign:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Campaign not found.")
    if campaign.get("status") in {"sent", "sending"}:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot cancel a campaign that is already sending or sent.")
    now = utc_now()
    await db.email_campaigns.update_one(
        {"_id": oid},
        {"$set": {"status": "cancelled", "updated_at": now}},
    )
    await db.email_jobs.update_many(
        {"campaign_id": str(oid), "status": "pending"},
        {"$set": {"status": "cancelled", "last_error": "Cancelled by admin", "processed_at": now, "updated_at": now}},
    )
    await write_audit_log(
        db,
        action="email.campaign_cancel",
        resource_type="email_campaign",
        resource_id=str(oid),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Cancelled campaign '{campaign.get('name')}'",
        **get_request_meta(request),
    )
    return serialize_doc(await db.email_campaigns.find_one({"_id": oid})) or {}


@router.get("/emails/campaigns/{campaign_id}/logs")
async def list_campaign_logs(
    campaign_id: str,
    status_filter: str = Query(default="", alias="status"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=30, ge=1, le=100),
    _: AuthenticatedUser = Depends(require_permission("emails:read")),
) -> dict[str, object]:
    db = get_db()
    query: dict[str, Any] = {"campaign_id": str(parse_object_id(campaign_id, "campaign"))}
    if status_filter:
        query["status"] = status_filter
    total = await db.email_logs.count_documents(query)
    docs = (
        await db.email_logs.find(query)
        .sort("created_at", -1)
        .skip((page - 1) * page_size)
        .limit(page_size)
        .to_list(length=page_size)
    )
    return {"items": serialize_list(docs), "meta": build_pagination_meta(total, page, page_size)}


# -------------------- LOGS, JOBS, SUPPRESSIONS & CRON --------------------


@router.get("/emails/logs")
async def list_email_logs(
    status_filter: str = Query(default="", alias="status"),
    delivery_status: str = Query(default=""),
    template_name: str = Query(default=""),
    campaign_id: str = Query(default=""),
    q: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=30, ge=1, le=100),
    _: AuthenticatedUser = Depends(require_permission("emails:read")),
) -> dict[str, object]:
    db = get_db()
    query: dict[str, Any] = {}
    if status_filter:
        query["status"] = status_filter
    if delivery_status:
        query["delivery_status"] = delivery_status
    if template_name:
        query["template_name"] = template_name
    if campaign_id:
        query["campaign_id"] = campaign_id
    if q:
        rx = safe_regex(q)
        query["$or"] = [{"email": rx}, {"subject": rx}, {"resend_email_id": rx}, {"error_message": rx}]
    total = await db.email_logs.count_documents(query)
    docs = (
        await db.email_logs.find(query)
        .sort("created_at", -1)
        .skip((page - 1) * page_size)
        .limit(page_size)
        .to_list(length=page_size)
    )
    return {"items": serialize_list(docs), "meta": build_pagination_meta(total, page, page_size)}


@router.get("/emails/jobs")
async def list_email_jobs(
    status_filter: str = Query(default="", alias="status"),
    job_type: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=30, ge=1, le=100),
    _: AuthenticatedUser = Depends(require_permission("emails:read")),
) -> dict[str, object]:
    db = get_db()
    query: dict[str, Any] = {}
    if status_filter:
        query["status"] = status_filter
    if job_type:
        query["job_type"] = job_type
    total = await db.email_jobs.count_documents(query)
    docs = (
        await db.email_jobs.find(query)
        .sort("scheduled_for", 1)
        .skip((page - 1) * page_size)
        .limit(page_size)
        .to_list(length=page_size)
    )
    return {"items": serialize_list(docs), "meta": build_pagination_meta(total, page, page_size)}


@router.get("/emails/suppressions")
async def list_suppressions(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=30, ge=1, le=100),
    _: AuthenticatedUser = Depends(require_permission("emails:read")),
) -> dict[str, object]:
    db = get_db()
    total = await db.email_suppression_list.count_documents({})
    docs = (
        await db.email_suppression_list.find({})
        .sort("updated_at", -1)
        .skip((page - 1) * page_size)
        .limit(page_size)
        .to_list(length=page_size)
    )
    return {"items": serialize_list(docs), "meta": build_pagination_meta(total, page, page_size)}


@router.post("/emails/cron/run")
async def trigger_email_scheduler(
    request: Request,
    max_jobs: int = Query(default=50, ge=1, le=200),
    user: AuthenticatedUser | None = Depends(get_optional_user),
) -> dict[str, object]:
    settings = get_settings()
    cron_header = (request.headers.get("x-cron-secret") or "").strip()
    cron_ok = bool(settings.email_cron_secret and cron_header and hmac.compare_digest(cron_header, settings.email_cron_secret))
    staff_ok = bool(user and user.is_staff and user.has_permission("emails:write"))
    if not cron_ok and not staff_ok:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Valid cron secret or emails:write permission required.")
    db = get_db()
    summary = await run_due_email_jobs(db, max_jobs=max_jobs)
    return {"ok": True, **summary}


# -------------------- PUBLIC UNSUBSCRIBE (ONE-CLICK + UI) --------------------


@router.get("/emails/unsubscribe")
async def get_unsubscribe_info(token: str = Query(default="", min_length=10)) -> dict[str, object]:
    payload = verify_unsubscribe_token(token)
    if not payload:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired unsubscribe link.")
    email = str(payload["e"]).strip().lower()
    # Mask email slightly in unauthenticated GET responses to reduce PII exposure
    local, domain = email.split("@", 1)
    masked = (local[:2] + "***" if len(local) > 2 else local[:1] + "***") + "@" + domain
    return {"valid": True, "email_masked": masked, "scope": payload.get("s", "marketing")}


@router.post("/emails/unsubscribe")
async def execute_unsubscribe(
    request: Request,
    token: str = Query(default=""),
) -> dict[str, object]:
    """
    Supports both JSON {"token": "..."} from the React /unsubscribe page AND
    RFC 8058 One-Click POST requests (application/x-www-form-urlencoded with ?token=...).
    """
    resolved_token = token.strip()
    source = "one_click_post" if resolved_token else "unsubscribe_link"
    if not resolved_token:
        content_type = (request.headers.get("content-type") or "").lower()
        raw = await request.body()
        if "application/json" in content_type:
            import json as _json

            try:
                body_obj = _json.loads(raw.decode("utf-8"))
                if isinstance(body_obj, dict):
                    resolved_token = str(body_obj.get("token") or "").strip()
            except ValueError:
                pass
        elif "application/x-www-form-urlencoded" in content_type:
            parsed = parse_qs(raw.decode("utf-8", errors="ignore"))
            resolved_token = (parsed.get("token") or [""])[0].strip()

    if not resolved_token:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Missing unsubscribe token.")

    db = get_db()
    try:
        return await process_unsubscribe(db, token=resolved_token, source=source)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


# -------------------- RESEND WEBHOOK (SVIX SIGNATURE VERIFIED) --------------------


@router.post("/webhooks/resend")
async def resend_webhook(request: Request, response: Response) -> dict[str, object]:
    raw_body = await request.body()
    headers = dict(request.headers.items())
    db = get_db()
    settings = get_settings()
    if not settings.resend_webhook_secret:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return {"ok": False, "detail": "RESEND_WEBHOOK_SECRET is not configured."}
    try:
        return await handle_resend_webhook_event(db, raw_body=raw_body, headers=headers)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
