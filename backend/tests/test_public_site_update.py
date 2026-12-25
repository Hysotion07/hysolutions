"""Regression checks for the 2.1 public/private boundary and bundle caching."""
import pytest

from app.core.config import get_settings
from app.core.security import hash_password, utc_now


async def _admin_headers(client, db) -> dict[str, str]:
    await db.users.insert_one({
        "full_name": "Cache Test Admin",
        "email": "cache-admin@hysolutions.co.in",
        "password_hash": hash_password("AdminPass123"),
        "role": "super_admin",
        "phone": "9876543210",
        "company_name": "HY Solution",
        "is_active": True,
        "email_verified": True,
        "token_version": 0,
        "created_at": utc_now(),
        "updated_at": utc_now(),
    })
    res = await client.post(
        "/api/v1/auth/login",
        json={"email": "cache-admin@hysolutions.co.in", "password": "AdminPass123"},
    )
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


@pytest.mark.asyncio
async def test_public_bundle_contains_only_published_site_data(test_ctx):
    client, db = test_ctx
    await db.site_content.insert_one({"key": "internal_only_test", "data": {"sentinel": "not public"}})
    await db.services.insert_one({"slug": "inactive-test-service", "is_active": False})
    await db.portfolio.insert_one({"slug": "unpublished-test-portfolio", "is_published": False})
    await db.blogs.insert_one({"slug": "draft-test-blog", "status": "draft"})
    response = await client.get('/api/v1/public/site-bundle')
    assert response.status_code == 200
    data = response.json()
    assert "internal_only_test" not in data['site_content']
    assert not any(s['slug'] == 'inactive-test-service' for s in data['services'])
    assert not any(s['slug'] == 'unpublished-test-portfolio' for s in data['portfolio'])
    assert not any(s['slug'] == 'draft-test-blog' for s in data['blogs'])
    assert (await client.get('/api/v1/analytics/dashboard')).status_code in (401, 403)
    assert (await client.get('/api/v1/roles')).status_code in (401, 403)
    assert (await client.get('/api/v1/users')).status_code in (401, 403)


@pytest.mark.asyncio
async def test_public_discovery_files_do_not_advertise_private_paths(test_ctx):
    client, _ = test_ctx
    for url in ('/robots.txt', '/sitemap.xml'):
        result = await client.get(url)
        assert result.status_code == 200
        assert '/admin' not in result.text
        assert '/portal' not in result.text


@pytest.mark.asyncio
async def test_public_bundle_cache_etag_and_invalidation(test_ctx):
    client, db = test_ctx
    headers = await _admin_headers(client, db)

    first = await client.get("/api/v1/public/site-bundle")
    assert first.status_code == 200
    assert first.headers.get("x-site-bundle-cache") == "MISS"
    assert "max-age=60" in first.headers.get("cache-control", "")
    assert "stale-while-revalidate=300" in first.headers.get("cache-control", "")
    etag_v1 = first.headers.get("etag")
    assert etag_v1

    second = await client.get("/api/v1/public/site-bundle")
    assert second.status_code == 200
    assert second.headers.get("x-site-bundle-cache") == "HIT"
    assert second.headers.get("etag") == etag_v1

    not_modified = await client.get("/api/v1/public/site-bundle", headers={"If-None-Match": etag_v1})
    assert not_modified.status_code == 304
    assert not_modified.content == b""
    assert not_modified.headers.get("x-site-bundle-cache") == "HIT"

    weak_match = await client.get("/api/v1/public/site-bundle", headers={"If-None-Match": f"W/{etag_v1}"})
    assert weak_match.status_code == 304

    # Updating site content immediately invalidates the cache.
    upd = await client.put(
        "/api/v1/site-content/home_content",
        headers=headers,
        json={"data": {"hero": {"title": "Updated Fast Title"}}},
    )
    assert upd.status_code == 200, upd.text

    after_cms = await client.get("/api/v1/public/site-bundle")
    assert after_cms.status_code == 200
    assert after_cms.headers.get("x-site-bundle-cache") == "MISS"
    assert after_cms.headers.get("etag") != etag_v1
    assert after_cms.json()["site_content"]["home_content"]["hero"]["title"] == "Updated Fast Title"

    # Creating, updating, and deleting a service each invalidate the cache.
    etag_v2 = after_cms.headers["etag"]
    created = await client.post(
        "/api/v1/services",
        headers=headers,
        json={
            "title": "Edge Performance Audit",
            "short_description": "Audit latency, caching, and bundle size.",
            "is_active": True,
        },
    )
    assert created.status_code == 201, created.text
    svc_id = created.json()["id"]

    after_create = await client.get("/api/v1/public/site-bundle")
    assert after_create.headers.get("x-site-bundle-cache") == "MISS"
    assert after_create.headers.get("etag") != etag_v2
    assert any(s["id"] == svc_id for s in after_create.json()["services"])

    # Confirm cache HIT again, then verify DELETE invalidates it.
    assert (await client.get("/api/v1/public/site-bundle")).headers.get("x-site-bundle-cache") == "HIT"
    deleted = await client.delete(f"/api/v1/services/{svc_id}", headers=headers)
    assert deleted.status_code == 204
    after_delete = await client.get("/api/v1/public/site-bundle")
    assert after_delete.headers.get("x-site-bundle-cache") == "MISS"
    assert not any(s["id"] == svc_id for s in after_delete.json()["services"])


@pytest.mark.asyncio
async def test_public_bundle_cache_can_be_disabled(test_ctx, monkeypatch):
    client, _ = test_ctx
    monkeypatch.setenv("PUBLIC_BUNDLE_CACHE_TTL_SECONDS", "0")
    get_settings.cache_clear()

    first = await client.get("/api/v1/public/site-bundle")
    second = await client.get("/api/v1/public/site-bundle")
    assert first.status_code == 200
    assert second.status_code == 200
    assert first.headers.get("x-site-bundle-cache") == "MISS"
    assert second.headers.get("x-site-bundle-cache") == "MISS"
    assert first.headers.get("cache-control") == "no-cache"
    get_settings.cache_clear()
