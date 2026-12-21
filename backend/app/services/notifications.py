from __future__ import annotations

import asyncio
import html
import logging
import smtplib
from email.message import EmailMessage
from functools import lru_cache
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import httpx

from app.core.config import get_settings
from app.core.permissions import ADMIN_ROLES
from app.core.security import utc_now
from app.db.utils import parse_object_id

logger = logging.getLogger("hy_solution.notifications")

_TEMPLATE_DIR = Path(__file__).resolve().parents[1] / "templates" / "emails"


@lru_cache(maxsize=8)
def _load_template(filename: str) -> str:
    return (_TEMPLATE_DIR / filename).read_text(encoding="utf-8")


def _extract_first_name(full_name: str) -> str:
    parts = (full_name or "").strip().split()
    return parts[0] if parts else "there"


def _site_context() -> tuple[str, str, str]:
    settings = get_settings()
    site_url = settings.public_site_url.rstrip("/")
    site_domain = urlsplit(site_url).netloc or site_url
    year = str(utc_now().year)
    return site_url, site_domain, year


def _render_template(filename: str, replacements: dict[str, str]) -> str:
    rendered = _load_template(filename)
    for key, value in replacements.items():
        rendered = rendered.replace("{{ " + key + " }}", value)
    return rendered


def render_welcome_email(full_name: str) -> tuple[str, str, str]:
    first_name = _extract_first_name(full_name)
    site_url, site_domain, year = _site_context()

    subject = "Welcome to HY Solutions!"
    html_body = _render_template(
        "welcome.html",
        {
            "first_name": html.escape(first_name, quote=True),
            "site_url": html.escape(site_url, quote=True),
            "site_domain": html.escape(site_domain, quote=True),
            "year": html.escape(year, quote=True),
        },
    )
    text_body = (
        f"Welcome to HY Solutions, {first_name}!\n\n"
        "Thank you for registering with us. Your journey towards smarter digital solutions starts here.\n\n"
        "What We Offer:\n"
        "- Website Development\n"
        "- Mobile App Development\n"
        "- UI/UX & Graphic Design\n"
        "- Social Media Management\n"
        "- Photo & Video Editing\n"
        "- Creative Content Solutions\n\n"
        f"Explore HY Solutions: {site_url}/\n\n"
        "Team HY Solutions\n"
        "Let's Create. Innovate. Grow."
    )
    return subject, html_body, text_body


def render_password_reset_email(full_name: str, reset_url: str, expire_minutes: int) -> tuple[str, str, str]:
    first_name = _extract_first_name(full_name)
    site_url, site_domain, year = _site_context()
    subject = "Reset Your HY Solutions Password"
    html_body = _render_template(
        "password_reset.html",
        {
            "first_name": html.escape(first_name, quote=True),
            "reset_url": html.escape(reset_url, quote=True),
            "expire_minutes": html.escape(str(expire_minutes), quote=True),
            "site_url": html.escape(site_url, quote=True),
            "site_domain": html.escape(site_domain, quote=True),
            "year": html.escape(year, quote=True),
        },
    )
    text_body = (
        f"Hello {first_name},\n\n"
        "We received a request to reset your HY Solutions account password.\n\n"
        f"Reset your password: {reset_url}\n\n"
        f"For your security, this link expires in {expire_minutes} minutes and can only be used once.\n\n"
        "If you did not request a password reset, you can safely ignore this email. "
        "Your existing password will remain unchanged.\n\n"
        "Thank you,\nTeam HY Solutions"
    )
    return subject, html_body, text_body


def render_email_verification_email(full_name: str, verify_url: str, expire_hours: int) -> tuple[str, str, str]:
    first_name = _extract_first_name(full_name)
    site_url, site_domain, year = _site_context()
    subject = "Verify Your HY Solutions Email"
    html_body = _render_template(
        "email_verification.html",
        {
            "first_name": html.escape(first_name, quote=True),
            "verify_url": html.escape(verify_url, quote=True),
            "expire_hours": html.escape(str(expire_hours), quote=True),
            "site_url": html.escape(site_url, quote=True),
            "site_domain": html.escape(site_domain, quote=True),
            "year": html.escape(year, quote=True),
        },
    )
    text_body = (
        f"Hello {first_name},\n\n"
        "Please confirm your email address to complete your HY Solutions account setup.\n\n"
        f"Verify email address: {verify_url}\n\n"
        f"This link expires in {expire_hours} hours and can only be used once.\n\n"
        "If you did not create an HY Solutions account, you can safely ignore this email.\n\n"
        "Thank you,\nTeam HY Solutions"
    )
    return subject, html_body, text_body


def render_security_alert_email(
    *,
    full_name: str,
    subject: str,
    heading: str,
    message: str,
    callout: str,
    cta_url: str | None = None,
    cta_label: str | None = None,
) -> tuple[str, str, str]:
    first_name = _extract_first_name(full_name)
    site_url, site_domain, year = _site_context()
    cta_html = ""
    full_cta_url = ""
    if cta_url:
        full_cta_url = cta_url if cta_url.startswith("http") else f"{site_url}{cta_url}"
        label = html.escape(cta_label or "Review Account Security", quote=True)
        cta_html = (
            '<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 22px;">'
            '<tr><td bgcolor="#173b72" style="border-radius:6px;">'
            f'<a href="{html.escape(full_cta_url, quote=True)}" '
            'style="display:inline-block;padding:13px 26px;color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px;">'
            f"{label}</a></td></tr></table>"
        )
    html_body = _render_template(
        "security_alert.html",
        {
            "heading": html.escape(heading, quote=True),
            "first_name": html.escape(first_name, quote=True),
            "body_html": html.escape(message).replace("\n", "<br/>"),
            "callout_html": html.escape(callout).replace("\n", "<br/>"),
            "cta_html": cta_html,
            "site_url": html.escape(site_url, quote=True),
            "site_domain": html.escape(site_domain, quote=True),
            "year": html.escape(year, quote=True),
        },
    )
    text_lines = [
        f"Hello {first_name},",
        "",
        heading,
        message,
        "",
        callout,
    ]
    if full_cta_url:
        text_lines.extend(["", f"{cta_label or 'Review Account Security'}: {full_cta_url}"])
    text_lines.extend(
        [
            "",
            "If you did not perform this action, reset your password immediately or contact support@hysolutions.co.in.",
            "",
            "Thank you,",
            "Team HY Solutions",
        ]
    )
    return subject, html_body, "\n".join(text_lines)


def _send_smtp_sync(
    to_email: str,
    subject: str,
    html_body: str,
    text_body: str,
    *,
    from_email: str | None = None,
    from_name: str | None = None,
) -> bool:
    settings = get_settings()
    sender_email = from_email or settings.email_from
    sender_name = from_name or settings.email_from_name
    if not settings.smtp_host or not sender_email:
        logger.warning("SMTP host or sender email not configured; skipping email to %s.", to_email)
        return False
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"{sender_name} <{sender_email}>"
    msg["To"] = to_email
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as server:
        if settings.smtp_use_tls:
            server.starttls()
        if settings.smtp_username:
            server.login(settings.smtp_username, settings.smtp_password)
        server.send_message(msg)
    return True


async def _deliver_email(
    *,
    to_email: str,
    subject: str,
    html_body: str,
    text_body: str,
    from_email: str | None = None,
    from_name: str | None = None,
    log_link: str = "—",
    idempotency_key: str | None = None,
    max_retries: int = 1,
) -> tuple[bool, str | None]:
    settings = get_settings()
    sender_email = from_email or settings.email_from
    sender_name = from_name or settings.email_from_name

    if settings.email_provider == "smtp":
        for attempt in range(max_retries + 1):
            try:
                ok = await asyncio.to_thread(
                    _send_smtp_sync,
                    to_email,
                    subject,
                    html_body,
                    text_body,
                    from_email=sender_email,
                    from_name=sender_name,
                )
                return ok, None
            except Exception as exc:
                if attempt < max_retries:
                    await asyncio.sleep(0.35 * (attempt + 1))
                    continue
                logger.warning("SMTP email delivery failed for %s: %s", to_email, exc)
                return False, None

    if settings.email_provider == "resend":
        if not settings.resend_api_key:
            logger.warning("RESEND_API_KEY missing; skipping email to %s.", to_email)
            return False, None
        headers = {"Authorization": f"Bearer {settings.resend_api_key}"}
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key[:200]
        payload = {
            "from": f"{sender_name} <{sender_email}>",
            "to": [to_email],
            "subject": subject,
            "html": html_body,
            "text": text_body,
        }
        for attempt in range(max_retries + 1):
            try:
                async with httpx.AsyncClient(timeout=10) as client:
                    resp = await client.post(
                        "https://api.resend.com/emails",
                        headers=headers,
                        json=payload,
                    )
                if resp.status_code < 300:
                    message_id: str | None = None
                    try:
                        data = resp.json()
                        if isinstance(data, dict) and data.get("id"):
                            message_id = str(data["id"])
                    except ValueError:
                        pass
                    return True, message_id
                # Only retry transient 5xx / 429 responses
                if resp.status_code in {429, 500, 502, 503, 504} and attempt < max_retries:
                    await asyncio.sleep(0.35 * (attempt + 1))
                    continue
                logger.warning(
                    "Resend email delivery failed (status=%s) for %s: %s",
                    resp.status_code,
                    to_email,
                    resp.text[:500],
                )
                return False, None
            except Exception as exc:
                if attempt < max_retries:
                    await asyncio.sleep(0.35 * (attempt + 1))
                    continue
                logger.warning("Resend email delivery failed for %s: %s", to_email, exc)
                return False, None
        return False, None

    # Console mode for local development
    logger.info(
        "[EMAIL:console] From=%s <%s> | To=%s | Subject=%s | Body=%s | Link=%s",
        sender_name,
        sender_email,
        to_email,
        subject,
        text_body,
        log_link,
    )
    return True, None


async def send_email(
    *,
    to_email: str,
    subject: str,
    body_text: str,
    action_url: str | None = None,
    action_label: str | None = None,
    from_email: str | None = None,
    from_name: str | None = None,
) -> bool:
    settings = get_settings()
    safe_subject = html.escape(subject)
    safe_body = html.escape(body_text).replace("\n", "<br/>")
    cta_html = ""
    full_url = "—"
    if action_url:
        full_url = action_url if action_url.startswith("http") else f"{settings.public_site_url}{action_url}"
        label = html.escape(action_label or "Open Portal", quote=True)
        cta_html = (
            f'<p style="margin:24px 0;">'
            f'<a href="{html.escape(full_url, quote=True)}" '
            f'style="display:inline-block;padding:12px 24px;border-radius:6px;'
            f'background:#173B72;color:#FFFFFF;text-decoration:none;font-weight:600;">{label}</a></p>'
        )

    html_body = f"""
    <div style="font-family:Arial,sans-serif;background:#F1F4F9;padding:24px;color:#14243B;">
      <div style="max-width:580px;margin:0 auto;background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #DDE3EE;">
        <div style="background:#101C35;padding:20px 28px;color:#FFFFFF;">
          <div style="font-size:15px;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;">
            {html.escape(settings.company_name)}
          </div>
        </div>
        <div style="padding:28px;">
          <h2 style="margin:0 0 14px;font-size:20px;color:#14243B;">{safe_subject}</h2>
          <p style="font-size:14px;line-height:1.7;color:#536174;margin:0;">{safe_body}</p>
          {cta_html}
          <hr style="border:none;border-top:1px solid #E5EAF2;margin:24px 0 16px;"/>
          <p style="font-size:12px;color:#748299;margin:0;">{html.escape(settings.company_tagline)}</p>
        </div>
      </div>
    </div>
    """

    ok, _ = await _deliver_email(
        to_email=to_email,
        subject=subject,
        html_body=html_body,
        text_body=body_text,
        from_email=from_email,
        from_name=from_name,
        log_link=full_url,
    )
    return ok


async def send_welcome_email(
    db: Any,
    *,
    user_id: str,
    full_name: str,
    email: str,
) -> bool:
    settings = get_settings()
    try:
        user_oid = parse_object_id(user_id, "user")
        user_doc = await db.users.find_one({"_id": user_oid})
    except Exception as exc:
        logger.warning("Failed to load user %s before sending welcome email: %s", user_id, exc)
        return False

    if not user_doc:
        logger.warning("User %s not found; skipping welcome email.", user_id)
        return False
    if user_doc.get("welcome_email_sent"):
        return False

    subject, html_body, text_body = render_welcome_email(full_name)
    ok, message_id = await _deliver_email(
        to_email=email,
        subject=subject,
        html_body=html_body,
        text_body=text_body,
        from_email=settings.welcome_email_from,
        from_name=settings.welcome_email_from_name,
        log_link=f"{settings.public_site_url.rstrip('/')}/",
        idempotency_key=f"welcome-{user_id}",
    )
    if not ok:
        return False

    updates: dict[str, Any] = {
        "welcome_email_sent": True,
        "welcome_email_sent_at": utc_now(),
    }
    if message_id:
        updates["welcome_email_id"] = message_id
    try:
        await db.users.update_one({"_id": user_oid}, {"$set": updates})
    except Exception as exc:
        logger.warning("Welcome email sent to %s, but failed to persist tracking status: %s", email, exc)
    return True


async def send_password_reset_email(
    *,
    to_email: str,
    full_name: str,
    reset_url: str,
    expire_minutes: int,
) -> bool:
    subject, html_body, text_body = render_password_reset_email(full_name, reset_url, expire_minutes)
    ok, _ = await _deliver_email(
        to_email=to_email,
        subject=subject,
        html_body=html_body,
        text_body=text_body,
        log_link=reset_url,
    )
    return ok


async def send_email_verification_email(
    *,
    to_email: str,
    full_name: str,
    verify_url: str,
    expire_hours: int,
) -> bool:
    subject, html_body, text_body = render_email_verification_email(full_name, verify_url, expire_hours)
    ok, _ = await _deliver_email(
        to_email=to_email,
        subject=subject,
        html_body=html_body,
        text_body=text_body,
        log_link=verify_url,
    )
    return ok


async def send_password_changed_email(
    *,
    to_email: str,
    full_name: str,
    cta_url: str = "/login",
) -> bool:
    timestamp_label = utc_now().strftime("%d %b %Y, %H:%M UTC")
    subject, html_body, text_body = render_security_alert_email(
        full_name=full_name,
        subject="Your HY Solutions Password Was Changed",
        heading="Password Changed",
        message="The password for your HY Solutions account was recently updated. All other active sessions have been signed out for your protection.",
        callout=f"Changed at: {timestamp_label}",
        cta_url=cta_url,
        cta_label="SIGN IN",
    )
    ok, _ = await _deliver_email(
        to_email=to_email,
        subject=subject,
        html_body=html_body,
        text_body=text_body,
        log_link=cta_url,
    )
    return ok


async def send_security_alert_email(
    *,
    to_email: str,
    full_name: str,
    subject: str,
    heading: str,
    message: str,
    callout: str,
    cta_url: str | None = "/portal/settings?tab=security",
    cta_label: str = "REVIEW SECURITY SETTINGS",
) -> bool:
    rendered_subject, html_body, text_body = render_security_alert_email(
        full_name=full_name,
        subject=subject,
        heading=heading,
        message=message,
        callout=callout,
        cta_url=cta_url,
        cta_label=cta_label,
    )
    ok, _ = await _deliver_email(
        to_email=to_email,
        subject=rendered_subject,
        html_body=html_body,
        text_body=text_body,
        log_link=cta_url or "—",
    )
    return ok


async def create_notification(
    db: Any,
    *,
    user_id: str,
    title: str,
    message: str,
    category: str = "system",
    link: str = "",
    email_to: str | None = None,
    send_email_alert: bool = False,
) -> dict[str, Any]:
    now = utc_now()
    doc = {
        "user_id": user_id,
        "title": title,
        "message": message,
        "category": category,
        "link": link,
        "is_read": False,
        "created_at": now,
    }
    res = await db.notifications.insert_one(doc)
    doc["_id"] = res.inserted_id
    if send_email_alert and email_to:
        await send_email(
            to_email=email_to,
            subject=title,
            body_text=message,
            action_url=link or None,
            action_label="View Details",
        )
    return doc


async def notify_staff_by_roles(
    db: Any,
    *,
    title: str,
    message: str,
    category: str = "system",
    link: str = "/admin",
    roles: set[str] | None = None,
    send_email_alert: bool = False,
) -> None:
    target_roles = list(roles or ADMIN_ROLES)
    cursor = db.users.find({"role": {"$in": target_roles}, "is_active": True}, {"_id": 1, "email": 1})
    staff = await cursor.to_list(length=50)
    for member in staff:
        await create_notification(
            db,
            user_id=str(member["_id"]),
            title=title,
            message=message,
            category=category,
            link=link,
            email_to=str(member.get("email", "")),
            send_email_alert=send_email_alert,
        )
