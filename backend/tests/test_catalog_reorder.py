from __future__ import annotations

import pytest

from app.core.security import hash_password, utc_now


async def _create_user(db, email: str, role: str, password: str = "PassWord123!") -> dict:
    doc = {
        "full_name": f"User {role}",
        "email": email,
        "password_hash": hash_password(password),
        "role": role,
        "phone": "9876543210",
        "company_name": "HY Test",
        "is_active": True,
        "email_verified": True,
        "token_version": 0,
        "created_at": utc_now(),
        "updated_at": utc_now(),
    }
    res = await db.users.insert_one(doc)
    doc["_id"] = res.inserted_id
    return doc


async def _auth(client, email: str, password: str = "PassWord123!") -> dict[str, str]:
    r = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.mark.asyncio
async def test_catalog_reorder_all_collections_and_rbac(test_ctx):
    client, db = test_ctx
    await _create_user(db, "admin-ord@hysolutions.co.in", "super_admin")
    await _create_user(db, "cust-ord@example.com", "customer")
    await _create_user(db, "sup-ord@hysolutions.co.in", "support_staff")

    admin_h = await _auth(client, "admin-ord@hysolutions.co.in")
    cust_h = await _auth(client, "cust-ord@example.com")
    sup_h = await _auth(client, "sup-ord@hysolutions.co.in")

    # Services
    s1 = (await client.post("/api/v1/services", headers=admin_h, json={"title": "Service A", "short_description": "First service item."})).json()
    s2 = (await client.post("/api/v1/services", headers=admin_h, json={"title": "Service B", "short_description": "Second service item."})).json()
    assert (await client.post("/api/v1/services/reorder", headers=cust_h, json={"ordered_ids": [s2["id"], s1["id"]]})).status_code == 403
    assert (await client.post("/api/v1/services/reorder", headers=sup_h, json={"ordered_ids": [s2["id"], s1["id"]]})).status_code == 403
    r_svc = await client.post("/api/v1/services/reorder", headers=admin_h, json={"ordered_ids": [s2["id"], s1["id"]]})
    assert r_svc.status_code == 200
    assert [x["id"] for x in (await client.get("/api/v1/services?include_inactive=true")).json()["items"]] == [s2["id"], s1["id"]]

    # Packages
    pk1 = (await client.post("/api/v1/packages", headers=admin_h, json={"name": "Starter", "price": 10000})).json()
    pk2 = (await client.post("/api/v1/packages", headers=admin_h, json={"name": "Growth", "price": 25000})).json()
    assert (await client.post("/api/v1/packages/reorder", headers=admin_h, json={"ordered_ids": [pk2["id"], pk1["id"]]})).status_code == 200
    assert [x["id"] for x in (await client.get("/api/v1/packages?include_inactive=true")).json()["items"]] == [pk2["id"], pk1["id"]]

    # Portfolio
    pf1 = (await client.post("/api/v1/portfolio", headers=admin_h, json={"title": "Case One", "summary": "First case study."})).json()
    pf2 = (await client.post("/api/v1/portfolio", headers=admin_h, json={"title": "Case Two", "summary": "Second case study."})).json()
    assert (await client.post("/api/v1/portfolio/reorder", headers=admin_h, json={"ordered_ids": [pf2["id"], pf1["id"]]})).status_code == 200
    assert [x["id"] for x in (await client.get("/api/v1/portfolio?include_unpublished=true")).json()["items"]] == [pf2["id"], pf1["id"]]

    # Blogs
    b1 = (await client.post("/api/v1/blogs", headers=admin_h, json={"title": "Post One", "excerpt": "First article excerpt.", "content": "Long enough blog post content one.", "status": "published"})).json()
    b2 = (await client.post("/api/v1/blogs", headers=admin_h, json={"title": "Post Two", "excerpt": "Second article excerpt.", "content": "Long enough blog post content two.", "status": "published"})).json()
    assert (await client.post("/api/v1/blogs/reorder", headers=admin_h, json={"ordered_ids": [b2["id"], b1["id"]]})).status_code == 200
    assert [x["id"] for x in (await client.get("/api/v1/blogs?include_drafts=true")).json()["items"]] == [b2["id"], b1["id"]]

    # Testimonials
    t1 = (await client.post("/api/v1/testimonials", headers=admin_h, json={"author_name": "Alice T", "quote": "Wonderful engineering delivery and care."})).json()
    t2 = (await client.post("/api/v1/testimonials", headers=admin_h, json={"author_name": "Bob T", "quote": "Fast turnaround and clear communication."})).json()
    assert (await client.post("/api/v1/testimonials/reorder", headers=admin_h, json={"ordered_ids": [t2["id"], t1["id"]]})).status_code == 200
    assert [x["id"] for x in (await client.get("/api/v1/testimonials?include_unpublished=true")).json()["items"]] == [t2["id"], t1["id"]]

    # Public site bundle reflects new order immediately (cache invalidated)
    bundle = (await client.get("/api/v1/public/site-bundle")).json()
    assert [x["id"] for x in bundle["services"]] == [s2["id"], s1["id"]]
    assert [x["id"] for x in bundle["packages"]] == [pk2["id"], pk1["id"]]
    assert [x["id"] for x in bundle["portfolio"]] == [pf2["id"], pf1["id"]]
    assert [x["id"] for x in bundle["blogs"]] == [b2["id"], b1["id"]]
    assert [x["id"] for x in bundle["testimonials"]] == [t2["id"], t1["id"]]
