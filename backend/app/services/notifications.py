from __future__ import annotations

import asyncio
import html
import logging
import smtplib
from email.message import EmailMessage
from typing import Any

import httpx

from app.core.config import get_settings
from app.core.permissions import ADMIN_ROLES
from app.core.security import utc_now

logger = logging.getLogger("hy_solution.notifications")


def _send_smtp_sync(to_email: str, subject: str, html_body: str, text_body: str) -> bool:
    settings = get_settings()
    if not settings.smtp_host or not settings.email_from:
        logger.warning("SMTP host or EMAIL_FROM not configured; skipping email to %s.", to_email)
        return False
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"{settings.email_from_name} <{settings.email_from}>"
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


async def send_email(
    *,
    to_email: str,
    subject: str,
    body_text: str,
    action_url: str | None = None,
    action_label: str | None = None,
) -> bool:
    settings = get_settings()
    safe_subject = html.escape(subject)
    safe_body = html.escape(body_text).replace("\n", "<br/>")
    cta_html = ""
    if action_url:
        full_url = action_url if action_url.startswith("http") else f"{settings.public_site_url}{action_url}"
        label = html.escape(action_label or "Open Portal")
        cta_html = (
            f'<p style="margin:24px 0;">'
            f'<a href="{html.escape(full_url)}" '
            f'style="display:inline-block;padding:12px 24px;border-radius:999px;'
            f'background:#3F51B5;color:#FFFFFF;text-decoration:none;font-weight:600;">{label}</a></p>'
        )

    html_body = f"""
    <div style="font-family:Roboto,Arial,sans-serif;background:#F4F5FB;padding:24px;color:#1B1C28;">
      <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border-radius:20px;padding:32px;border:1px solid #E3E5F3;">
        <div style="font-size:13px;font-weight:700;color:#3F51B5;letter-spacing:0.06em;text-transform:uppercase;">
          {html.escape(settings.company_name)}
        </div>
        <h2 style="margin:12px 0 16px;font-size:20px;color:#1B1C28;">{safe_subject}</h2>
        <p style="font-size:14px;line-height:1.65;color:#44465A;">{safe_body}</p>
        {cta_html}
        <hr style="border:none;border-top:1px solid #ECEEF7;margin:24px 0;"/>
        <p style="font-size:12px;color:#6E7185;margin:0;">{html.escape(settings.company_tagline)}</p>
      </div>
    </div>
    """

    try:
        if settings.email_provider == "smtp":
            return await asyncio.to_thread(_send_smtp_sync, to_email, subject, html_body, body_text)
        if settings.email_provider == "resend":
            if not settings.resend_api_key:
                logger.warning("RESEND_API_KEY missing; skipping email to %s.", to_email)
                return False
            async with httpx.AsyncClient(timeout=10) as client:
                resp = await client.post(
                    "https://api.resend.com/emails",
                    headers={"Authorization": f"Bearer {settings.resend_api_key}"},
                    json={
                        "from": f"{settings.email_from_name} <{settings.email_from}>",
                        "to": [to_email],
                        "subject": subject,
                        "html": html_body,
                        "text": body_text,
                    },
                )
                return resp.status_code < 300
        # Console mode for local development
        logger.info(
            "[EMAIL:console] To=%s | Subject=%s | Body=%s | Link=%s",
            to_email,
            subject,
            body_text,
            (action_url if action_url.startswith("http") else f"{settings.public_site_url}{action_url}") if action_url else "—",
        )
        return True
    except Exception as exc:
        logger.warning("Email delivery failed for %s: %s", to_email, exc)
        return False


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
