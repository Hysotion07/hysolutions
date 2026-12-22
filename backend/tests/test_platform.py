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

    async def _fake_reset_email(**kwargs):
        if kwargs.get("reset_url"):
            captured_urls.append(str(kwargs["reset_url"]))
        return True

    with patch("app.routers.auth.send_password_reset_email", new=_fake_reset_email):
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


@pytest.mark.asyncio
async def test_welcome_email_template_and_resend_delivery(test_ctx, monkeypatch):
    import httpx
    from bson import ObjectId
    from app.core.config import get_settings
    from app.services.notifications import render_welcome_email, send_welcome_email

    client, db = test_ctx

    # 1. Template escapes user input and includes navy-blue HY Solutions branding
    subject, html_body, text_body = render_welcome_email("<b>Alice</b> Doe")
    assert subject == "Welcome to HY Solutions!"
    assert "&lt;b&gt;Alice&lt;/b&gt;" in html_body
    assert "<b>Alice</b>" not in html_body
    assert "#101c35" in html_body
    assert "https://hysolutions.co.in/" in html_body
    assert "Website Development" in html_body
    assert "<b>Alice</b>" in text_body

    # 2. Configure Resend provider with fake key for mocked HTTP delivery
    monkeypatch.setenv("EMAIL_PROVIDER", "resend")
    monkeypatch.setenv("RESEND_API_KEY", "re_test_dummy_key")
    monkeypatch.setenv("RESEND_TEMPLATE_HY_WELCOME_VERIFIED", "")
    get_settings.cache_clear()

    sent_requests: list[dict] = []
    next_response = {"status_code": 200, "json": {"id": "re_email_123"}, "text": '{"id":"re_email_123"}'}

    class _FakeResp:
        def __init__(self, spec: dict):
            self.status_code = spec["status_code"]
            self._json = spec["json"]
            self.text = spec["text"]

        def json(self):
            return self._json

    class _FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url, headers=None, json=None):
            sent_requests.append({"url": url, "headers": headers or {}, "json": json or {}})
            return _FakeResp(next_response)

        async def request(self, method, url, headers=None, json=None):
            return await self.post(url, headers=headers, json=json)

    with patch("app.services.notifications.httpx.AsyncClient", _FakeAsyncClient), patch(
        "app.services.resend_client.httpx.AsyncClient", _FakeAsyncClient
    ):
        reg = await client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "Riya Sharma",
                "email": "riya@example.com",
                "password": "Password123",
                "phone": "9999911111",
            },
        )
        assert reg.status_code == 201, reg.text
        user_id = reg.json()["user"]["id"]

        # Welcome email must NOT fire before email verification
        verify_reqs = [r for r in sent_requests if r["json"].get("subject") == "Verify Your HY Solutions Email"]
        welcome_before = [r for r in sent_requests if "Welcome to HY Solutions" in str(r["json"].get("subject", ""))]
        assert len(verify_reqs) == 1
        assert len(welcome_before) == 0
        assert "VERIFY EMAIL ADDRESS" in verify_reqs[0]["json"]["html"]

        user_doc_pre = await db.users.find_one({"_id": ObjectId(user_id)})
        assert not user_doc_pre.get("welcome_email_sent")

        # Mark email_verified=True (simulating verified flow) and verify send_welcome_email triggers once
        await db.users.update_one({"_id": ObjectId(user_id)}, {"$set": {"email_verified": True}})
        sent_ok = await send_welcome_email(db, user_id=user_id, full_name="Riya Sharma", email="riya@example.com")
        assert sent_ok is True

        welcome_reqs = [r for r in sent_requests if "Welcome to HY Solutions" in str(r["json"].get("subject", ""))]
        assert len(welcome_reqs) == 1
        req = welcome_reqs[0]
        assert req["url"] == "https://api.resend.com/emails"
        assert req["headers"]["Authorization"] == "Bearer re_test_dummy_key"
        assert req["headers"]["Idempotency-Key"] == f"welcome-verified-{user_id}"
        assert req["json"]["from"] == "HY Solutions <welcome@hysolutions.co.in>"
        assert req["json"]["to"] == ["riya@example.com"]
        assert "Welcome to HY Solutions, Riya!" in req["json"]["html"]

        user_doc = await db.users.find_one({"_id": ObjectId(user_id)})
        assert user_doc["welcome_email_sent"] is True
        assert user_doc["welcome_email_id"] == "re_email_123"

        # 3. Duplicate send is skipped
        dup_sent = await send_welcome_email(db, user_id=user_id, full_name="Riya Sharma", email="riya@example.com")
        assert dup_sent is False
        assert len([r for r in sent_requests if "Welcome to HY Solutions" in str(r["json"].get("subject", ""))]) == 1

        # 4. Provider failure does not block verification or mark welcome_email_sent=True
        next_response = {"status_code": 403, "json": {"message": "Domain not verified"}, "text": '{"message":"Domain not verified"}'}
        reg_fail = await client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "Arjun Verma",
                "email": "arjun@example.com",
                "password": "Password123",
                "phone": "9999922222",
            },
        )
        assert reg_fail.status_code == 201, reg_fail.text
        fail_user_id = reg_fail.json()["user"]["id"]
        await db.users.update_one({"_id": ObjectId(fail_user_id)}, {"$set": {"email_verified": True}})
        fail_ok = await send_welcome_email(db, user_id=fail_user_id, full_name="Arjun Verma", email="arjun@example.com")
        assert fail_ok is False
        assert len([r for r in sent_requests if "Welcome to HY Solutions" in str(r["json"].get("subject", ""))]) == 2

        fail_doc = await db.users.find_one({"_id": ObjectId(fail_user_id)})
        assert not fail_doc.get("welcome_email_sent")

    assert httpx.AsyncClient is not _FakeAsyncClient


@pytest.mark.asyncio
async def test_account_system_avatar_verification_sessions_and_deletion(test_ctx):
    from app.services.notifications import render_password_reset_email

    client, _ = test_ctx

    # Verify branded password reset email template escapes input and includes required copy
    rp_subj, rp_html, rp_text = render_password_reset_email("<b>Maya</b> Rao", "https://hysolutions.co.in/reset-password?token=abc", 30)
    assert rp_subj == "Reset Your HY Solutions Password"
    assert "RESET MY PASSWORD" in rp_html
    assert "&lt;b&gt;Maya&lt;/b&gt;" in rp_html
    assert "30 minutes" in rp_html
    assert "https://hysolutions.co.in/reset-password?token=abc" in rp_text

    # Capture verification and alert emails
    captured_verify: list[str] = []
    captured_alerts: list[str] = []
    captured_pw_changed: list[str] = []

    async def _fake_verify(**kwargs):
        captured_verify.append(str(kwargs.get("verify_url", "")))
        return True

    async def _fake_alert(**kwargs):
        captured_alerts.append(str(kwargs.get("subject", "")))
        return True

    async def _fake_pw_changed(**kwargs):
        captured_pw_changed.append(str(kwargs.get("to_email", "")))
        return True

    with (
        patch("app.routers.auth.send_email_verification_email", new=_fake_verify),
        patch("app.routers.auth.send_security_alert_email", new=_fake_alert),
        patch("app.routers.auth.send_password_changed_email", new=_fake_pw_changed),
    ):
        reg_a = await client.post(
            "/api/v1/auth/register",
            json={"full_name": "Maya Rao", "email": "maya@example.com", "password": "Password123"},
            headers={"Origin": "http://localhost:5173", "User-Agent": "TestBrowser/1.0"},
        )
        assert reg_a.status_code == 201, reg_a.text
        a_tokens = reg_a.json()
        a_h = _auth(a_tokens["access_token"])

        reg_b = await client.post(
            "/api/v1/auth/register",
            json={"full_name": "Karan Gill", "email": "karan@example.com", "password": "Password123"},
        )
        assert reg_b.status_code == 201
        b_h = _auth(reg_b.json()["access_token"])

        # Update profile, avatar_config, theme_preference, notification_preferences
        patch_r = await client.patch(
            "/api/v1/auth/me",
            headers=a_h,
            json={
                "first_name": "Maya",
                "last_name": "Patel",
                "display_name": "Maya P.",
                "avatar_config": {
                    "preset": "studio_creator",
                    "style": "3d",
                    "skin_tone": "tan",
                    "hair_style": "bob",
                    "hair_color": "espresso",
                    "expression": "grin",
                    "clothing_style": "blazer",
                    "clothing_color": "royal",
                    "accessory": "round_glasses",
                    "background": "navy_glow",
                },
                "theme_preference": "dark",
                "notification_preferences": {
                    "account_alerts": True,
                    "product_updates": False,
                    "promotional_emails": True,
                    "newsletter": False,
                },
            },
        )
        assert patch_r.status_code == 200, patch_r.text
        updated = patch_r.json()
        assert updated["full_name"] == "Maya Patel"
        assert updated["display_name"] == "Maya P."
        assert updated["avatar_config"]["accessory"] == "round_glasses"
        assert updated["theme_preference"] == "dark"
        assert updated["notification_preferences"]["promotional_emails"] is True

        # Reject invalid avatar config
        bad_avatar = await client.patch(
            "/api/v1/auth/me",
            headers=a_h,
            json={"avatar_config": {"hair_style": "<script>alert(1)</script>"}},
        )
        assert bad_avatar.status_code == 422

        # Email verification flow + replay rejection + cooldown
        assert len(captured_verify) == 2  # Maya + Karan
        maya_v_token = captured_verify[0].split("token=", 1)[1]
        v_ok = await client.post("/api/v1/auth/verify-email", json={"token": maya_v_token})
        assert v_ok.status_code == 200
        assert (await client.post("/api/v1/auth/verify-email", json={"token": maya_v_token})).status_code == 400
        assert (await client.get("/api/v1/auth/me", headers=a_h)).json()["email_verified"] is True

        # Cooldown enforced on Karan's unverified resend
        r1 = await client.post("/api/v1/auth/send-verification", headers=b_h)
        assert r1.status_code == 200
        r2 = await client.post("/api/v1/auth/send-verification", headers=b_h)
        assert r2.status_code == 429

        # Forgot-password is non-enumerating for unknown email
        fp_unknown = await client.post("/api/v1/auth/forgot-password", json={"email": "nobody@example.com"})
        assert fp_unknown.status_code == 200
        assert "If an account exists" in fp_unknown.json()["message"]

        # Change password returns fresh tokens + triggers notification email
        cp = await client.post(
            "/api/v1/auth/change-password",
            headers=a_h,
            json={"current_password": "Password123", "new_password": "NewPassword99"},
        )
        assert cp.status_code == 200, cp.text
        assert cp.json().get("access_token")
        assert "maya@example.com" in captured_pw_changed
        a_h = _auth(cp.json()["access_token"])

        # Sessions listing never leaks token_hash & supports single revoke
        sess_r = await client.get(f"/api/v1/auth/sessions?refresh_token={cp.json()['refresh_token']}", headers=a_h)
        assert sess_r.status_code == 200
        sessions = sess_r.json()["items"]
        assert len(sessions) == 1
        assert "token_hash" not in sessions[0]
        assert sessions[0]["is_current"] is True

        # Account activity scoped strictly to current user
        act_a = (await client.get("/api/v1/auth/activity", headers=a_h)).json()["items"]
        assert any(i["action"] == "auth.profile_updated" for i in act_a)
        act_b = (await client.get("/api/v1/auth/activity", headers=b_h)).json()["items"]
        assert not any(i["action"] == "auth.profile_updated" for i in act_b)

        # Account deletion request validates password, prevents duplicates, and can be cancelled
        bad_del = await client.post("/api/v1/auth/account-deletion-request", headers=a_h, json={"current_password": "WrongPassword"})
        assert bad_del.status_code == 400
        ok_del = await client.post("/api/v1/auth/account-deletion-request", headers=a_h, json={"current_password": "NewPassword99", "reason": "No longer needed"})
        assert ok_del.status_code == 200
        dup_del = await client.post("/api/v1/auth/account-deletion-request", headers=a_h, json={"current_password": "NewPassword99"})
        assert dup_del.status_code == 409
        assert (await client.get("/api/v1/auth/me", headers=a_h)).json()["deletion_requested_at"] is not None
        cancel_del = await client.delete("/api/v1/auth/account-deletion-request", headers=a_h)
        assert cancel_del.status_code == 200
        assert (await client.get("/api/v1/auth/me", headers=a_h)).json()["deletion_requested_at"] is None

        # Revoke all sessions invalidates current token immediately
        rev_all = await client.post("/api/v1/auth/sessions/revoke-all", headers=a_h)
        assert rev_all.status_code == 200
        assert (await client.get("/api/v1/auth/me", headers=a_h)).status_code == 401
        assert len(captured_alerts) >= 2


@pytest.mark.asyncio
async def test_admin_delete_user_guards_and_cleanup(test_ctx):
    from bson import ObjectId

    client, db = test_ctx
    super_admin = await _create_staff_user(db, "owner@hysolutions.co.in", "super_admin")
    await _create_staff_user(db, "helper@hysolutions.co.in", "support_staff")
    super_id = str(super_admin["_id"])

    # Custom staff role with users:write (but not super_admin)
    await db.roles.insert_one(
        {
            "slug": "user_admin",
            "name": "User Admin",
            "description": "Manages regular users",
            "is_system": False,
            "is_staff": True,
            "permissions": ["users:read", "users:write"],
            "created_at": utc_now(),
            "updated_at": utc_now(),
        }
    )
    user_admin = await _create_staff_user(db, "useradmin@hysolutions.co.in", "user_admin")

    super_h = _auth((await _login(client, "owner@hysolutions.co.in", "AdminPass123"))["access_token"])
    support_h = _auth((await _login(client, "helper@hysolutions.co.in", "AdminPass123"))["access_token"])
    user_admin_h = _auth((await _login(client, "useradmin@hysolutions.co.in", "AdminPass123"))["access_token"])

    # Register target customer with active session, pending tokens, deletion request, and pending email job
    reg = await client.post(
        "/api/v1/auth/register",
        json={"full_name": "Delete Me", "email": "deleteme@example.com", "password": "Password123"},
    )
    assert reg.status_code == 201, reg.text
    target_tokens = reg.json()
    target_id = target_tokens["user"]["id"]
    target_h = _auth(target_tokens["access_token"])

    await client.post(
        "/api/v1/auth/account-deletion-request",
        headers=target_h,
        json={"current_password": "Password123", "reason": "Closing account"},
    )
    await db.password_reset_tokens.insert_one(
        {
            "user_id": target_id,
            "token_hash": "dummy_reset_hash",
            "used": False,
            "expires_at": utc_now(),
            "created_at": utc_now(),
        }
    )
    await db.email_jobs.insert_one(
        {
            "job_key": f"followup-1-{target_id}",
            "user_id": target_id,
            "status": "pending",
            "created_at": utc_now(),
            "updated_at": utc_now(),
        }
    )

    # Customer & staff without users:write are rejected
    assert (await client.delete(f"/api/v1/users/{target_id}", headers=target_h)).status_code == 403
    assert (await client.delete(f"/api/v1/users/{target_id}", headers=support_h)).status_code == 403

    # Self-delete rejected
    assert (await client.delete(f"/api/v1/users/{super_id}", headers=super_h)).status_code == 400

    # Non-super-admin with users:write cannot delete super_admin or themselves
    assert (await client.delete(f"/api/v1/users/{super_id}", headers=user_admin_h)).status_code == 403
    assert (await client.delete(f"/api/v1/users/{str(user_admin['_id'])}", headers=user_admin_h)).status_code == 400

    # Missing user returns 404
    assert (await client.delete(f"/api/v1/users/{ObjectId()}", headers=super_h)).status_code == 404

    # Valid delete succeeds (204) and cleans up auth/token/job/request state
    del_r = await client.delete(f"/api/v1/users/{target_id}", headers=super_h)
    assert del_r.status_code == 204, del_r.text

    # User is gone and cannot use old access/refresh tokens or log in
    assert await db.users.find_one({"_id": ObjectId(target_id)}) is None
    assert (await client.get("/api/v1/auth/me", headers=target_h)).status_code == 401
    assert (await client.post("/api/v1/auth/refresh", json={"refresh_token": target_tokens["refresh_token"]})).status_code == 401
    assert (await client.post("/api/v1/auth/login", json={"email": "deleteme@example.com", "password": "Password123"})).status_code == 401

    # Related tokens, jobs, and pending deletion request updated; audit log written
    assert await db.refresh_tokens.count_documents({"user_id": target_id, "revoked": False}) == 0
    assert await db.email_verification_tokens.count_documents({"user_id": target_id, "used": False}) == 0
    assert await db.password_reset_tokens.count_documents({"user_id": target_id, "used": False}) == 0
    job_doc = await db.email_jobs.find_one({"user_id": target_id})
    assert job_doc["status"] == "cancelled"
    assert job_doc["last_error"] == "user_deleted"
    req_doc = await db.account_deletion_requests.find_one({"user_id": target_id})
    assert req_doc["status"] == "completed"
    audit_doc = await db.audit_logs.find_one({"action": "user.delete", "resource_id": target_id})
    assert audit_doc is not None
    assert audit_doc["metadata"]["deleted_email"] == "deleteme@example.com"
    assert audit_doc["metadata"]["had_deletion_request"] is True

    # Deleting a non-last super_admin works; deleting the last remaining super_admin is blocked
    second_sa = await _create_staff_user(db, "owner2@hysolutions.co.in", "super_admin")
    second_sa_h = _auth((await _login(client, "owner2@hysolutions.co.in", "AdminPass123"))["access_token"])
    assert (await client.delete(f"/api/v1/users/{str(second_sa['_id'])}", headers=super_h)).status_code == 204
    assert await db.users.count_documents({"role": "super_admin"}) == 1
    assert (await client.delete(f"/api/v1/users/{super_id}", headers=super_h)).status_code == 400
    assert (await client.get("/api/v1/auth/me", headers=second_sa_h)).status_code == 401
