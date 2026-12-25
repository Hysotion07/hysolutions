"""Regression checks for the 2.1 public/private boundary."""
import pytest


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
