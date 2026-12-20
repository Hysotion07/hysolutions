from __future__ import annotations

from typing import Any

from app.core.config import get_settings
from app.core.permissions import DEFAULT_ROLE_DEFINITIONS
from app.core.security import utc_now


async def bootstrap_system_defaults(db: Any) -> None:
    """
    Idempotently initialize required system RBAC roles and default configuration keys
    without ever overwriting administrator edits or inserting fake customer/business data.
    """
    now = utc_now()
    for role_def in DEFAULT_ROLE_DEFINITIONS:
        existing = await db.roles.find_one({"slug": role_def["slug"]})
        if not existing:
            await db.roles.insert_one(
                {
                    **role_def,
                    "created_at": now,
                    "updated_at": now,
                }
            )

    settings = get_settings()
    default_site_keys: dict[str, dict[str, Any]] = {
        "business_settings": {
            "company_name": settings.company_name,
            "tagline": settings.company_tagline,
            "positioning": "Digital Solutions and Technology Partner",
            "email": settings.company_email,
            "phone": settings.company_phone,
            "address": settings.company_address,
            "gstin": settings.company_gstin,
            "currency": settings.default_currency,
            "tax_rate_percent": settings.default_tax_rate_percent,
            "invoice_prefix": "INV",
            "quote_prefix": "QUO",
            "support_hours": "Mon - Sat, 9:30 AM - 6:30 PM IST",
            "social_links": {
                "linkedin": "",
                "github": "",
                "twitter": "",
                "instagram": "",
            },
        },
        "seo_settings": {
            "site_title": "HY Solution — Digital Solutions & Technology Partner",
            "title_template": "%s | HY Solution",
            "meta_description": "HY Solution builds modern web platforms, mobile apps, cloud backends, and enterprise digital solutions. Building Ideas. Creating Digital Solutions.",
            "canonical_base_url": settings.public_site_url,
            "og_image_url": "",
            "twitter_handle": "",
            "google_site_verification": "",
            "robots_allow_indexing": True,
            "structured_data_org_name": settings.company_name,
            "page_overrides": {},
        },
        "home_content": {
            "hero": {
                "eyebrow": "Digital Solutions & Technology Partner",
                "title": "Building Ideas. Creating Digital Solutions.",
                "subtitle": "We design, engineer, and scale web platforms, mobile applications, cloud architectures, and custom business software tailored to ambitious teams.",
                "primary_cta_label": "Start a Project",
                "primary_cta_href": "/contact",
                "secondary_cta_label": "Explore Services",
                "secondary_cta_href": "/services",
                "metrics": [],
            },
            "why_choose_us": [],
            "process_steps": [],
            "faqs": [],
            "cta_band": {
                "title": "Ready to turn your next idea into production software?",
                "subtitle": "Share your requirements and our engineering team will prepare a clear scope, timeline, and quotation.",
                "button_label": "Request a Quotation",
                "button_href": "/contact",
            },
        },
        "about_content": {
            "headline": "Engineering dependable digital products for growing businesses.",
            "mission": "Partner closely with founders and teams to transform business ideas into scalable, maintainable, and measurable digital solutions.",
            "vision": "To be the trusted long-term technology partner behind high-impact products across India and globally.",
            "story": "",
            "values": [],
            "leadership": [],
        },
        "footer_content": {
            "summary": "Digital Solutions and Technology Partner helping businesses plan, build, launch, and operate modern software.",
            "copyright_text": "HY Solution. All rights reserved.",
            "quick_links": [
                {"label": "About Us", "href": "/about"},
                {"label": "Services", "href": "/services"},
                {"label": "Portfolio", "href": "/portfolio"},
                {"label": "Pricing", "href": "/pricing"},
                {"label": "Blog", "href": "/blog"},
                {"label": "Contact", "href": "/contact"},
            ],
        },
    }

    for key, data in default_site_keys.items():
        existing = await db.site_content.find_one({"key": key})
        if not existing:
            await db.site_content.insert_one(
                {
                    "key": key,
                    "data": data,
                    "updated_at": now,
                    "updated_by": "system",
                }
            )
