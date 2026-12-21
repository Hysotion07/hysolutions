from __future__ import annotations

from datetime import timezone
from xml.sax.saxutils import escape

from fastapi import APIRouter
from fastapi.responses import PlainTextResponse, Response

from app.core.config import get_settings
from app.db.mongo import get_db, ping_database

router = APIRouter(tags=["System & SEO"])


@router.get("/api/v1/health")
async def health_check() -> dict[str, object]:
    settings = get_settings()
    db_ok = await ping_database()
    email_configured = (
        (settings.email_provider == "smtp" and bool(settings.smtp_host and settings.smtp_username and settings.smtp_password))
        or (settings.email_provider == "resend" and bool(settings.resend_api_key))
    )
    template_ids = [
        settings.resend_template_hy_welcome_verified,
        settings.resend_template_hy_followup_01,
        settings.resend_template_hy_followup_02,
        settings.resend_template_hy_promotion,
        settings.resend_template_hy_service_announcement,
        settings.resend_template_hy_password_changed,
    ]
    return {
        "status": "ok" if db_ok else "degraded",
        "service": settings.app_name,
        "version": settings.app_version,
        "environment": settings.app_env,
        "database_backend": settings.database_backend,
        "database_connected": db_ok,
        "cashfree_configured": settings.cashfree_configured,
        "email_provider": settings.email_provider,
        "email_configured": email_configured,
        "resend_templates_configured": sum(1 for tid in template_ids if tid),
        "resend_webhook_configured": bool(settings.resend_webhook_secret),
    }


@router.get("/robots.txt", response_class=PlainTextResponse)
async def robots_txt() -> str:
    settings = get_settings()
    base = settings.public_site_url
    allow_indexing = True
    try:
        db = get_db()
        seo_doc = await db.site_content.find_one({"key": "seo_settings"})
        if seo_doc:
            allow_indexing = bool(seo_doc.get("data", {}).get("robots_allow_indexing", True))
    except Exception:
        pass
    if not allow_indexing:
        return "User-agent: *\nDisallow: /\n"
    return (
        "User-agent: *\n"
        "Allow: /\n"
        "Disallow: /admin\n"
        "Disallow: /portal\n"
        "Disallow: /api/\n"
        f"Sitemap: {base}/sitemap.xml\n"
    )


@router.get("/sitemap.xml")
async def sitemap_xml() -> Response:
    settings = get_settings()
    base = settings.public_site_url
    static_paths = [
        "/",
        "/about",
        "/services",
        "/portfolio",
        "/pricing",
        "/blog",
        "/contact",
        "/privacy-policy",
        "/terms-and-conditions",
        "/refund-policy",
    ]
    urls: list[tuple[str, str]] = [(f"{base}{p}", "") for p in static_paths]

    try:
        db = get_db()
        services = await db.services.find({"is_active": True}, {"slug": 1, "updated_at": 1}).to_list(length=200)
        for s in services:
            lastmod = s.get("updated_at")
            urls.append(
                (f"{base}/services/{s['slug']}", lastmod.astimezone(timezone.utc).strftime("%Y-%m-%d") if lastmod else "")
            )
        blogs = await db.blogs.find({"status": "published"}, {"slug": 1, "updated_at": 1}).to_list(length=300)
        for b in blogs:
            lastmod = b.get("updated_at")
            urls.append(
                (f"{base}/blog/{b['slug']}", lastmod.astimezone(timezone.utc).strftime("%Y-%m-%d") if lastmod else "")
            )
        portfolio = await db.portfolio.find({"is_published": True}, {"slug": 1, "updated_at": 1}).to_list(length=200)
        for p in portfolio:
            lastmod = p.get("updated_at")
            urls.append(
                (f"{base}/portfolio/{p['slug']}", lastmod.astimezone(timezone.utc).strftime("%Y-%m-%d") if lastmod else "")
            )
    except Exception:
        pass

    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ]
    for loc, lastmod in urls:
        lines.append("  <url>")
        lines.append(f"    <loc>{escape(loc)}</loc>")
        if lastmod:
            lines.append(f"    <lastmod>{escape(lastmod)}</lastmod>")
        lines.append("  </url>")
    lines.append("</urlset>")
    return Response(content="\n".join(lines), media_type="application/xml")
