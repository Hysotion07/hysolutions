from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from datetime import timedelta
from unittest.mock import patch

import pytest
from bson import ObjectId

from app.core.config import get_settings
from app.core.security import hash_password, utc_now
from app.services.email_automation import (
    build_unsubscribe_url,
    generate_unsubscribe_token,
    run_due_email_jobs,
    send_verified_welcome_email,
)
from app.services.email_templates import (
    EMAIL_TEMPLATES,
    build_template_variables,
    render_local_template,
    to_resend_template_variables,
    validate_safe_url,
)


class _MockResendTransport:
    """Reusable fake httpx.AsyncClient capturing outbound Resend REST requests."""

    def __init__(self) -> None:
        self.requests: list[dict] = []
        self.counter = 0
        self.next_status = 200
        self.next_error = "error"

    def make_client_cls(self):
        transport = self

        class _FakeResp:
            def __init__(self, status_code: int, payload: dict):
                self.status_code = status_code
                self._payload = payload
                self.text = json.dumps(payload)
                self.headers: dict[str, str] = {}

            def json(self):
                return self._payload

        class _FakeClient:
            def __init__(self, *args, **kwargs):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, exc_type, exc, tb):
                return False

            async def request(self, method, url, headers=None, json=None):
                transport.requests.append(
                    {"method": method, "url": url, "headers": headers or {}, "json": json or {}}
                )
                if transport.next_status >= 400:
                    return _FakeResp(transport.next_status, {"message": transport.next_error})
                transport.counter += 1
                if "/segments" in url or "/audiences" in url:
                    return _FakeResp(200, {"data": [{"id": "seg_123", "name": "General"}]})
                return _FakeResp(200, {"id": f"re_msg_{transport.counter}"})

            async def post(self, url, headers=None, json=None):
                return await self.request("POST", url, headers=headers, json=json)

        return _FakeClient


def _sign_svix(secret: str, svix_id: str, ts: int, body_bytes: bytes) -> dict[str, str]:
    raw_secret = secret[len("whsec_") :] if secret.startswith("whsec_") else secret
    key = base64.b64decode(raw_secret)
    signed = f"{svix_id}.{ts}.{body_bytes.decode('utf-8')}".encode("utf-8")
    sig = base64.b64encode(hmac.new(key, signed, hashlib.sha256).digest()).decode("ascii")
    return {
        "svix-id": svix_id,
        "svix-timestamp": str(ts),
        "svix-signature": f"v1,{sig}",
        "content-type": "application/json",
    }


async def _create_admin(db) -> dict[str, str]:
    from app.core.security import create_access_token

    res = await db.users.insert_one(
        {
            "full_name": "Super Admin",
            "first_name": "Super",
            "last_name": "Admin",
            "email": "admin@hysolutions.co.in",
            "password_hash": hash_password("AdminPass123"),
            "role": "super_admin",
            "is_active": True,
            "email_verified": True,
            "token_version": 0,
            "created_at": utc_now(),
            "updated_at": utc_now(),
        }
    )
    tok, _ = create_access_token(subject=str(res.inserted_id), role="super_admin", token_version=0, extra={"is_staff": True})
    return {"Authorization": f"Bearer {tok}"}


def _configure_resend(monkeypatch, *, webhook_secret: str = "whsec_dGVzdF9zZWNyZXRfa2V5XzMyX2J5dGVzX29r", cron_secret: str = "cron-test-secret-123"):
    monkeypatch.setenv("EMAIL_PROVIDER", "resend")
    monkeypatch.setenv("RESEND_API_KEY", "re_live_secret_never_store_in_db")
    monkeypatch.setenv("RESEND_WEBHOOK_SECRET", webhook_secret)
    monkeypatch.setenv("EMAIL_CRON_SECRET", cron_secret)
    monkeypatch.setenv("RESEND_AUDIENCE_ID", "seg_123")
    monkeypatch.setenv("RESEND_TEMPLATE_HY_WELCOME_VERIFIED", "tpl_welcome_real")
    monkeypatch.setenv("RESEND_TEMPLATE_HY_FOLLOWUP_01", "tpl_f1_real")
    monkeypatch.setenv("RESEND_TEMPLATE_HY_FOLLOWUP_02", "tpl_f2_real")
    monkeypatch.setenv("RESEND_TEMPLATE_HY_PROMOTION", "tpl_promo_real")
    monkeypatch.setenv("RESEND_TEMPLATE_HY_SERVICE_ANNOUNCEMENT", "tpl_service_real")
    monkeypatch.setenv("RESEND_TEMPLATE_HY_PASSWORD_CHANGED", "tpl_pw_real")
    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_1_and_2_welcome_after_verification_firebase_and_duplicate_prevention(test_ctx, monkeypatch):
    client, db = test_ctx
    _configure_resend(monkeypatch)
    fake = _MockResendTransport()

    with patch("app.services.resend_client.httpx.AsyncClient", fake.make_client_cls()):
        # Unverified Firebase token MUST be rejected with 403
        with patch("app.routers.auth.google_id_token.verify_firebase_token", return_value={"user_id": "fb_unv", "email": "unv@example.com", "email_verified": False}):
            r_unv = await client.post("/api/v1/auth/verify-firebase-email", json={"id_token": "x" * 30})
            assert r_unv.status_code == 403
            assert len(fake.requests) == 0

        # Invalid Firebase token MUST return 401
        with patch("app.routers.auth.google_id_token.verify_firebase_token", side_effect=ValueError("bad token")):
            r_bad = await client.post("/api/v1/auth/verify-firebase-email", json={"id_token": "y" * 30})
            assert r_bad.status_code == 401

        # Verified Firebase token sends hy-welcome-verified immediately using published template ID
        with patch(
            "app.routers.auth.google_id_token.verify_firebase_token",
            return_value={"user_id": "fb_ok_1", "email": "ananya@example.com", "name": "Ananya Iyer", "email_verified": True},
        ):
            r_ok = await client.post("/api/v1/auth/verify-firebase-email", json={"id_token": "z" * 30, "marketing_consent": True})
            assert r_ok.status_code == 200, r_ok.text
            body = r_ok.json()
            assert body["email_verified"] is True
            assert body["welcome_email_sent"] is True
            assert body["welcome_email_triggered_now"] is True
            uid = body["user_id"]

            # Second verification call MUST NOT send duplicate welcome email
            r_dup = await client.post("/api/v1/auth/verify-firebase-email", json={"id_token": "z" * 30})
            assert r_dup.status_code == 200
            assert r_dup.json()["welcome_email_sent"] is True
            assert r_dup.json()["welcome_email_triggered_now"] is False

        email_calls = [r for r in fake.requests if r["url"].endswith("/emails")]
        assert len(email_calls) == 1
        sent = email_calls[0]
        assert sent["json"]["template"]["id"] == "tpl_welcome_real"
        assert sent["json"]["template"]["variables"]["USER_FIRST_NAME"] == "Ananya"
        assert sent["json"]["template"]["variables"]["DASHBOARD_URL"] == "https://hysolutions.co.in/portal"
        assert sent["headers"]["Idempotency-Key"] == f"welcome-verified-{uid}"

        # Verify Firestore user doc tracks welcome status and scheduled Day 3 & Day 7 jobs
        user_doc = await db.users.find_one({"_id": ObjectId(uid)})
        assert user_doc["welcome_email_sent"] is True
        assert user_doc["welcome_email_id"] == "re_msg_1"
        assert user_doc["firebase_uid"] == "fb_ok_1"
        assert user_doc["marketing_consent"] is True
        assert await db.email_jobs.count_documents({"user_id": uid, "status": "pending"}) == 2

        # Never leak API key or raw ID token in Firestore email_logs
        log_doc = await db.email_logs.find_one({"user_id": uid})
        assert log_doc is not None
        assert "re_live_secret_never_store_in_db" not in json.dumps(log_doc, default=str)
        assert "z" * 30 not in json.dumps(user_doc, default=str)


@pytest.mark.asyncio
async def test_3_and_7_followups_and_unsubscribe_cancels_pending(test_ctx, monkeypatch):
    client, db = test_ctx
    _configure_resend(monkeypatch)
    fake = _MockResendTransport()

    with patch("app.services.resend_client.httpx.AsyncClient", fake.make_client_cls()):
        # Create two verified users: Alice (stays subscribed) and Bob (unsubscribes after Day 3)
        now = utc_now()
        alice_res = await db.users.insert_one(
            {
                "full_name": "Alice Nair",
                "email": "alice@example.com",
                "password_hash": hash_password("Password123"),
                "role": "customer",
                "is_active": True,
                "email_verified": True,
                "email_verified_at": now,
                "marketing_consent": True,
                "marketing_unsubscribed": False,
                "notification_preferences": {"account_alerts": True, "product_updates": True, "promotional_emails": True, "newsletter": False},
                "welcome_email_sent": False,
                "created_at": now,
                "updated_at": now,
            }
        )
        bob_res = await db.users.insert_one(
            {
                "full_name": "Bob Das",
                "email": "bob@example.com",
                "password_hash": hash_password("Password123"),
                "role": "customer",
                "is_active": True,
                "email_verified": True,
                "email_verified_at": now,
                "marketing_consent": True,
                "marketing_unsubscribed": False,
                "notification_preferences": {"account_alerts": True, "product_updates": True, "promotional_emails": True, "newsletter": False},
                "welcome_email_sent": False,
                "created_at": now,
                "updated_at": now,
            }
        )
        alice_id, bob_id = str(alice_res.inserted_id), str(bob_res.inserted_id)

        assert await send_verified_welcome_email(db, user_id=alice_id) is True
        assert await send_verified_welcome_email(db, user_id=bob_id) is True

        # Before Day 3: zero follow-ups sent
        early = await run_due_email_jobs(db, now_override=now + timedelta(hours=24))
        assert early["sent"] == 0

        # At Day 3 (+73h): both get hy-followup-01 once
        day3 = await run_due_email_jobs(db, now_override=now + timedelta(hours=73))
        assert day3["sent"] == 2
        # Repeat tick at Day 3 must NOT duplicate
        day3_dup = await run_due_email_jobs(db, now_override=now + timedelta(hours=74))
        assert day3_dup["sent"] == 0

        # Validate GET unsubscribe masking + tamper rejection
        bob_tok = generate_unsubscribe_token(email="bob@example.com", user_id=bob_id)
        assert (await client.get("/api/v1/emails/unsubscribe?token=invalid.tampered")).status_code == 400
        info = await client.get(f"/api/v1/emails/unsubscribe?token={bob_tok}")
        assert info.status_code == 200
        assert info.json()["valid"] is True
        assert info.json()["email_masked"] != "bob@example.com"

        # RFC 8058 One-Click POST unsubscribe cancels Bob's pending Day 7 follow-up!
        unsub = await client.post(
            f"/api/v1/emails/unsubscribe?token={bob_tok}",
            content="List-Unsubscribe=One-Click",
            headers={"content-type": "application/x-www-form-urlencoded"},
        )
        assert unsub.status_code == 200, unsub.text
        assert unsub.json()["cancelled_followups"] == 1

        bob_doc = await db.users.find_one({"_id": ObjectId(bob_id)})
        assert bob_doc["marketing_unsubscribed"] is True
        assert bob_doc["marketing_consent"] is False
        assert bob_doc["followup_cancelled"] is True
        assert bob_doc["notification_preferences"]["promotional_emails"] is False
        assert await db.email_suppression_list.find_one({"email": "bob@example.com"}) is not None

        # At Day 7 (+170h): ONLY Alice receives hy-followup-02!
        day7 = await run_due_email_jobs(db, now_override=now + timedelta(hours=170))
        assert day7["sent"] == 1

        email_calls = [r for r in fake.requests if r["url"].endswith("/emails")]
        f2_calls = [r for r in email_calls if r["json"]["template"]["id"] == "tpl_f2_real"]
        assert len(f2_calls) == 1
        assert f2_calls[0]["json"]["to"] == ["alice@example.com"]
        assert "List-Unsubscribe" in f2_calls[0]["json"]["headers"]
        assert f2_calls[0]["json"]["headers"]["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"


@pytest.mark.asyncio
async def test_4_5_6_admin_campaigns_test_send_schedule_and_security(test_ctx, monkeypatch):
    client, db = test_ctx
    _configure_resend(monkeypatch)
    fake = _MockResendTransport()
    admin_h = await _create_admin(db)

    # Regular customer without emails:read/write is blocked
    reg_c = await client.post(
        "/api/v1/auth/register",
        json={"full_name": "No Consent", "email": "noconsent@example.com", "password": "Password123", "marketing_consent": False},
    )
    cust_h = {"Authorization": f"Bearer {reg_c.json()['access_token']}"}
    assert (await client.get("/api/v1/emails/campaigns", headers=cust_h)).status_code == 403
    assert (await client.post("/api/v1/emails/cron/run")).status_code == 403

    # Consented customer
    await client.post(
        "/api/v1/auth/register",
        json={"full_name": "Opted In", "email": "optedin@example.com", "password": "Password123", "marketing_consent": True},
    )

    with patch("app.services.resend_client.httpx.AsyncClient", fake.make_client_cls()):
        # Reject dangerous URLs (javascript:)
        bad_camp = await client.post(
            "/api/v1/emails/campaigns",
            headers=admin_h,
            json={
                "name": "Bad XSS Campaign",
                "template_name": "hy-promotion",
                "subject": "Hi",
                "campaign_title": "Deal",
                "campaign_description": "Body",
                "campaign_url": "javascript:alert(1)",
            },
        )
        assert bad_camp.status_code == 400

        # Create valid promotional campaign
        created = await client.post(
            "/api/v1/emails/campaigns",
            headers=admin_h,
            json={
                "name": "Winter Web Offer",
                "campaign_type": "promotion",
                "template_name": "hy-promotion",
                "subject": "20% Off Custom Web Platforms",
                "campaign_title": "Launch Faster This Quarter",
                "campaign_description": "Upgrade your digital presence with HY Solutions.",
                "banner_url": "https://hysolutions.co.in/hy-solutions-logo.png",
                "campaign_url": "https://hysolutions.co.in/pricing",
                "button_text": "VIEW PACKAGES",
                "recipient_mode": "consented_all",
            },
        )
        assert created.status_code == 201, created.text
        cid = created.json()["id"]

        # Preview returns desktop HTML with banner & recipient consent counts
        prev = await client.post(f"/api/v1/emails/campaigns/{cid}/preview", headers=admin_h)
        assert prev.status_code == 200
        assert "hy-solutions-logo.png" in prev.json()["html"]
        assert prev.json()["recipient_preview"]["eligible"] == 1
        assert prev.json()["recipient_preview"]["skipped_no_consent"] >= 1

        # Test email sending works
        test_r = await client.post(
            f"/api/v1/emails/campaigns/{cid}/test-send",
            headers=admin_h,
            json={"to_email": "qa@hysolutions.co.in", "first_name": "QA"},
        )
        assert test_r.status_code == 200, test_r.text
        assert fake.requests[-1]["json"]["subject"].startswith("[TEST] ")
        assert fake.requests[-1]["json"]["template"]["id"] == "tpl_promo_real"

        # Sending without confirmation phrase MUST fail
        unconfirmed = await client.post(
            f"/api/v1/emails/campaigns/{cid}/send",
            headers=admin_h,
            json={"confirm": True, "confirmation_phrase": "NO"},
        )
        assert unconfirmed.status_code == 400

        # Schedule requires future UTC timestamp and confirmation
        past_dt = (utc_now() - timedelta(hours=1)).isoformat()
        assert (
            await client.post(
                f"/api/v1/emails/campaigns/{cid}/schedule",
                headers=admin_h,
                json={"scheduled_at": past_dt, "confirm": True, "confirmation_phrase": "SEND"},
            )
        ).status_code == 400

        future_dt = (utc_now() + timedelta(hours=2)).isoformat()
        sched = await client.post(
            f"/api/v1/emails/campaigns/{cid}/schedule",
            headers=admin_h,
            json={"scheduled_at": future_dt, "confirm": True, "confirmation_phrase": "SEND"},
        )
        assert sched.status_code == 200
        assert sched.json()["status"] == "scheduled"

        # Cron endpoint requires secret or emails:write
        assert (await client.post("/api/v1/emails/cron/run", headers={"X-Cron-Secret": "wrong"})).status_code == 403
        # Advance job scheduled_for to now and trigger via X-Cron-Secret
        await db.email_jobs.update_one({"campaign_id": cid}, {"$set": {"scheduled_for": utc_now() - timedelta(minutes=1)}})
        cron_r = await client.post("/api/v1/emails/cron/run", headers={"X-Cron-Secret": "cron-test-secret-123"})
        assert cron_r.status_code == 200
        assert cron_r.json()["sent"] == 1

        # Verify ONLY opted-in user received the campaign (noconsent@example.com excluded!)
        camp_logs = (await client.get(f"/api/v1/emails/campaigns/{cid}/logs", headers=admin_h)).json()["items"]
        prod_recipients = [l["email"] for l in camp_logs if l["category"] == "campaign"]
        assert prod_recipients == ["optedin@example.com"]


@pytest.mark.asyncio
async def test_8_and_9_failed_delivery_and_webhook_event_tracking(test_ctx, monkeypatch):
    client, db = test_ctx
    secret = "whsec_dGVzdF9zZWNyZXRfa2V5XzMyX2J5dGVzX29r"
    _configure_resend(monkeypatch, webhook_secret=secret)
    fake = _MockResendTransport()
    admin_h = await _create_admin(db)

    # Create user and test failed delivery handling
    u_res = await db.users.insert_one(
        {
            "full_name": "Dev Patel",
            "email": "dev@example.com",
            "password_hash": hash_password("Password123"),
            "role": "customer",
            "is_active": True,
            "email_verified": True,
            "welcome_email_sent": False,
            "created_at": utc_now(),
            "updated_at": utc_now(),
        }
    )
    uid = str(u_res.inserted_id)

    with patch("app.services.resend_client.httpx.AsyncClient", fake.make_client_cls()):
        # Simulate failure first
        fake.next_status = 500
        fake.next_error = "Temporary upstream error"
        assert await send_verified_welcome_email(db, user_id=uid) is False
        doc_fail = await db.users.find_one({"_id": ObjectId(uid)})
        assert not doc_fail.get("welcome_email_sent")
        assert "Temporary upstream error" in doc_fail.get("welcome_email_error", "")

        # Now recover and verify retry succeeds cleanly
        fake.next_status = 200
        assert await send_verified_welcome_email(db, user_id=uid) is True
        doc_ok = await db.users.find_one({"_id": ObjectId(uid)})
        assert doc_ok["welcome_email_sent"] is True
        resend_id = doc_ok["welcome_email_id"]

    # Webhook signature failures must be rejected
    delivered_payload = json.dumps({"type": "email.delivered", "data": {"email_id": resend_id, "to": ["dev@example.com"]}}).encode("utf-8")
    assert (await client.post("/api/v1/webhooks/resend", content=delivered_payload, headers={"content-type": "application/json"})).status_code == 400
    bad_headers = _sign_svix(secret, "msg_bad", int(time.time()) - 900, delivered_payload)
    assert (await client.post("/api/v1/webhooks/resend", content=delivered_payload, headers=bad_headers)).status_code == 400

    # Valid delivered webhook updates email_logs.delivery_status
    ok_headers = _sign_svix(secret, "msg_del_1", int(time.time()), delivered_payload)
    w_ok = await client.post("/api/v1/webhooks/resend", content=delivered_payload, headers=ok_headers)
    assert w_ok.status_code == 200, w_ok.text
    assert w_ok.json()["duplicate"] is False
    assert w_ok.json()["log_updated"] is True

    # Replay with same svix-id is deduplicated
    w_dup = await client.post("/api/v1/webhooks/resend", content=delivered_payload, headers=ok_headers)
    assert w_dup.status_code == 200
    assert w_dup.json()["duplicate"] is True

    # Hard bounce webhook marks failed & suppresses recipient + cancels pending follow-ups
    bounce_payload = json.dumps(
        {
            "type": "email.bounced",
            "data": {"email_id": resend_id, "to": ["dev@example.com"], "bounce": {"message": "Mailbox does not exist"}},
        }
    ).encode("utf-8")
    b_headers = _sign_svix(secret, "msg_bounce_1", int(time.time()), bounce_payload)
    b_res = await client.post("/api/v1/webhooks/resend", content=bounce_payload, headers=b_headers)
    assert b_res.status_code == 200

    logs = (await client.get("/api/v1/emails/logs?q=dev@example.com", headers=admin_h)).json()["items"]
    assert logs[0]["delivery_status"] == "bounced"
    assert logs[0]["status"] == "failed"
    assert "Mailbox does not exist" in (logs[0]["error_message"] or "")
    assert await db.email_suppression_list.find_one({"email": "dev@example.com"}) is not None
    assert await db.email_jobs.count_documents({"user_id": uid, "status": "pending"}) == 0


def test_10_mobile_responsive_templates_and_xss_escaping():
    assert len(EMAIL_TEMPLATES) == 6
    for name in EMAIL_TEMPLATES:
        subj, html_body, text_body = render_local_template(
            name,
            variables={
                "FIRST_NAME": "<script>alert(1)</script>",
                "CAMPAIGN_TITLE": "<b>Big Launch</b>",
                "CAMPAIGN_DESCRIPTION": "Line 1\n<img src=x onerror=alert(1)>",
                "CAMPAIGN_URL": "https://hysolutions.co.in/services",
                "BUTTON_TEXT": "Explore Now",
                "BANNER_URL": "",
                "UNSUBSCRIBE_URL": build_unsubscribe_url(email="test@example.com"),
            },
        )
        assert subj
        assert text_body
        # Branding & mobile email compatibility checks
        assert "#101C35" in html_body
        assert "#173B72" in html_body
        assert "#FFFFFF" in html_body
        assert 'name="viewport"' in html_body
        assert 'role="presentation"' in html_body
        assert "max-width: 620px" in html_body
        # Strict XSS escaping checks
        assert "<script>" not in html_body
        assert "&lt;script&gt;" in html_body
        assert "onerror=alert(1)" not in html_body or "&lt;img" in html_body
        # Ensure canonical -> Resend variable mapping avoids reserved FIRST_NAME / UNSUBSCRIBE_URL
        canon = build_template_variables(name, {"FIRST_NAME": "Aarav", "BANNER_URL": ""})
        mapped = to_resend_template_variables(canon)
        assert "FIRST_NAME" not in mapped
        assert "UNSUBSCRIBE_URL" not in mapped

    with pytest.raises(ValueError):
        validate_safe_url("javascript:alert(1)")
    with pytest.raises(ValueError):
        validate_safe_url("data:text/html,<script>alert(1)</script>")
