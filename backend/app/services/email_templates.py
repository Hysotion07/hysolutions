from __future__ import annotations

import html
import re
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from app.core.config import get_settings
from app.core.security import utc_now

TEMPLATE_DIR = Path(__file__).resolve().parents[1] / "templates" / "emails"

# Resend reserves FIRST_NAME, LAST_NAME, EMAIL, UNSUBSCRIBE_URL, RESEND_UNSUBSCRIBE_URL
# on transactional template variable schemas. Our app uses the canonical names and maps
# reserved keys transparently when sending via Resend's published Templates API.
RESEND_VARIABLE_KEY_MAP: dict[str, str] = {
    "FIRST_NAME": "USER_FIRST_NAME",
    "UNSUBSCRIBE_URL": "UNSUB_LINK",
}

ALLOWED_SCHEMES = {"https", "http"}
_CRLF_RE = re.compile(r"[\r\n\x00]")
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


@dataclass(frozen=True)
class EmailTemplateSpec:
    name: str
    filename: str
    display_name: str
    description: str
    default_subject: str
    default_from_kind: str  # "welcome" | "marketing" | "support"
    category: str  # "transactional" | "followup" | "campaign" | "security"
    requires_marketing_consent: bool
    has_unsubscribe: bool
    has_banner: bool = False
    variables: tuple[str, ...] = field(default_factory=tuple)
    default_values: dict[str, str] = field(default_factory=dict)


EMAIL_TEMPLATES: dict[str, EmailTemplateSpec] = {
    "hy-welcome-verified": EmailTemplateSpec(
        name="hy-welcome-verified",
        filename="hy_welcome_verified.html",
        display_name="Welcome (Email Verified)",
        description="Sent immediately after a user verifies their email address.",
        default_subject="Welcome to HY Solutions — Your Account Is Verified!",
        default_from_kind="welcome",
        category="transactional",
        requires_marketing_consent=False,
        has_unsubscribe=False,
        variables=("FIRST_NAME", "WEBSITE_URL", "DASHBOARD_URL", "BUTTON_TEXT", "YEAR"),
        default_values={
            "FIRST_NAME": "there",
            "BUTTON_TEXT": "OPEN YOUR DASHBOARD",
        },
    ),
    "hy-followup-01": EmailTemplateSpec(
        name="hy-followup-01",
        filename="hy_followup_01.html",
        display_name="Day 3 Follow-Up: Explore HY Solutions",
        description="Automated Day 3 email inviting verified users to explore HY Solutions.",
        default_subject="Explore HY Solutions — Start Your Next Digital Project",
        default_from_kind="welcome",
        category="followup",
        requires_marketing_consent=False,
        has_unsubscribe=True,
        variables=(
            "FIRST_NAME",
            "WEBSITE_URL",
            "DASHBOARD_URL",
            "CAMPAIGN_TITLE",
            "CAMPAIGN_DESCRIPTION",
            "CAMPAIGN_URL",
            "BUTTON_TEXT",
            "UNSUBSCRIBE_URL",
            "YEAR",
        ),
        default_values={
            "FIRST_NAME": "there",
            "CAMPAIGN_TITLE": "Ready to Explore HY Solutions?",
            "CAMPAIGN_DESCRIPTION": (
                "It has been a few days since you verified your HY Solutions account. "
                "Take a quick tour of our recent launches, transparent packages, and customer portal tools "
                "designed to take your idea from concept to production smoothly."
            ),
            "BUTTON_TEXT": "EXPLORE HY SOLUTIONS",
        },
    ),
    "hy-followup-02": EmailTemplateSpec(
        name="hy-followup-02",
        filename="hy_followup_02.html",
        display_name="Day 7 Follow-Up: Discover Our Services",
        description="Automated Day 7 email highlighting core web, mobile, UI/UX, and creative services.",
        default_subject="Discover Our Digital Services — Built for Growth",
        default_from_kind="welcome",
        category="followup",
        requires_marketing_consent=False,
        has_unsubscribe=True,
        variables=(
            "FIRST_NAME",
            "WEBSITE_URL",
            "DASHBOARD_URL",
            "CAMPAIGN_TITLE",
            "CAMPAIGN_DESCRIPTION",
            "CAMPAIGN_URL",
            "BUTTON_TEXT",
            "UNSUBSCRIBE_URL",
            "YEAR",
        ),
        default_values={
            "FIRST_NAME": "there",
            "CAMPAIGN_TITLE": "Discover What We Can Build Together",
            "CAMPAIGN_DESCRIPTION": (
                "Whether you are launching a high-converting website, scaling a mobile app, refreshing your brand UI/UX, "
                "or elevating your social presence, our team delivers end-to-end execution with transparent milestones."
            ),
            "BUTTON_TEXT": "DISCOVER OUR SERVICES",
        },
    ),
    "hy-promotion": EmailTemplateSpec(
        name="hy-promotion",
        filename="hy_promotion.html",
        display_name="Promotional Campaign & Offers",
        description="Promotional email template with optional banner image, headline, copy, CTA, and unsubscribe link.",
        default_subject="Special Offer from HY Solutions",
        default_from_kind="marketing",
        category="campaign",
        requires_marketing_consent=True,
        has_unsubscribe=True,
        has_banner=True,
        variables=(
            "FIRST_NAME",
            "WEBSITE_URL",
            "DASHBOARD_URL",
            "CAMPAIGN_TITLE",
            "CAMPAIGN_DESCRIPTION",
            "CAMPAIGN_URL",
            "BUTTON_TEXT",
            "BANNER_HTML",
            "UNSUBSCRIBE_URL",
            "YEAR",
        ),
        default_values={
            "FIRST_NAME": "there",
            "CAMPAIGN_TITLE": "Exclusive Offer for You",
            "CAMPAIGN_DESCRIPTION": "Take advantage of our latest limited-time offer on web, app, and design packages.",
            "BUTTON_TEXT": "VIEW OFFER",
            "BANNER_HTML": "",
        },
    ),
    "hy-service-announcement": EmailTemplateSpec(
        name="hy-service-announcement",
        filename="hy_service_announcement.html",
        display_name="Service Announcement & Updates",
        description="Announcement template for new services, website updates, newsletters, and launches.",
        default_subject="What's New at HY Solutions",
        default_from_kind="marketing",
        category="campaign",
        requires_marketing_consent=True,
        has_unsubscribe=True,
        has_banner=True,
        variables=(
            "FIRST_NAME",
            "WEBSITE_URL",
            "DASHBOARD_URL",
            "CAMPAIGN_TITLE",
            "CAMPAIGN_DESCRIPTION",
            "CAMPAIGN_URL",
            "BUTTON_TEXT",
            "BANNER_HTML",
            "UNSUBSCRIBE_URL",
            "YEAR",
        ),
        default_values={
            "FIRST_NAME": "there",
            "CAMPAIGN_TITLE": "New Service Announcement",
            "CAMPAIGN_DESCRIPTION": "We are excited to introduce new capabilities and improvements across HY Solutions.",
            "BUTTON_TEXT": "LEARN MORE",
            "BANNER_HTML": "",
        },
    ),
    "hy-password-changed": EmailTemplateSpec(
        name="hy-password-changed",
        filename="hy_password_changed.html",
        display_name="Password Changed Security Alert",
        description="Mandatory security email sent whenever an account password is changed or reset.",
        default_subject="Your HY Solutions Password Was Changed",
        default_from_kind="support",
        category="security",
        requires_marketing_consent=False,
        has_unsubscribe=False,
        variables=(
            "FIRST_NAME",
            "WEBSITE_URL",
            "DASHBOARD_URL",
            "CAMPAIGN_URL",
            "BUTTON_TEXT",
            "TIMESTAMP_LABEL",
            "YEAR",
        ),
        default_values={
            "FIRST_NAME": "there",
            "BUTTON_TEXT": "SIGN IN",
            "TIMESTAMP_LABEL": "Just now",
        },
    ),
}


def sanitize_header_text(value: str, *, max_length: int = 200) -> str:
    cleaned = _CRLF_RE.sub(" ", (value or "").strip())
    return cleaned[:max_length]


def extract_first_name(full_name: str | None) -> str:
    cleaned = _CRLF_RE.sub(" ", (full_name or "").strip())
    parts = cleaned.split()
    return parts[0][:60] if parts else "there"


def is_valid_email_address(email: str | None) -> bool:
    cleaned = (email or "").strip().lower()
    if not cleaned or len(cleaned) > 254 or _CRLF_RE.search(cleaned):
        return False
    return bool(_EMAIL_RE.match(cleaned))


def validate_safe_url(raw_url: str | None, *, allow_empty: bool = True, allow_relative: bool = False) -> str:
    """Validate campaign/banner URLs to prevent javascript:, data:, vbscript:, or CRLF injection."""
    cleaned = (raw_url or "").strip()
    if not cleaned:
        if allow_empty:
            return ""
        raise ValueError("URL cannot be empty.")
    if _CRLF_RE.search(cleaned):
        raise ValueError("URL contains invalid control characters.")
    if len(cleaned) > 1000:
        raise ValueError("URL is too long.")

    if allow_relative and cleaned.startswith("/") and not cleaned.startswith("//"):
        base = get_settings().public_site_url.rstrip("/")
        cleaned = f"{base}{cleaned}"

    parts = urlsplit(cleaned)
    if parts.scheme.lower() not in ALLOWED_SCHEMES:
        raise ValueError("Only http:// and https:// URLs are allowed.")
    if not parts.netloc or "." not in parts.netloc and not parts.netloc.startswith(("localhost", "127.0.0.1")):
        raise ValueError("URL must include a valid host.")
    return cleaned


def build_banner_html(banner_url: str | None, alt_text: str = "HY Solutions Campaign") -> str:
    validated = validate_safe_url(banner_url, allow_empty=True, allow_relative=True)
    if not validated:
        return ""
    safe_src = html.escape(validated, quote=True)
    safe_alt = html.escape(sanitize_header_text(alt_text, max_length=120) or "HY Solutions", quote=True)
    return (
        f'<img src="{safe_src}" alt="{safe_alt}" width="600" '
        'style="display:block;width:100%;max-width:600px;height:auto;border:0;outline:none;text-decoration:none;">'
    )


def get_template_spec(template_name: str) -> EmailTemplateSpec:
    spec = EMAIL_TEMPLATES.get(template_name)
    if not spec:
        raise ValueError(f"Unknown email template: {template_name}")
    return spec


def get_configured_template_id(template_name: str) -> str:
    settings = get_settings()
    mapping = {
        "hy-welcome-verified": settings.resend_template_hy_welcome_verified,
        "hy-followup-01": settings.resend_template_hy_followup_01,
        "hy-followup-02": settings.resend_template_hy_followup_02,
        "hy-promotion": settings.resend_template_hy_promotion,
        "hy-service-announcement": settings.resend_template_hy_service_announcement,
        "hy-password-changed": settings.resend_template_hy_password_changed,
    }
    return (mapping.get(template_name) or "").strip()


def get_sender_for_template(spec: EmailTemplateSpec) -> tuple[str, str]:
    settings = get_settings()
    if spec.default_from_kind == "welcome":
        return settings.welcome_email_from, settings.welcome_email_from_name
    if spec.default_from_kind == "marketing":
        return settings.email_marketing_from or settings.email_from, settings.email_marketing_from_name or settings.email_from_name
    return settings.email_from, settings.email_from_name


@lru_cache(maxsize=16)
def load_template_html(filename: str) -> str:
    return (TEMPLATE_DIR / filename).read_text(encoding="utf-8")


def build_template_variables(
    template_name: str,
    variables: dict[str, Any] | None = None,
) -> dict[str, str]:
    """
    Build validated, HTML-safe canonical variable values for a template.
    All text fields are HTML-escaped so neither local rendering nor Resend triple-mustache
    interpolation can introduce XSS/injection.
    """
    spec = get_template_spec(template_name)
    settings = get_settings()
    site_url = settings.public_site_url.rstrip("/")
    raw = variables or {}

    website_url = validate_safe_url(str(raw.get("WEBSITE_URL") or site_url), allow_empty=False, allow_relative=True).rstrip("/")
    dashboard_url = validate_safe_url(str(raw.get("DASHBOARD_URL") or f"{site_url}/portal"), allow_empty=False, allow_relative=True)
    default_campaign_url = f"{site_url}/services" if template_name == "hy-followup-02" else (
        f"{site_url}/login" if template_name == "hy-password-changed" else f"{site_url}/"
    )
    campaign_url = validate_safe_url(str(raw.get("CAMPAIGN_URL") or default_campaign_url), allow_empty=False, allow_relative=True)

    unsub_default = f"{site_url}/portal/settings?tab=notifications"
    unsubscribe_url = validate_safe_url(str(raw.get("UNSUBSCRIBE_URL") or unsub_default), allow_empty=False, allow_relative=True)

    first_name_raw = str(raw.get("FIRST_NAME") or spec.default_values.get("FIRST_NAME", "there"))
    title_raw = str(raw.get("CAMPAIGN_TITLE") or spec.default_values.get("CAMPAIGN_TITLE", ""))
    desc_raw = str(raw.get("CAMPAIGN_DESCRIPTION") or spec.default_values.get("CAMPAIGN_DESCRIPTION", ""))
    btn_raw = str(raw.get("BUTTON_TEXT") or spec.default_values.get("BUTTON_TEXT", "EXPLORE HY SOLUTIONS"))
    ts_raw = str(raw.get("TIMESTAMP_LABEL") or spec.default_values.get("TIMESTAMP_LABEL", utc_now().strftime("%d %b %Y, %H:%M UTC")))
    year_raw = str(raw.get("YEAR") or utc_now().year)

    banner_html = ""
    if spec.has_banner:
        if raw.get("BANNER_URL"):
            banner_html = build_banner_html(str(raw.get("BANNER_URL")), alt_text=title_raw or "HY Solutions")
        elif raw.get("BANNER_HTML"):
            # Only accept BANNER_HTML if it was produced from a validated URL in internal flows; otherwise ignore
            banner_html = ""

    values: dict[str, str] = {
        "FIRST_NAME": html.escape(sanitize_header_text(first_name_raw, max_length=60) or "there", quote=True),
        "WEBSITE_URL": html.escape(website_url, quote=True),
        "DASHBOARD_URL": html.escape(dashboard_url, quote=True),
        "CAMPAIGN_TITLE": html.escape(sanitize_header_text(title_raw, max_length=160), quote=True),
        "CAMPAIGN_DESCRIPTION": html.escape(desc_raw.strip()[:4000], quote=True).replace("\n", "<br>"),
        "CAMPAIGN_URL": html.escape(campaign_url, quote=True),
        "BUTTON_TEXT": html.escape(sanitize_header_text(btn_raw, max_length=60) or "Learn More", quote=True),
        "BANNER_HTML": banner_html,
        "UNSUBSCRIBE_URL": html.escape(unsubscribe_url, quote=True),
        "TIMESTAMP_LABEL": html.escape(sanitize_header_text(ts_raw, max_length=80), quote=True),
        "YEAR": html.escape(year_raw[:8], quote=True),
    }
    return {k: values[k] for k in spec.variables}


def to_resend_template_variables(canonical_vars: dict[str, str]) -> dict[str, str]:
    """Map canonical keys (e.g., FIRST_NAME) to non-reserved Resend template schema keys."""
    mapped: dict[str, str] = {}
    for k, v in canonical_vars.items():
        resend_key = RESEND_VARIABLE_KEY_MAP.get(k, k)
        mapped[resend_key] = v
    return mapped


def build_resend_template_html(spec: EmailTemplateSpec) -> str:
    """Convert local canonical HTML template to Resend-compatible triple-mustache variable keys."""
    raw_html = load_template_html(spec.filename)
    for canonical, resend_key in RESEND_VARIABLE_KEY_MAP.items():
        raw_html = raw_html.replace("{{{" + canonical + "}}}", "{{{" + resend_key + "}}}")
    return raw_html


def build_resend_variable_schema(spec: EmailTemplateSpec) -> list[dict[str, str]]:
    defaults = {
        "FIRST_NAME": "there",
        "WEBSITE_URL": "https://hysolutions.co.in",
        "DASHBOARD_URL": "https://hysolutions.co.in/portal",
        "CAMPAIGN_TITLE": spec.default_values.get("CAMPAIGN_TITLE", "HY Solutions Update"),
        "CAMPAIGN_DESCRIPTION": spec.default_values.get("CAMPAIGN_DESCRIPTION", ""),
        "CAMPAIGN_URL": "https://hysolutions.co.in/",
        "BUTTON_TEXT": spec.default_values.get("BUTTON_TEXT", "LEARN MORE"),
        "BANNER_HTML": "",
        "UNSUBSCRIBE_URL": "https://hysolutions.co.in/portal/settings?tab=notifications",
        "TIMESTAMP_LABEL": "Just now",
        "YEAR": str(utc_now().year),
    }
    schema: list[dict[str, str]] = []
    for key in spec.variables:
        resend_key = RESEND_VARIABLE_KEY_MAP.get(key, key)
        schema.append(
            {
                "key": resend_key,
                "type": "string",
                "fallbackValue": defaults.get(key, ""),
            }
        )
    return schema


def render_local_template(
    template_name: str,
    *,
    subject: str | None = None,
    variables: dict[str, Any] | None = None,
) -> tuple[str, str, str]:
    """Render local responsive HTML + plain-text fallback for previews, console mode, and SMTP."""
    spec = get_template_spec(template_name)
    resolved_subject = sanitize_header_text(subject or spec.default_subject, max_length=180)
    rendered_vars = build_template_variables(template_name, variables)
    html_body = load_template_html(spec.filename)
    for k, v in rendered_vars.items():
        html_body = html_body.replace("{{{" + k + "}}}", v)

    raw = variables or {}
    first_name = sanitize_header_text(str(raw.get("FIRST_NAME") or "there"), max_length=60)
    title = sanitize_header_text(str(raw.get("CAMPAIGN_TITLE") or resolved_subject), max_length=160)
    desc = str(raw.get("CAMPAIGN_DESCRIPTION") or spec.default_values.get("CAMPAIGN_DESCRIPTION", "")).strip()
    cta_url = validate_safe_url(
        str(raw.get("CAMPAIGN_URL") or raw.get("DASHBOARD_URL") or get_settings().public_site_url),
        allow_empty=False,
        allow_relative=True,
    )
    btn_text = sanitize_header_text(str(raw.get("BUTTON_TEXT") or spec.default_values.get("BUTTON_TEXT", "Learn More")), max_length=60)
    unsub_url = str(raw.get("UNSUBSCRIBE_URL") or "").strip()

    lines = [
        f"Hello {first_name},",
        "",
        title,
    ]
    if desc:
        lines.extend(["", desc])
    if template_name == "hy-welcome-verified":
        lines.extend(
            [
                "",
                "Your email address has been verified and your HY Solutions account is active.",
                "Services: Website Development, Mobile Apps, UI/UX Design, Social Media, Photo & Video Editing.",
            ]
        )
    elif template_name == "hy-password-changed":
        lines.extend(
            [
                "",
                f"Your HY Solutions password was changed at {raw.get('TIMESTAMP_LABEL') or utc_now().strftime('%d %b %Y, %H:%M UTC')}.",
                "If you did not make this change, reset your password immediately or contact support@hysolutions.co.in.",
            ]
        )
    lines.extend(["", f"{btn_text}: {cta_url}"])
    if spec.has_unsubscribe and unsub_url:
        lines.extend(["", f"Unsubscribe: {unsub_url}"])
    lines.extend(["", "Team HY Solutions", get_settings().public_site_url.rstrip("/")])
    return resolved_subject, html_body, "\n".join(lines)


def list_templates_metadata() -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for spec in EMAIL_TEMPLATES.values():
        template_id = get_configured_template_id(spec.name)
        from_email, from_name = get_sender_for_template(spec)
        items.append(
            {
                "name": spec.name,
                "display_name": spec.display_name,
                "description": spec.description,
                "default_subject": spec.default_subject,
                "category": spec.category,
                "requires_marketing_consent": spec.requires_marketing_consent,
                "has_unsubscribe": spec.has_unsubscribe,
                "has_banner": spec.has_banner,
                "variables": list(spec.variables),
                "resend_variable_map": {k: RESEND_VARIABLE_KEY_MAP.get(k, k) for k in spec.variables},
                "resend_template_id": template_id or None,
                "resend_configured": bool(template_id),
                "from_email": from_email,
                "from_name": from_name,
            }
        )
    return items
