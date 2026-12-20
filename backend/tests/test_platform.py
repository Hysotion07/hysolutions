from __future__ import annotations

import json
import time
from unittest.mock import AsyncMock, patch

import pytest

from app.core.security import hash_password, utc_now
from app.services.cashfree import compute_cashfree_signature


async def _create_staff_user(db, email: str, role: str, password: str = "AdminPass123") -> dict:
    doc = {
        "full_name": f"Staff {role}",
        "email": email,
        "password_hash": hash_password(password),
        "role": role,
        "phone": "9876543210",
        "company_name": "HY Solution",
        "address": "",
        "gstin": "",
        "is_active": True,
        "email_verified": True,
        "token_version": 0,
        "created_at": utc_now(),
        "updated_at": utc_now(),
    }
    res = await db.users.insert_one(doc)
    doc["_id"] = res.inserted_id
    return doc


async def _login(client, email: str, password: str) -> dict:
    r = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return r.json()


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_health_and_seo_routes(test_ctx):
    client, _ = test_ctx
    h = await client.get("/api/v1/health")
    assert h.status_code == 200
    assert h.json()["status"] == "ok"
    assert h.json()["database_connected"] is True

    robots = await client.get("/robots.txt")
    assert robots.status_code == 200
    assert "Sitemap:" in robots.text

    sitemap = await client.get("/sitemap.xml")
    assert sitemap.status_code == 200
    assert "<urlset" in sitemap.text


@pytest.mark.asyncio
async def test_auth_lifecycle_and_rbac(test_ctx):
    client, db = test_ctx
    await _create_staff_user(db, "super@hysolutions.co.in", "super_admin")
    await _create_staff_user(db, "support@hysolutions.co.in", "support_staff")
    await _create_staff_user(db, "finance@hysolutions.co.in", "finance_admin")

    # Register customer A
    reg = await client.post(
        "/api/v1/auth/register",
        json={"full_name": "Alice Doe", "email": "alice@example.com", "password": "Password123", "phone": "9999988888"},
    )
    assert reg.status_code == 201, reg.text
    alice_tokens = reg.json()
    alice_h = _auth(alice_tokens["access_token"])

    # Duplicate register fails
    dup = await client.post(
        "/api/v1/auth/register",
        json={"full_name": "Alice Two", "email": "alice@example.com", "password": "Password123"},
    )
    assert dup.status_code == 409

    # Refresh token rotation
    ref = await client.post("/api/v1/auth/refresh", json={"refresh_token": alice_tokens["refresh_token"]})
    assert ref.status_code == 200
    old_reuse = await client.post("/api/v1/auth/refresh", json={"refresh_token": alice_tokens["refresh_token"]})
    assert old_reuse.status_code == 401

    # Customer cannot access admin analytics, roles, or users
    assert (await client.get("/api/v1/analytics/dashboard", headers=alice_h)).status_code == 403
    assert (await client.get("/api/v1/roles", headers=alice_h)).status_code == 403
    assert (await client.get("/api/v1/users", headers=alice_h)).status_code == 403

    # Support staff can read tickets/dashboard but cannot manage roles or refund payments
    sup_tok = (await _login(client, "support@hysolutions.co.in", "AdminPass123"))["access_token"]
    assert (await client.get("/api/v1/analytics/dashboard", headers=_auth(sup_tok))).status_code == 200
    assert (await client.get("/api/v1/roles", headers=_auth(sup_tok))).status_code == 403
    assert (await client.post("/api/v1/services", headers=_auth(sup_tok), json={"title": "X", "short_description": "Should fail"})).status_code == 403

    # Finance admin can access invoices/payments but not SEO settings
    fin_tok = (await _login(client, "finance@hysolutions.co.in", "AdminPass123"))["access_token"]
    assert (await client.get("/api/v1/invoices", headers=_auth(fin_tok))).status_code == 200
    assert (await client.put("/api/v1/settings/seo", headers=_auth(fin_tok), json={"data": {}})).status_code == 403

    # Super admin can create services & view roles
    sa_tok = (await _login(client, "super@hysolutions.co.in", "AdminPass123"))["access_token"]
    assert (await client.get("/api/v1/roles", headers=_auth(sa_tok))).status_code == 200
    assert (await client.get("/api/v1/audit-logs", headers=_auth(sa_tok))).status_code == 200

    # Forgot password -> reset password -> old password fails -> new password works -> token replay rejected
    captured_urls: list[str] = []

    async def _fake_email(**kwargs):
        if kwargs.get("action_url"):
            captured_urls.append(str(kwargs["action_url"]))
        return True

    with patch("app.routers.auth.send_email", new=_fake_email):
        fp = await client.post("/api/v1/auth/forgot-password", json={"email": "alice@example.com"}, headers={"Origin": "http://localhost:5173"})
    assert fp.status_code == 200
    assert len(captured_urls) == 1
    assert captured_urls[0].startswith("http://localhost:5173/reset-password?token=")
    raw_token = captured_urls[0].split("token=", 1)[1]

    rp = await client.post("/api/v1/auth/reset-password", json={"token": raw_token, "new_password": "NewPassword456"})
    assert rp.status_code == 200
    # Replay must fail
    assert (await client.post("/api/v1/auth/reset-password", json={"token": raw_token, "new_password": "OtherPassword789"})).status_code == 400
    # Old password fails, new password works
    assert (await client.post("/api/v1/auth/login", json={"email": "alice@example.com", "password": "Password123"})).status_code == 401
    assert (await client.post("/api/v1/auth/login", json={"email": "alice@example.com", "password": "NewPassword456"})).status_code == 200


@pytest.mark.asyncio
async def test_end_to_end_business_workflow_and_isolation(test_ctx):
    client, db = test_ctx
    await _create_staff_user(db, "admin@hysolutions.co.in", "super_admin")
    admin_tok = (await _login(client, "admin@hysolutions.co.in", "AdminPass123"))["access_token"]
    admin_h = _auth(admin_tok)

    # 1. Admin creates service, package, portfolio, blog
    svc_r = await client.post(
        "/api/v1/services",
        headers=admin_h,
        json={
            "title": "Cloud SaaS Platform",
            "category": "Web Engineering",
            "icon": "cloud",
            "short_description": "Full-stack multi-tenant SaaS engineering.",
            "starting_price": 75000,
        },
    )
    assert svc_r.status_code == 201, svc_r.text
    svc = svc_r.json()

    blog_r = await client.post(
        "/api/v1/blogs",
        headers=admin_h,
        json={
            "title": "Designing Material 3 Platforms",
            "excerpt": "How we harmonize Indigo tokens across web apps.",
            "content": "Material 3 gives teams a crisp, accessible foundation for scalable web products.",
            "status": "published",
        },
    )
    assert blog_r.status_code == 201

    sitemap = await client.get("/sitemap.xml")
    assert f"/services/{svc['slug']}" in sitemap.text
    assert f"/blog/{blog_r.json()['slug']}" in sitemap.text

    # 2. Register Customer A and Customer B
    reg_a = (
        await client.post(
            "/api/v1/auth/register",
            json={"full_name": "Customer A", "email": "customera@example.com", "password": "Password123", "phone": "9000000001"},
        )
    ).json()
    reg_b = (
        await client.post(
            "/api/v1/auth/register",
            json={"full_name": "Customer B", "email": "customerb@example.com", "password": "Password123", "phone": "9000000002"},
        )
    ).json()
    a_h = _auth(reg_a["access_token"])
    b_h = _auth(reg_b["access_token"])
    a_id = reg_a["user"]["id"]

    # 3. Customer A submits enquiry
    enq_r = await client.post(
        "/api/v1/enquiries",
        headers=a_h,
        json={
            "name": "Customer A",
            "email": "customera@example.com",
            "service_id": svc["id"],
            "subject": "Build our SaaS MVP",
            "message": "We need a full web platform with billing and customer portal.",
        },
    )
    assert enq_r.status_code == 201, enq_r.text
    enq_id = enq_r.json()["id"]

    # Customer B cannot see Customer A's enquiry
    assert (await client.get(f"/api/v1/enquiries/{enq_id}", headers=b_h)).status_code == 403

    # 4. Admin creates & sends quotation
    quo_r = await client.post(
        "/api/v1/quotations",
        headers=admin_h,
        json={
            "customer_id": a_id,
            "enquiry_id": enq_id,
            "service_id": svc["id"],
            "title": "SaaS MVP Development",
            "scope_summary": "Complete build including portal and billing.",
            "items": [{"description": "Core Platform Engineering", "quantity": 1, "unit_price": 100000}],
            "discount_amount": 0,
            "tax_rate_percent": 18,
            "advance_percent": 50,
            "send_immediately": True,
        },
    )
    assert quo_r.status_code == 201, quo_r.text
    quo = quo_r.json()
    assert quo["total_amount"] == 118000.0
    assert quo["advance_amount"] == 59000.0

    # Customer B cannot read or approve Customer A's quotation
    assert (await client.get(f"/api/v1/quotations/{quo['id']}", headers=b_h)).status_code == 403
    assert (await client.post(f"/api/v1/quotations/{quo['id']}/decision", headers=b_h, json={"decision": "approve"})).status_code == 403

    # Customer A approves quotation
    dec_r = await client.post(
        f"/api/v1/quotations/{quo['id']}/decision",
        headers=a_h,
        json={"decision": "approve", "notes": "Looks good, let us proceed!"},
    )
    assert dec_r.status_code == 200
    assert dec_r.json()["status"] == "approved"

    # 5. Customer A initiates Cashfree payment order (mocking external HTTP call)
    mock_cf_order = {
        "cf_order_id": "999888777",
        "payment_session_id": "session_mock_xyz",
        "order_status": "ACTIVE",
    }
    with patch("app.services.cashfree.CashfreeClient.create_order", new=AsyncMock(return_value=mock_cf_order)):
        pay_r = await client.post(
            "/api/v1/payments/orders",
            headers=a_h,
            json={"quotation_id": quo["id"], "payment_type": "advance"},
        )
    assert pay_r.status_code == 201, pay_r.text
    pay_data = pay_r.json()
    assert "cf_test_secret_key" not in json.dumps(pay_data)
    cf_order_local = pay_data["checkout"]["order_id"]
    payment_id = pay_data["payment"]["id"]

    # 6. Cashfree Webhook: invalid signature MUST be rejected (401)
    now_ts = str(int(time.time() * 1000))
    wh_body = json.dumps(
        {
            "type": "PAYMENT_SUCCESS_WEBHOOK",
            "data": {
                "order": {"order_id": cf_order_local, "order_amount": 59000},
                "payment": {"cf_payment_id": "CF_PAY_12345", "payment_group": "upi"},
            },
        }
    ).encode("utf-8")

    bad_wh = await client.post(
        "/api/v1/webhooks/cashfree",
        content=wh_body,
        headers={"x-webhook-signature": "invalid-sig", "x-webhook-timestamp": now_ts, "content-type": "application/json"},
    )
    assert bad_wh.status_code == 401

    # Valid signature processed ONCE, duplicate webhook is idempotent!
    valid_sig = compute_cashfree_signature(wh_body, now_ts, "cf_test_secret_key_for_hmac_signing")
    ok_wh1 = await client.post(
        "/api/v1/webhooks/cashfree",
        content=wh_body,
        headers={"x-webhook-signature": valid_sig, "x-webhook-timestamp": now_ts, "content-type": "application/json"},
    )
    assert ok_wh1.status_code == 200
    assert ok_wh1.json()["duplicate"] is False

    ok_wh2 = await client.post(
        "/api/v1/webhooks/cashfree",
        content=wh_body,
        headers={"x-webhook-signature": valid_sig, "x-webhook-timestamp": now_ts, "content-type": "application/json"},
    )
    assert ok_wh2.status_code == 200
    assert ok_wh2.json()["duplicate"] is True

    # 7. Verify advance payment auto-created project + milestones + PDF invoice!
    proj_list = (await client.get("/api/v1/projects", headers=a_h)).json()["items"]
    assert len(proj_list) == 1
    proj_id = proj_list[0]["id"]
    assert (await client.get(f"/api/v1/projects/{proj_id}", headers=b_h)).status_code == 403

    inv_list = (await client.get("/api/v1/invoices", headers=a_h)).json()["items"]
    assert len(inv_list) == 1
    inv_id = inv_list[0]["id"]
    assert (await client.get(f"/api/v1/invoices/{inv_id}/pdf", headers=b_h)).status_code == 403
    pdf_res = await client.get(f"/api/v1/invoices/{inv_id}/pdf", headers=a_h)
    assert pdf_res.status_code == 200
    assert pdf_res.content.startswith(b"%PDF")

    # 8. Private document validation & isolation
    bad_upload = await client.post(
        "/api/v1/documents/upload",
        headers=a_h,
        files={"file": ("fake.pdf", b"not a real pdf", "application/pdf")},
        data={"project_id": proj_id},
    )
    assert bad_upload.status_code == 400

    good_upload = await client.post(
        "/api/v1/documents/upload",
        headers=a_h,
        files={"file": ("brief.pdf", b"%PDF-1.4\n%test\n", "application/pdf")},
        data={"project_id": proj_id, "title": "Requirements Brief"},
    )
    assert good_upload.status_code == 201, good_upload.text
    doc_id = good_upload.json()["id"]
    assert (await client.get(f"/api/v1/documents/{doc_id}/download", headers=a_h)).status_code == 200
    assert (await client.get(f"/api/v1/documents/{doc_id}/download", headers=b_h)).status_code == 403

    # 9. Support ticket internal note hidden from customer
    tkt_r = await client.post(
        "/api/v1/tickets",
        headers=a_h,
        json={"subject": "Need API key help", "message": "Where should we share staging keys securely?", "project_id": proj_id},
    )
    assert tkt_r.status_code == 201
    tkt_id = tkt_r.json()["id"]
    await client.post(
        f"/api/v1/tickets/{tkt_id}/reply",
        headers=admin_h,
        json={"message": "Internal note: verify with ops first", "is_internal": True},
    )
    cust_tkt = (await client.get(f"/api/v1/tickets/{tkt_id}", headers=a_h)).json()
    assert len(cust_tkt["messages"]) == 1  # Internal note hidden!
    assert (await client.get(f"/api/v1/tickets/{tkt_id}", headers=b_h)).status_code == 403

    # 10. Refund flow via mocked Cashfree refund API
    with patch("app.services.cashfree.CashfreeClient.create_refund", new=AsyncMock(return_value={"cf_refund_id": "RF_1", "refund_status": "SUCCESS"})):
        ref_r = await client.post(
            f"/api/v1/payments/{payment_id}/refunds",
            headers=admin_h,
            json={"amount": 5000, "reason": "Scope adjustment"},
        )
    assert ref_r.status_code == 201, ref_r.text
    analytics = (await client.get("/api/v1/analytics/dashboard", headers=admin_h)).json()
    assert analytics["metrics"]["gross_revenue"] == 59000.0
    assert analytics["metrics"]["total_refunds"] == 5000.0
    assert analytics["metrics"]["net_revenue"] == 54000.0
