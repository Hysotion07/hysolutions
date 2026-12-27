from __future__ import annotations

import asyncio
import hashlib
import json
import time

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status

from app.core.config import get_settings
from app.core.deps import AuthenticatedUser, get_optional_user, get_request_meta, require_permission
from app.core.security import utc_now
from app.db.mongo import get_db
from app.db.utils import parse_object_id, safe_regex, serialize_doc, serialize_list, slugify
from app.schemas.common import (
    BlogPayload,
    CatalogReorderPayload,
    PackagePayload,
    PortfolioPayload,
    ServicePayload,
    SiteContentUpdatePayload,
    TestimonialPayload,
)
from app.services.audit import write_audit_log

router = APIRouter(prefix="/api/v1", tags=["Catalog & CMS"])

ALLOWED_SITE_KEYS = {
    "home_content": "content:write",
    "about_content": "content:write",
    "footer_content": "content:write",
    "seo_settings": "seo:write",
    "business_settings": "settings:write",
}


# -------------------- PUBLIC SITE BUNDLE --------------------

_bundle_cache_lock = asyncio.Lock()
_bundle_cache_body: bytes | None = None
_bundle_cache_etag: str | None = None
_bundle_cache_expires_at: float = 0.0
_bundle_cache_version: int = 0


def invalidate_public_site_bundle_cache() -> None:
    """Clear the cached public site bundle so the next read fetches fresh CMS data."""
    global _bundle_cache_body, _bundle_cache_etag, _bundle_cache_expires_at, _bundle_cache_version
    _bundle_cache_version += 1
    _bundle_cache_body = None
    _bundle_cache_etag = None
    _bundle_cache_expires_at = 0.0


def _etag_matches(if_none_match: str | None, etag: str) -> bool:
    if not if_none_match:
        return False
    target = etag.removeprefix("W/").strip()
    for raw_tag in if_none_match.split(","):
        tag = raw_tag.strip()
        if tag == "*" or tag.removeprefix("W/").strip() == target:
            return True
    return False


def _bundle_headers(etag: str, cache_status: str, ttl_seconds: int) -> dict[str, str]:
    cache_control = (
        "public, max-age=60, stale-while-revalidate=300"
        if ttl_seconds > 0
        else "no-cache"
    )
    return {
        "Cache-Control": cache_control,
        "ETag": etag,
        "X-Site-Bundle-Cache": cache_status,
    }


def _sort_blogs_preserving_legacy(docs: list[dict[str, object]]) -> list[dict[str, object]]:
    # Keep published_at descending until explicit ordering has been applied.
    has_explicit_order = any(isinstance(d.get("order"), int) for d in docs)
    if not has_explicit_order:
        return docs
    return sorted(
        docs,
        key=lambda d: (int(d["order"]) if isinstance(d.get("order"), int) else 10**9),
    )


async def _reorder_catalog_collection(
    collection_name: str,
    resource_type: str,
    ordered_ids: list[str],
    actor: AuthenticatedUser,
    request: Request,
) -> dict[str, object]:
    db = get_db()
    col = db[collection_name]
    seen: set[str] = set()
    unique_ids: list[str] = []
    for raw_id in ordered_ids:
        cid = str(raw_id or "").strip()
        if cid and cid not in seen:
            seen.add(cid)
            unique_ids.append(cid)
    if not unique_ids:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Provide at least one item ID.")

    all_docs = await col.find({}, {"_id": 1}).sort([("order", 1), ("created_at", -1)]).to_list(length=500)
    existing_map = {str(d["_id"]): d["_id"] for d in all_docs}
    final_ids: list[str] = [cid for cid in unique_ids if cid in existing_map]
    # Append any items not included in payload so every document gets a contiguous order value.
    for d in all_docs:
        did = str(d["_id"])
        if did not in seen:
            final_ids.append(did)

    if not final_ids:
        return {"ok": True, "updated_count": 0, "ordered_ids": []}

    now = utc_now()
    for idx, cid in enumerate(final_ids):
        await col.update_one({"_id": existing_map[cid]}, {"$set": {"order": idx, "updated_at": now}})

    invalidate_public_site_bundle_cache()
    await write_audit_log(
        db,
        action=f"{resource_type}.reorder",
        resource_type=resource_type,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Reordered {len(final_ids)} {resource_type} item(s)",
        metadata={"ordered_ids": final_ids[:50]},
        **get_request_meta(request),
    )
    return {"ok": True, "updated_count": len(final_ids), "ordered_ids": final_ids}


async def _fetch_public_site_bundle_bytes() -> tuple[bytes, str]:
    db = get_db()
    site_docs, services, packages, portfolio, testimonials, blogs = await asyncio.gather(
        db.site_content.find({"key": {"$in": list(ALLOWED_SITE_KEYS)}}).to_list(length=20),
        db.services.find({"is_active": True}).sort([("order", 1), ("created_at", -1)]).to_list(length=50),
        db.packages.find({"is_active": True}).sort([("order", 1), ("price", 1)]).to_list(length=50),
        db.portfolio.find({"is_published": True}).sort([("featured", -1), ("order", 1), ("created_at", -1)]).to_list(length=24),
        db.testimonials.find({"is_published": True}).sort([("order", 1), ("created_at", -1)]).to_list(length=24),
        db.blogs.find({"status": "published"}).sort([("published_at", -1), ("created_at", -1)]).to_list(length=50),
    )
    blogs = _sort_blogs_preserving_legacy(blogs)[:6]
    content = {d["key"]: d.get("data", {}) for d in site_docs}
    payload = {
        "site_content": content,
        "services": serialize_list(services),
        "packages": serialize_list(packages),
        "portfolio": serialize_list(portfolio),
        "testimonials": serialize_list(testimonials),
        "blogs": serialize_list(blogs),
    }
    body = json.dumps(payload, separators=(",", ":"), ensure_ascii=False, default=str).encode("utf-8")
    etag = f'"{hashlib.sha256(body).hexdigest()[:24]}"'
    return body, etag


@router.get("/public/site-bundle")
async def get_public_site_bundle(request: Request) -> Response:
    """Return public website configuration, featured services, portfolio, packages, blogs, and testimonials in one call."""
    global _bundle_cache_body, _bundle_cache_etag, _bundle_cache_expires_at
    ttl = max(0, get_settings().public_bundle_cache_ttl_seconds)
    if_none_match = request.headers.get("if-none-match")

    if ttl > 0:
        now = time.monotonic()
        if _bundle_cache_body is not None and _bundle_cache_etag is not None and now < _bundle_cache_expires_at:
            headers = _bundle_headers(_bundle_cache_etag, "HIT", ttl)
            if _etag_matches(if_none_match, _bundle_cache_etag):
                return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
            return Response(content=_bundle_cache_body, media_type="application/json", headers=headers)

        async with _bundle_cache_lock:
            now = time.monotonic()
            if _bundle_cache_body is not None and _bundle_cache_etag is not None and now < _bundle_cache_expires_at:
                headers = _bundle_headers(_bundle_cache_etag, "HIT", ttl)
                if _etag_matches(if_none_match, _bundle_cache_etag):
                    return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
                return Response(content=_bundle_cache_body, media_type="application/json", headers=headers)

            version_before = _bundle_cache_version
            body, etag = await _fetch_public_site_bundle_bytes()
            if _bundle_cache_version == version_before:
                _bundle_cache_body = body
                _bundle_cache_etag = etag
                _bundle_cache_expires_at = time.monotonic() + ttl
    else:
        body, etag = await _fetch_public_site_bundle_bytes()

    headers = _bundle_headers(etag, "MISS", ttl)
    if _etag_matches(if_none_match, etag):
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
    return Response(content=body, media_type="application/json", headers=headers)


@router.get("/site-content/{key}")
async def get_site_content(key: str) -> dict[str, object]:
    if key not in ALLOWED_SITE_KEYS:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Content key not found.")
    db = get_db()
    doc = await db.site_content.find_one({"key": key})
    if not doc:
        return {"key": key, "data": {}}
    out = serialize_doc(doc) or {"key": key, "data": {}}
    out.pop("updated_by", None)
    return out


@router.put("/site-content/{key}")
async def update_site_content(
    key: str,
    payload: SiteContentUpdatePayload,
    request: Request,
    actor: AuthenticatedUser = Depends(
        require_permission("content:write")
    ),
) -> dict[str, object]:
    # Enforce exact granular permission for SEO & business settings keys
    if key not in ALLOWED_SITE_KEYS:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown content key.")
    required = ALLOWED_SITE_KEYS[key]
    if not actor.has_permission(required):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"Requires '{required}' permission.")

    db = get_db()
    now = utc_now()
    await db.site_content.update_one(
        {"key": key},
        {"$set": {"key": key, "data": payload.data, "updated_at": now, "updated_by": actor.email}},
        upsert=True,
    )
    invalidate_public_site_bundle_cache()
    updated = await db.site_content.find_one({"key": key})
    await write_audit_log(
        db,
        action=f"site_content.update.{key}",
        resource_type="site_content",
        resource_id=key,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Updated site configuration '{key}'",
        **get_request_meta(request),
    )
    return serialize_doc(updated) or {}


# Dedicated SEO & Business Settings routes so Finance/Admin roles with seo:write or settings:write work cleanly
@router.put("/settings/seo")
async def update_seo_settings(
    payload: SiteContentUpdatePayload,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("seo:write")),
) -> dict[str, object]:
    db = get_db()
    now = utc_now()
    await db.site_content.update_one(
        {"key": "seo_settings"},
        {"$set": {"key": "seo_settings", "data": payload.data, "updated_at": now, "updated_by": actor.email}},
        upsert=True,
    )
    invalidate_public_site_bundle_cache()
    await write_audit_log(
        db,
        action="seo.update",
        resource_type="site_content",
        resource_id="seo_settings",
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary="Updated SEO settings",
        **get_request_meta(request),
    )
    updated = await db.site_content.find_one({"key": "seo_settings"})
    return serialize_doc(updated) or {}


@router.put("/settings/business")
async def update_business_settings(
    payload: SiteContentUpdatePayload,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("settings:write")),
) -> dict[str, object]:
    db = get_db()
    now = utc_now()
    await db.site_content.update_one(
        {"key": "business_settings"},
        {"$set": {"key": "business_settings", "data": payload.data, "updated_at": now, "updated_by": actor.email}},
        upsert=True,
    )
    invalidate_public_site_bundle_cache()
    await write_audit_log(
        db,
        action="settings.business_update",
        resource_type="site_content",
        resource_id="business_settings",
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary="Updated business settings",
        **get_request_meta(request),
    )
    updated = await db.site_content.find_one({"key": "business_settings"})
    return serialize_doc(updated) or {}


# -------------------- SERVICES --------------------


@router.get("/services")
async def list_services(
    include_inactive: bool = Query(default=False),
    category: str = Query(default=""),
    q: str = Query(default=""),
) -> dict[str, object]:
    db = get_db()
    query: dict[str, object] = {}
    if not include_inactive:
        query["is_active"] = True
    if category:
        query["category"] = category
    if q:
        rx = safe_regex(q)
        query["$or"] = [{"title": rx}, {"short_description": rx}, {"category": rx}]
    docs = await db.services.find(query).sort([("order", 1), ("created_at", -1)]).to_list(length=200)
    return {"items": serialize_list(docs)}


@router.post("/services/reorder")
async def reorder_services(
    payload: CatalogReorderPayload,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("services:write")),
) -> dict[str, object]:
    return await _reorder_catalog_collection("services", "service", payload.ordered_ids, actor, request)


@router.get("/services/{slug_or_id}")
async def get_service(
    slug_or_id: str,
    user: AuthenticatedUser | None = Depends(get_optional_user),
) -> dict[str, object]:
    db = get_db()
    doc = await db.services.find_one({"slug": slug_or_id})
    if not doc:
        try:
            doc = await db.services.find_one({"_id": parse_object_id(slug_or_id, "service")})
        except HTTPException:
            doc = None
    is_editor = bool(user and user.is_staff and user.has_permission("services:write"))
    if not doc or (not doc.get("is_active", False) and not is_editor):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Service not found.")
    packages = await db.packages.find({"service_id": str(doc["_id"]), "is_active": True}).sort("order", 1).to_list(length=20)
    out = serialize_doc(doc) or {}
    out["packages"] = serialize_list(packages)
    return out


@router.post("/services", status_code=status.HTTP_201_CREATED)
async def create_service(
    payload: ServicePayload,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("services:write")),
) -> dict[str, object]:
    db = get_db()
    slug = slugify(payload.slug or payload.title)
    if await db.services.find_one({"slug": slug}):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Service slug '{slug}' already exists.")
    now = utc_now()
    doc = {**payload.model_dump(), "slug": slug, "created_at": now, "updated_at": now}
    res = await db.services.insert_one(doc)
    doc["_id"] = res.inserted_id
    invalidate_public_site_bundle_cache()
    await write_audit_log(
        db,
        action="service.create",
        resource_type="service",
        resource_id=str(res.inserted_id),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Created service '{doc['title']}'",
        **get_request_meta(request),
    )
    return serialize_doc(doc) or {}


@router.patch("/services/{service_id}")
async def update_service(
    service_id: str,
    payload: ServicePayload,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("services:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(service_id, "service")
    existing = await db.services.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Service not found.")
    slug = slugify(payload.slug or payload.title)
    conflict = await db.services.find_one({"slug": slug, "_id": {"$ne": oid}})
    if conflict:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Service slug '{slug}' is already used.")
    updates = {**payload.model_dump(), "slug": slug, "updated_at": utc_now()}
    await db.services.update_one({"_id": oid}, {"$set": updates})
    invalidate_public_site_bundle_cache()
    updated = await db.services.find_one({"_id": oid})
    await write_audit_log(
        db,
        action="service.update",
        resource_type="service",
        resource_id=service_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Updated service '{updates['title']}'",
        **get_request_meta(request),
    )
    return serialize_doc(updated) or {}


@router.delete("/services/{service_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_service(
    service_id: str,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("services:write")),
) -> None:
    db = get_db()
    oid = parse_object_id(service_id, "service")
    res = await db.services.delete_one({"_id": oid})
    if res.deleted_count == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Service not found.")
    invalidate_public_site_bundle_cache()
    await write_audit_log(
        db,
        action="service.delete",
        resource_type="service",
        resource_id=service_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Deleted service {service_id}",
        **get_request_meta(request),
    )


# -------------------- PACKAGES --------------------


@router.get("/packages")
async def list_packages(include_inactive: bool = Query(default=False)) -> dict[str, object]:
    db = get_db()
    query = {} if include_inactive else {"is_active": True}
    docs = await db.packages.find(query).sort([("order", 1), ("price", 1)]).to_list(length=100)
    return {"items": serialize_list(docs)}


@router.post("/packages/reorder")
async def reorder_packages(
    payload: CatalogReorderPayload,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("packages:write")),
) -> dict[str, object]:
    return await _reorder_catalog_collection("packages", "package", payload.ordered_ids, actor, request)


@router.post("/packages", status_code=status.HTTP_201_CREATED)
async def create_package(
    payload: PackagePayload,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("packages:write")),
) -> dict[str, object]:
    db = get_db()
    slug = slugify(payload.slug or payload.name)
    if await db.packages.find_one({"slug": slug}):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Package slug already exists.")
    now = utc_now()
    doc = {**payload.model_dump(), "slug": slug, "created_at": now, "updated_at": now}
    res = await db.packages.insert_one(doc)
    doc["_id"] = res.inserted_id
    invalidate_public_site_bundle_cache()
    await write_audit_log(
        db,
        action="package.create",
        resource_type="package",
        resource_id=str(res.inserted_id),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Created package '{doc['name']}'",
        **get_request_meta(request),
    )
    return serialize_doc(doc) or {}


@router.patch("/packages/{package_id}")
async def update_package(
    package_id: str,
    payload: PackagePayload,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("packages:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(package_id, "package")
    if not await db.packages.find_one({"_id": oid}):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Package not found.")
    slug = slugify(payload.slug or payload.name)
    if await db.packages.find_one({"slug": slug, "_id": {"$ne": oid}}):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Package slug already in use.")
    updates = {**payload.model_dump(), "slug": slug, "updated_at": utc_now()}
    await db.packages.update_one({"_id": oid}, {"$set": updates})
    invalidate_public_site_bundle_cache()
    await write_audit_log(
        db,
        action="package.update",
        resource_type="package",
        resource_id=package_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Updated package '{updates['name']}'",
        **get_request_meta(request),
    )
    return serialize_doc(await db.packages.find_one({"_id": oid})) or {}


@router.delete("/packages/{package_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_package(
    package_id: str,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("packages:write")),
) -> None:
    db = get_db()
    res = await db.packages.delete_one({"_id": parse_object_id(package_id, "package")})
    if res.deleted_count == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Package not found.")
    invalidate_public_site_bundle_cache()
    await write_audit_log(
        db,
        action="package.delete",
        resource_type="package",
        resource_id=package_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Deleted package {package_id}",
        **get_request_meta(request),
    )


# -------------------- PORTFOLIO --------------------


@router.get("/portfolio")
async def list_portfolio(
    include_unpublished: bool = Query(default=False),
    category: str = Query(default=""),
) -> dict[str, object]:
    db = get_db()
    query: dict[str, object] = {}
    if not include_unpublished:
        query["is_published"] = True
    if category:
        query["category"] = category
    docs = await db.portfolio.find(query).sort([("featured", -1), ("order", 1), ("created_at", -1)]).to_list(length=100)
    return {"items": serialize_list(docs)}


@router.post("/portfolio/reorder")
async def reorder_portfolio(
    payload: CatalogReorderPayload,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("portfolio:write")),
) -> dict[str, object]:
    return await _reorder_catalog_collection("portfolio", "portfolio", payload.ordered_ids, actor, request)


@router.get("/portfolio/{slug_or_id}")
async def get_portfolio_item(
    slug_or_id: str,
    user: AuthenticatedUser | None = Depends(get_optional_user),
) -> dict[str, object]:
    db = get_db()
    doc = await db.portfolio.find_one({"slug": slug_or_id})
    if not doc:
        try:
            doc = await db.portfolio.find_one({"_id": parse_object_id(slug_or_id, "portfolio item")})
        except HTTPException:
            doc = None
    is_editor = bool(user and user.is_staff and user.has_permission("portfolio:write"))
    if not doc or (not doc.get("is_published", False) and not is_editor):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Portfolio item not found.")
    return serialize_doc(doc) or {}


@router.post("/portfolio", status_code=status.HTTP_201_CREATED)
async def create_portfolio_item(
    payload: PortfolioPayload,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("portfolio:write")),
) -> dict[str, object]:
    db = get_db()
    slug = slugify(payload.slug or payload.title)
    if await db.portfolio.find_one({"slug": slug}):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Portfolio slug already exists.")
    now = utc_now()
    doc = {**payload.model_dump(), "slug": slug, "created_at": now, "updated_at": now}
    res = await db.portfolio.insert_one(doc)
    doc["_id"] = res.inserted_id
    invalidate_public_site_bundle_cache()
    await write_audit_log(
        db,
        action="portfolio.create",
        resource_type="portfolio",
        resource_id=str(res.inserted_id),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Created portfolio item '{doc['title']}'",
        **get_request_meta(request),
    )
    return serialize_doc(doc) or {}


@router.patch("/portfolio/{item_id}")
async def update_portfolio_item(
    item_id: str,
    payload: PortfolioPayload,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("portfolio:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(item_id, "portfolio item")
    if not await db.portfolio.find_one({"_id": oid}):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Portfolio item not found.")
    slug = slugify(payload.slug or payload.title)
    if await db.portfolio.find_one({"slug": slug, "_id": {"$ne": oid}}):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Portfolio slug already in use.")
    updates = {**payload.model_dump(), "slug": slug, "updated_at": utc_now()}
    await db.portfolio.update_one({"_id": oid}, {"$set": updates})
    invalidate_public_site_bundle_cache()
    await write_audit_log(
        db,
        action="portfolio.update",
        resource_type="portfolio",
        resource_id=item_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Updated portfolio item '{updates['title']}'",
        **get_request_meta(request),
    )
    return serialize_doc(await db.portfolio.find_one({"_id": oid})) or {}


@router.delete("/portfolio/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_portfolio_item(
    item_id: str,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("portfolio:write")),
) -> None:
    db = get_db()
    res = await db.portfolio.delete_one({"_id": parse_object_id(item_id, "portfolio item")})
    if res.deleted_count == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Portfolio item not found.")
    invalidate_public_site_bundle_cache()
    await write_audit_log(
        db,
        action="portfolio.delete",
        resource_type="portfolio",
        resource_id=item_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Deleted portfolio item {item_id}",
        **get_request_meta(request),
    )


# -------------------- BLOGS --------------------


@router.get("/blogs")
async def list_blogs(
    include_drafts: bool = Query(default=False),
    category: str = Query(default=""),
    q: str = Query(default=""),
) -> dict[str, object]:
    db = get_db()
    query: dict[str, object] = {}
    if not include_drafts:
        query["status"] = "published"
    if category:
        query["category"] = category
    if q:
        rx = safe_regex(q)
        query["$or"] = [{"title": rx}, {"excerpt": rx}, {"tags": rx}]
    docs = await db.blogs.find(query).sort([("published_at", -1), ("created_at", -1)]).to_list(length=100)
    return {"items": serialize_list(_sort_blogs_preserving_legacy(docs))}


@router.post("/blogs/reorder")
async def reorder_blogs(
    payload: CatalogReorderPayload,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("blogs:write")),
) -> dict[str, object]:
    return await _reorder_catalog_collection("blogs", "blog", payload.ordered_ids, actor, request)


@router.get("/blogs/{slug_or_id}")
async def get_blog(
    slug_or_id: str,
    user: AuthenticatedUser | None = Depends(get_optional_user),
) -> dict[str, object]:
    db = get_db()
    doc = await db.blogs.find_one({"slug": slug_or_id})
    if not doc:
        try:
            doc = await db.blogs.find_one({"_id": parse_object_id(slug_or_id, "blog")})
        except HTTPException:
            doc = None
    is_editor = bool(user and user.is_staff and user.has_permission("blogs:write"))
    if not doc or (doc.get("status") != "published" and not is_editor):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Article not found.")
    return serialize_doc(doc) or {}


@router.post("/blogs", status_code=status.HTTP_201_CREATED)
async def create_blog(
    payload: BlogPayload,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("blogs:write")),
) -> dict[str, object]:
    db = get_db()
    slug = slugify(payload.slug or payload.title)
    if await db.blogs.find_one({"slug": slug}):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Article slug already exists.")
    now = utc_now()
    doc = {
        **payload.model_dump(),
        "slug": slug,
        "published_at": now if payload.status == "published" else None,
        "created_at": now,
        "updated_at": now,
    }
    res = await db.blogs.insert_one(doc)
    doc["_id"] = res.inserted_id
    invalidate_public_site_bundle_cache()
    await write_audit_log(
        db,
        action="blog.create",
        resource_type="blog",
        resource_id=str(res.inserted_id),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Created blog article '{doc['title']}'",
        **get_request_meta(request),
    )
    return serialize_doc(doc) or {}


@router.patch("/blogs/{blog_id}")
async def update_blog(
    blog_id: str,
    payload: BlogPayload,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("blogs:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(blog_id, "blog")
    existing = await db.blogs.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Article not found.")
    slug = slugify(payload.slug or payload.title)
    if await db.blogs.find_one({"slug": slug, "_id": {"$ne": oid}}):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Article slug already in use.")
    now = utc_now()
    published_at = existing.get("published_at")
    if payload.status == "published" and not published_at:
        published_at = now
    updates = {**payload.model_dump(), "slug": slug, "published_at": published_at, "updated_at": now}
    await db.blogs.update_one({"_id": oid}, {"$set": updates})
    invalidate_public_site_bundle_cache()
    await write_audit_log(
        db,
        action="blog.update",
        resource_type="blog",
        resource_id=blog_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Updated blog article '{updates['title']}'",
        **get_request_meta(request),
    )
    return serialize_doc(await db.blogs.find_one({"_id": oid})) or {}


@router.delete("/blogs/{blog_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_blog(
    blog_id: str,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("blogs:write")),
) -> None:
    db = get_db()
    res = await db.blogs.delete_one({"_id": parse_object_id(blog_id, "blog")})
    if res.deleted_count == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Article not found.")
    invalidate_public_site_bundle_cache()
    await write_audit_log(
        db,
        action="blog.delete",
        resource_type="blog",
        resource_id=blog_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Deleted blog article {blog_id}",
        **get_request_meta(request),
    )


# -------------------- TESTIMONIALS --------------------


@router.get("/testimonials")
async def list_testimonials(include_unpublished: bool = Query(default=False)) -> dict[str, object]:
    db = get_db()
    query = {} if include_unpublished else {"is_published": True}
    docs = await db.testimonials.find(query).sort([("order", 1), ("created_at", -1)]).to_list(length=100)
    return {"items": serialize_list(docs)}


@router.post("/testimonials/reorder")
async def reorder_testimonials(
    payload: CatalogReorderPayload,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("testimonials:write")),
) -> dict[str, object]:
    return await _reorder_catalog_collection("testimonials", "testimonial", payload.ordered_ids, actor, request)


@router.post("/testimonials", status_code=status.HTTP_201_CREATED)
async def create_testimonial(
    payload: TestimonialPayload,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("testimonials:write")),
) -> dict[str, object]:
    db = get_db()
    now = utc_now()
    doc = {**payload.model_dump(), "created_at": now, "updated_at": now}
    res = await db.testimonials.insert_one(doc)
    doc["_id"] = res.inserted_id
    invalidate_public_site_bundle_cache()
    await write_audit_log(
        db,
        action="testimonial.create",
        resource_type="testimonial",
        resource_id=str(res.inserted_id),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Added testimonial from '{doc['author_name']}'",
        **get_request_meta(request),
    )
    return serialize_doc(doc) or {}


@router.patch("/testimonials/{testimonial_id}")
async def update_testimonial(
    testimonial_id: str,
    payload: TestimonialPayload,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("testimonials:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(testimonial_id, "testimonial")
    if not await db.testimonials.find_one({"_id": oid}):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Testimonial not found.")
    updates = {**payload.model_dump(), "updated_at": utc_now()}
    await db.testimonials.update_one({"_id": oid}, {"$set": updates})
    invalidate_public_site_bundle_cache()
    return serialize_doc(await db.testimonials.find_one({"_id": oid})) or {}


@router.delete("/testimonials/{testimonial_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_testimonial(
    testimonial_id: str,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("testimonials:write")),
) -> None:
    db = get_db()
    res = await db.testimonials.delete_one({"_id": parse_object_id(testimonial_id, "testimonial")})
    if res.deleted_count == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Testimonial not found.")
    invalidate_public_site_bundle_cache()
    await write_audit_log(
        db,
        action="testimonial.delete",
        resource_type="testimonial",
        resource_id=testimonial_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Deleted testimonial {testimonial_id}",
        **get_request_meta(request),
    )
