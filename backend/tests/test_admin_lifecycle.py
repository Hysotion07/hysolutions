from __future__ import annotations

import json
import time
from datetime import timedelta
from unittest.mock import AsyncMock, patch

import pytest

from app.core.security import hash_password, utc_now
from app.services.cashfree import compute_cashfree_signature


async def _create_user(db, email: str, role: str, password: str = "PassWord123!", name: str | None = None) -> dict:
    doc = {
        "full_name": name or f"User {role}",
        "email": email,
        "password_hash": hash_password(password),
        "role": role,
        "phone": "9876543210",
        "company_name": "HY Solution Test",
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


async def _auth_header(client, email: str, password: str = "PassWord123!") -> dict[str, str]:
    r = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def _audit_actions(db) -> list[str]:
    docs = await db.audit_logs.find({}).to_list(length=500)
    return [d["action"] for d in docs]


@pytest.mark.asyncio
async def test_quotation_edit_send_revise_supersede_and_delete_protection(test_ctx):
    client, db = test_ctx
    await _create_user(db, "manager@hysolutions.co.in", "manager")
    cust = await _create_user(db, "client@example.com", "customer", name="Client One")
    cust_id = str(cust["_id"])
    mgr_h = await _auth_header(client, "manager@hysolutions.co.in")
    cust_h = await _auth_header(client, "client@example.com")

    # 1. Create draft quotation
    create_r = await client.post(
        "/api/v1/quotations",
        headers=mgr_h,
        json={
            "customer_id": cust_id,
            "title": "Portal Redesign v1",
            "scope_summary": "Initial scope",
            "items": [{"description": "Design System", "quantity": 1, "unit_price": 50000}],
            "discount_amount": 0,
            "tax_rate_percent": 18,
            "advance_percent": 50,
            "send_immediately": False,
        },
    )
    assert create_r.status_code == 201, create_r.text
    q1 = create_r.json()
    q1_id = q1["id"]
    assert q1["status"] == "draft"
    assert q1["revision_number"] == 1
    assert q1["root_quotation_id"] == q1_id

    # 2. Customer MUST NOT see draft, even via ?status=draft bypass
    list_default = await client.get("/api/v1/quotations", headers=cust_h)
    assert list_default.status_code == 200
    assert list_default.json()["items"] == []
    list_bypass = await client.get("/api/v1/quotations?status=draft", headers=cust_h)
    assert list_bypass.status_code == 200
    assert list_bypass.json()["items"] == []
    assert (await client.get(f"/api/v1/quotations/{q1_id}", headers=cust_h)).status_code == 404

    # 3. Draft is directly editable
    patch_r = await client.patch(
        f"/api/v1/quotations/{q1_id}",
        headers=mgr_h,
        json={
            "title": "Portal Redesign v1 (Updated)",
            "items": [{"description": "Design + Dev", "quantity": 1, "unit_price": 60000}],
        },
    )
    assert patch_r.status_code == 200, patch_r.text
    assert patch_r.json()["total_amount"] == 70800.0

    # 4. Send draft via explicit /send endpoint
    send_r = await client.post(f"/api/v1/quotations/{q1_id}/send", headers=mgr_h, json={"notes": "Ready for review"})
    assert send_r.status_code == 200, send_r.text
    assert send_r.json()["status"] == "sent"
    assert send_r.json()["sent_at"] is not None

    # Customer can now see sent quotation
    cust_q = await client.get(f"/api/v1/quotations/{q1_id}", headers=cust_h)
    assert cust_q.status_code == 200

    # 5. Direct PATCH on issued 'sent' quote MUST be rejected (409)
    blocked_patch = await client.patch(
        f"/api/v1/quotations/{q1_id}",
        headers=mgr_h,
        json={"title": "Silent overwrite attempt"},
    )
    assert blocked_patch.status_code == 409
    assert "revision" in blocked_patch.json()["error"]["message"].lower()

    # Re-sending an already sent quote fails (409)
    assert (await client.post(f"/api/v1/quotations/{q1_id}/send", headers=mgr_h)).status_code == 409

    # 6. Create draft revision from sent quotation; original remains 'sent' until revision is sent
    rev_r = await client.post(
        f"/api/v1/quotations/{q1_id}/revise",
        headers=mgr_h,
        json={"reason": "Customer requested extra analytics module"},
    )
    assert rev_r.status_code == 201, rev_r.text
    q2 = rev_r.json()
    q2_id = q2["id"]
    assert q2["status"] == "draft"
    assert q2["revision_number"] == 2
    assert q2["parent_quotation_id"] == q1_id
    assert q2["root_quotation_id"] == q1_id
    assert (await client.get(f"/api/v1/quotations/{q1_id}", headers=mgr_h)).json()["status"] == "sent"

    # Cannot delete parent while active child revision exists (409)
    assert (await client.delete(f"/api/v1/quotations/{q1_id}", headers=mgr_h)).status_code == 409

    # Edit draft revision and send it -> unpaid parent becomes 'superseded'
    assert (
        await client.patch(
            f"/api/v1/quotations/{q2_id}",
            headers=mgr_h,
            json={"items": [{"description": "Design + Dev + Analytics", "quantity": 1, "unit_price": 80000}]},
        )
    ).status_code == 200
    send_q2 = await client.post(f"/api/v1/quotations/{q2_id}/send", headers=mgr_h, json={})
    assert send_q2.status_code == 200
    assert send_q2.json()["parent_superseded"] is True

    q1_after = (await client.get(f"/api/v1/quotations/{q1_id}", headers=mgr_h)).json()
    assert q1_after["status"] == "superseded"
    assert q1_after["superseded_by_id"] == q2_id

    # Superseded quote cannot be decided by customer, paid, revised, or deleted
    assert (
        await client.post(f"/api/v1/quotations/{q1_id}/decision", headers=cust_h, json={"decision": "approve"})
    ).status_code == 400
    assert (await client.post(f"/api/v1/quotations/{q1_id}/revise", headers=mgr_h)).status_code == 409
    assert (await client.delete(f"/api/v1/quotations/{q1_id}", headers=mgr_h)).status_code == 409
    assert (
        await client.post(
            "/api/v1/payments/orders",
            headers=cust_h,
            json={"quotation_id": q1_id, "payment_type": "advance"},
        )
    ).status_code == 409

    # 7. Customer approves q2, pays advance -> q2 protected from delete, revision preserves q2 & payments
    assert (
        await client.post(f"/api/v1/quotations/{q2_id}/decision", headers=cust_h, json={"decision": "approve"})
    ).status_code == 200
    assert (await client.patch(f"/api/v1/quotations/{q2_id}", headers=mgr_h, json={"title": "Tamper"})).status_code == 409

    mock_cf = {"cf_order_id": "CF_ORD_1", "payment_session_id": "sess_1", "order_status": "ACTIVE"}
    with patch("app.services.cashfree.CashfreeClient.create_order", new=AsyncMock(return_value=mock_cf)):
        pay_r = await client.post(
            "/api/v1/payments/orders",
            headers=cust_h,
            json={"quotation_id": q2_id, "payment_type": "advance"},
        )
    assert pay_r.status_code == 201, pay_r.text
    order_id = pay_r.json()["checkout"]["order_id"]
    now_ts = str(int(time.time() * 1000))
    wh_body = json.dumps(
        {
            "type": "PAYMENT_SUCCESS_WEBHOOK",
            "data": {
                "order": {"order_id": order_id, "order_amount": 47200},
                "payment": {"cf_payment_id": "CF_PAY_LC_1", "payment_group": "upi"},
            },
        }
    ).encode("utf-8")
    sig = compute_cashfree_signature(wh_body, now_ts, "cf_test_secret_key_for_hmac_signing")
    wh_r = await client.post(
        "/api/v1/webhooks/cashfree",
        content=wh_body,
        headers={"x-webhook-signature": sig, "x-webhook-timestamp": now_ts, "content-type": "application/json"},
    )
    assert wh_r.status_code == 200

    # q2 is now advance_paid with linked payment, invoice, project -> delete MUST return 409
    del_q2 = await client.delete(f"/api/v1/quotations/{q2_id}?reason=test", headers=mgr_h)
    assert del_q2.status_code == 409
    assert "payment" in del_q2.json()["error"]["message"].lower()

    # Revising an advance_paid quote keeps the original active even when the revision is sent
    q3_r = await client.post(f"/api/v1/quotations/{q2_id}/revise", headers=mgr_h, json={"reason": "Add-on scope"})
    assert q3_r.status_code == 201, q3_r.text
    assert q3_r.json()["revision_number"] == 3
    assert q3_r.json()["parent_has_financial_links"] is True
    assert "preserved" in q3_r.json()["warning"].lower()
    # A second revision from the same parent gets a strictly higher revision number (Rev 4)
    q4_r = await client.post(f"/api/v1/quotations/{q2_id}/revise", headers=mgr_h, json={"reason": "Alternate scope"})
    assert q4_r.status_code == 201, q4_r.text
    assert q4_r.json()["revision_number"] == 4
    # Reject empty line items list on draft PATCH (422)
    assert (await client.patch(f"/api/v1/quotations/{q4_r.json()['id']}", headers=mgr_h, json={"items": []})).status_code == 422
    # Clearing nullable valid_until on draft persists None
    assert (
        await client.patch(
            f"/api/v1/quotations/{q4_r.json()['id']}",
            headers=mgr_h,
            json={"valid_until": (utc_now() + timedelta(days=10)).isoformat()},
        )
    ).json()["valid_until"] is not None
    assert (
        await client.patch(f"/api/v1/quotations/{q4_r.json()['id']}", headers=mgr_h, json={"valid_until": None})
    ).json()["valid_until"] is None
    send_q3 = await client.post(f"/api/v1/quotations/{q3_r.json()['id']}/send", headers=mgr_h, json={})
    assert send_q3.status_code == 200
    assert send_q3.json()["parent_kept_active"] is True
    assert (await client.get(f"/api/v1/quotations/{q2_id}", headers=mgr_h)).json()["status"] == "advance_paid"

    # Linked auto-created project MUST be protected from deletion too
    proj_id = (await client.get("/api/v1/projects", headers=mgr_h)).json()["items"][0]["id"]
    assert (await client.delete(f"/api/v1/projects/{proj_id}", headers=mgr_h)).status_code == 409

    # 8. Audit trail covers send, revise, supersede
    actions = await _audit_actions(db)
    for expected in ["quotation.send", "quotation.revise", "quotation.supersede"]:
        assert expected in actions


@pytest.mark.asyncio
async def test_soft_delete_restore_analytics_and_progress(test_ctx):
    client, db = test_ctx
    await _create_user(db, "admin@hysolutions.co.in", "super_admin")
    cust = await _create_user(db, "cust2@example.com", "customer", name="Client Two")
    cust_id = str(cust["_id"])
    admin_h = await _auth_header(client, "admin@hysolutions.co.in")
    cust_h = await _auth_header(client, "cust2@example.com")

    # Quotation soft-delete & restore + analytics exclusion + expired approval block
    exp_q = await client.post(
        "/api/v1/quotations",
        headers=admin_h,
        json={
            "customer_id": cust_id,
            "title": "Expired Offer",
            "items": [{"description": "Audit", "quantity": 1, "unit_price": 10000}],
            "valid_until": (utc_now() - timedelta(days=2)).isoformat(),
            "send_immediately": True,
        },
    )
    assert exp_q.status_code == 201
    exp_id = exp_q.json()["id"]
    assert (
        await client.post(f"/api/v1/quotations/{exp_id}/decision", headers=cust_h, json={"decision": "approve"})
    ).status_code == 400

    assert (await client.get("/api/v1/analytics/dashboard", headers=admin_h)).json()["metrics"]["total_quotations"] == 1
    del_q = await client.delete(f"/api/v1/quotations/{exp_id}?reason=expired+cleanup", headers=admin_h)
    assert del_q.status_code == 200
    assert del_q.json()["is_deleted"] is True
    assert del_q.json()["previous_status"] == "sent"
    assert (await client.get("/api/v1/quotations", headers=admin_h)).json()["items"] == []
    assert len((await client.get("/api/v1/quotations?include_deleted=true", headers=admin_h)).json()["items"]) == 1
    assert (await client.get(f"/api/v1/quotations/{exp_id}", headers=cust_h)).status_code == 404
    assert (await client.get("/api/v1/analytics/dashboard", headers=admin_h)).json()["metrics"]["total_quotations"] == 0
    # Customer cannot bypass include_deleted
    assert (await client.get("/api/v1/quotations?include_deleted=true", headers=cust_h)).json()["items"] == []

    # Restore restores previous status 'sent'
    res_q = await client.post(f"/api/v1/quotations/{exp_id}/restore", headers=admin_h)
    assert res_q.status_code == 200
    assert res_q.json()["is_deleted"] is False
    assert res_q.json()["status"] == "sent"

    # Unlinked project + milestones + tasks soft-delete, progress recalc, restore
    prj_r = await client.post(
        "/api/v1/projects",
        headers=admin_h,
        json={"title": "Internal Tool", "customer_id": cust_id, "budget_amount": 25000},
    )
    assert prj_r.status_code == 201
    prj_id = prj_r.json()["id"]

    m1 = (
        await client.post(
            f"/api/v1/projects/{prj_id}/milestones",
            headers=admin_h,
            json={"title": "M1 Done", "amount": 10000, "status": "completed", "order": 1},
        )
    ).json()
    m2 = (
        await client.post(
            f"/api/v1/projects/{prj_id}/milestones",
            headers=admin_h,
            json={"title": "M2 Paid", "amount": 15000, "status": "pending", "order": 2},
        )
    ).json()
    assert (await client.get(f"/api/v1/projects/{prj_id}", headers=admin_h)).json()["progress_percent"] == 50

    # Deleting completed unpaid m1 drops progress to 0; restoring brings it back to 50
    assert (await client.delete(f"/api/v1/milestones/{m1['id']}?reason=duplicate", headers=admin_h)).status_code == 200
    assert (await client.get(f"/api/v1/projects/{prj_id}", headers=admin_h)).json()["progress_percent"] == 0
    assert (await client.patch(f"/api/v1/milestones/{m1['id']}", headers=admin_h, json={"title": "No"})).status_code == 409
    assert (await client.post(f"/api/v1/milestones/{m1['id']}/restore", headers=admin_h)).status_code == 200
    assert (await client.get(f"/api/v1/projects/{prj_id}", headers=admin_h)).json()["progress_percent"] == 50

    # Paid milestone cannot be deleted or have its amount changed
    from bson import ObjectId

    await db.milestones.update_one({"_id": ObjectId(m2["id"])}, {"$set": {"payment_status": "paid"}})
    assert (await client.delete(f"/api/v1/milestones/{m2['id']}", headers=admin_h)).status_code == 409
    assert (await client.patch(f"/api/v1/milestones/{m2['id']}", headers=admin_h, json={"amount": 999})).status_code == 409
    # Project containing paid milestone cannot be deleted
    assert (await client.delete(f"/api/v1/projects/{prj_id}", headers=admin_h)).status_code == 409

    # Create a second clean project for task & project soft-delete tests
    prj2_id = (
        await client.post("/api/v1/projects", headers=admin_h, json={"title": "Scratch Project", "customer_id": cust_id})
    ).json()["id"]
    t1 = (
        await client.post(
            f"/api/v1/projects/{prj2_id}/tasks",
            headers=admin_h,
            json={"title": "Write API docs", "status": "done"},
        )
    ).json()
    assert (await client.get(f"/api/v1/projects/{prj2_id}", headers=admin_h)).json()["progress_percent"] == 100
    assert (await client.delete(f"/api/v1/tasks/{t1['id']}?reason=moved", headers=admin_h)).status_code == 200
    assert (await client.get(f"/api/v1/projects/{prj2_id}", headers=admin_h)).json()["progress_percent"] == 0
    assert (await client.get("/api/v1/tasks?q=API", headers=admin_h)).json()["items"] == []
    assert len((await client.get("/api/v1/tasks?q=API&include_deleted=true", headers=admin_h)).json()["items"]) == 1
    assert (await client.post(f"/api/v1/tasks/{t1['id']}/restore", headers=admin_h)).status_code == 200
    assert (await client.get(f"/api/v1/projects/{prj2_id}", headers=admin_h)).json()["progress_percent"] == 100

    # Delete and restore clean project (and verify clearing nullable target_end_date / due_date)
    due_iso = (utc_now() + timedelta(days=5)).isoformat()
    assert (await client.patch(f"/api/v1/projects/{prj2_id}", headers=admin_h, json={"target_end_date": due_iso})).json()["target_end_date"] is not None
    assert (await client.patch(f"/api/v1/projects/{prj2_id}", headers=admin_h, json={"target_end_date": None})).json()["target_end_date"] is None
    assert (await client.patch(f"/api/v1/tasks/{t1['id']}", headers=admin_h, json={"due_date": due_iso})).json()["due_date"] is not None
    assert (await client.patch(f"/api/v1/tasks/{t1['id']}", headers=admin_h, json={"due_date": None})).json()["due_date"] is None
    assert (await client.delete(f"/api/v1/projects/{prj2_id}?reason=cancelled+draft", headers=admin_h)).status_code == 200
    assert (await client.get(f"/api/v1/projects/{prj2_id}", headers=cust_h)).status_code == 404
    assert (await client.patch(f"/api/v1/projects/{prj2_id}", headers=admin_h, json={"title": "Blocked"})).status_code == 409
    assert (await client.post(f"/api/v1/projects/{prj2_id}/restore", headers=admin_h)).status_code == 200

    # Support ticket soft-delete & restore retains full public + internal thread
    tkt_id = (
        await client.post(
            "/api/v1/tickets",
            headers=cust_h,
            json={"subject": "Billing question", "message": "Can you share the GST breakdown please?"},
        )
    ).json()["id"]
    await client.post(
        f"/api/v1/tickets/{tkt_id}/reply",
        headers=admin_h,
        json={"message": "Internal ops note", "is_internal": True},
    )
    assert (await client.get("/api/v1/analytics/dashboard", headers=admin_h)).json()["metrics"]["open_tickets"] == 1
    assert (await client.delete(f"/api/v1/tickets/{tkt_id}?reason=duplicate", headers=admin_h)).status_code == 200
    assert (await client.get(f"/api/v1/tickets/{tkt_id}", headers=cust_h)).status_code == 404
    assert (await client.post(f"/api/v1/tickets/{tkt_id}/reply", headers=admin_h, json={"message": "No"})).status_code == 409
    assert (await client.patch(f"/api/v1/tickets/{tkt_id}", headers=admin_h, json={"priority": "urgent"})).status_code == 409
    assert (await client.get("/api/v1/analytics/dashboard", headers=admin_h)).json()["metrics"]["open_tickets"] == 0
    restored_tkt = (await client.post(f"/api/v1/tickets/{tkt_id}/restore", headers=admin_h)).json()
    assert restored_tkt["is_deleted"] is False
    assert restored_tkt["status"] == "open"
    assert len(restored_tkt["messages"]) == 2

    actions = await _audit_actions(db)
    for expected in [
        "quotation.delete",
        "quotation.restore",
        "project.delete",
        "project.restore",
        "milestone.delete",
        "milestone.restore",
        "task.delete",
        "task.restore",
        "ticket.delete",
        "ticket.restore",
    ]:
        assert expected in actions


@pytest.mark.asyncio
async def test_rbac_enforcement_for_admin_lifecycle_actions(test_ctx):
    client, db = test_ctx
    await _create_user(db, "super@hysolutions.co.in", "super_admin")
    await _create_user(db, "finance@hysolutions.co.in", "finance_admin")
    await _create_user(db, "pm@hysolutions.co.in", "project_manager")
    await _create_user(db, "support@hysolutions.co.in", "support_staff")
    cust = await _create_user(db, "rbac-cust@example.com", "customer")
    cust_id = str(cust["_id"])

    super_h = await _auth_header(client, "super@hysolutions.co.in")
    fin_h = await _auth_header(client, "finance@hysolutions.co.in")
    pm_h = await _auth_header(client, "pm@hysolutions.co.in")
    sup_h = await _auth_header(client, "support@hysolutions.co.in")

    quo_id = (
        await client.post(
            "/api/v1/quotations",
            headers=super_h,
            json={
                "customer_id": cust_id,
                "title": "RBAC Test Quote",
                "items": [{"description": "Work", "quantity": 1, "unit_price": 10000}],
                "send_immediately": False,
            },
        )
    ).json()["id"]
    prj_id = (
        await client.post("/api/v1/projects", headers=super_h, json={"title": "RBAC Project", "customer_id": cust_id})
    ).json()["id"]
    task_id = (
        await client.post(f"/api/v1/projects/{prj_id}/tasks", headers=super_h, json={"title": "RBAC Task"})
    ).json()["id"]
    tkt_id = (
        await client.post(
            "/api/v1/tickets",
            headers=await _auth_header(client, "rbac-cust@example.com"),
            json={"subject": "RBAC Ticket", "message": "Checking role enforcement on delete and restore."},
        )
    ).json()["id"]

    # finance_admin has read-only access on quotations/projects/tasks (403 on writes)
    assert (await client.get(f"/api/v1/quotations/{quo_id}", headers=fin_h)).status_code == 200
    assert (await client.patch(f"/api/v1/quotations/{quo_id}", headers=fin_h, json={"title": "Nope"})).status_code == 403
    assert (await client.post(f"/api/v1/quotations/{quo_id}/send", headers=fin_h)).status_code == 403
    assert (await client.post(f"/api/v1/quotations/{quo_id}/revise", headers=fin_h)).status_code == 403
    assert (await client.delete(f"/api/v1/quotations/{quo_id}", headers=fin_h)).status_code == 403
    assert (await client.delete(f"/api/v1/projects/{prj_id}", headers=fin_h)).status_code == 403
    assert (await client.delete(f"/api/v1/tasks/{task_id}", headers=fin_h)).status_code == 403

    # project_manager cannot write/send/delete quotations, CAN delete/restore tasks & tickets
    assert (await client.post(f"/api/v1/quotations/{quo_id}/send", headers=pm_h)).status_code == 403
    assert (await client.delete(f"/api/v1/quotations/{quo_id}", headers=pm_h)).status_code == 403
    assert (await client.delete(f"/api/v1/tasks/{task_id}", headers=pm_h)).status_code == 200
    assert (await client.post(f"/api/v1/tasks/{task_id}/restore", headers=pm_h)).status_code == 200

    # support_staff cannot delete projects/tasks/quotations, CAN delete/restore tickets
    assert (await client.delete(f"/api/v1/quotations/{quo_id}", headers=sup_h)).status_code == 403
    assert (await client.delete(f"/api/v1/projects/{prj_id}", headers=sup_h)).status_code == 403
    assert (await client.delete(f"/api/v1/tasks/{task_id}", headers=sup_h)).status_code == 403
    assert (await client.delete(f"/api/v1/tickets/{tkt_id}", headers=sup_h)).status_code == 200
    assert (await client.post(f"/api/v1/tickets/{tkt_id}/restore", headers=sup_h)).status_code == 200


@pytest.mark.asyncio
async def test_document_access_blocked_on_soft_deleted_project(test_ctx):
    client, db = test_ctx
    await _create_user(db, "doc-admin@hysolutions.co.in", "super_admin")
    cust = await _create_user(db, "doc-cust@example.com", "customer", name="Doc Client")
    cust_id = str(cust["_id"])
    admin_h = await _auth_header(client, "doc-admin@hysolutions.co.in")
    cust_h = await _auth_header(client, "doc-cust@example.com")

    prj_id = (
        await client.post("/api/v1/projects", headers=admin_h, json={"title": "Doc Project", "customer_id": cust_id})
    ).json()["id"]

    upload_r = await client.post(
        "/api/v1/documents/upload",
        headers=cust_h,
        files={"file": ("specs.pdf", b"%PDF-1.4\n%specs\n", "application/pdf")},
        data={"project_id": prj_id, "title": "Project Specs"},
    )
    assert upload_r.status_code == 201, upload_r.text
    doc_id = upload_r.json()["id"]

    # Active project: customer can list and download
    assert len((await client.get("/api/v1/documents", headers=cust_h)).json()["items"]) == 1
    assert (await client.get(f"/api/v1/documents/{doc_id}/download", headers=cust_h)).status_code == 200

    # Soft-delete project: customer is blocked from list, download, upload, and delete
    assert (await client.delete(f"/api/v1/projects/{prj_id}?reason=archived", headers=admin_h)).status_code == 200
    assert (await client.get("/api/v1/documents", headers=cust_h)).json()["items"] == []
    assert (await client.get(f"/api/v1/documents/{doc_id}/download", headers=cust_h)).status_code == 404
    assert (await client.delete(f"/api/v1/documents/{doc_id}", headers=cust_h)).status_code == 404
    blocked_cust_upload = await client.post(
        "/api/v1/documents/upload",
        headers=cust_h,
        files={"file": ("more.pdf", b"%PDF-1.4\n%more\n", "application/pdf")},
        data={"project_id": prj_id, "title": "Blocked Upload"},
    )
    assert blocked_cust_upload.status_code == 404

    # Staff can still read/download archived project docs, but cannot upload onto deleted project (409)
    assert len((await client.get("/api/v1/documents", headers=admin_h)).json()["items"]) == 1
    assert (await client.get(f"/api/v1/documents/{doc_id}/download", headers=admin_h)).status_code == 200
    blocked_staff_upload = await client.post(
        "/api/v1/documents/upload",
        headers=admin_h,
        files={"file": ("staff.pdf", b"%PDF-1.4\n%staff\n", "application/pdf")},
        data={"project_id": prj_id, "title": "Blocked Staff Upload"},
    )
    assert blocked_staff_upload.status_code == 409

    # Restoring project restores customer list & download access
    assert (await client.post(f"/api/v1/projects/{prj_id}/restore", headers=admin_h)).status_code == 200
    assert len((await client.get("/api/v1/documents", headers=cust_h)).json()["items"]) == 1
    assert (await client.get(f"/api/v1/documents/{doc_id}/download", headers=cust_h)).status_code == 200


@pytest.mark.asyncio
async def test_concurrent_delete_vs_payment_project_and_auto_restore(test_ctx):
    from bson import ObjectId
    from app.services.workflow import handle_verified_payment_success

    client, db = test_ctx
    await _create_user(db, "conc-admin@hysolutions.co.in", "super_admin")
    cust_a = await _create_user(db, "conc-a@example.com", "customer", name="Client A")
    cust_b = await _create_user(db, "conc-b@example.com", "customer", name="Client B")
    a_id = str(cust_a["_id"])
    b_id = str(cust_b["_id"])
    admin_h = await _auth_header(client, "conc-admin@hysolutions.co.in")
    a_h = await _auth_header(client, "conc-a@example.com")

    # 1. Create and approve quote for Customer A
    q1 = (
        await client.post(
            "/api/v1/quotations",
            headers=admin_h,
            json={
                "customer_id": a_id,
                "title": "Race Test Quote",
                "items": [{"description": "Build", "quantity": 1, "unit_price": 20000}],
                "send_immediately": True,
            },
        )
    ).json()
    q1_id = q1["id"]
    assert (await client.post(f"/api/v1/quotations/{q1_id}/decision", headers=a_h, json={"decision": "approve"})).status_code == 200

    # Cross-customer quotation link rejected on create_project
    assert (
        await client.post(
            "/api/v1/projects",
            headers=admin_h,
            json={"title": "Wrong Customer", "customer_id": b_id, "quotation_id": q1_id},
        )
    ).status_code == 400

    # 2. If quote is soft-deleted while Cashfree create_order is in flight, payment order aborts (409) with no dangling row
    async def delete_during_cf(**_kwargs):
        await db.quotations.update_one({"_id": ObjectId(q1_id)}, {"$set": {"is_deleted": True, "previous_status": "approved"}})
        return {"cf_order_id": "CF_RACE_1", "payment_session_id": "sess_race", "order_status": "ACTIVE"}

    with patch("app.services.cashfree.CashfreeClient.create_order", new=AsyncMock(side_effect=delete_during_cf)):
        race_pay = await client.post(
            "/api/v1/payments/orders",
            headers=a_h,
            json={"quotation_id": q1_id, "payment_type": "advance"},
        )
    assert race_pay.status_code == 409
    assert await db.payments.count_documents({"quotation_id": q1_id}) == 0

    # Deleted quote also cannot be linked when creating a project
    assert (
        await client.post(
            "/api/v1/projects",
            headers=admin_h,
            json={"title": "Deleted Quote Link", "customer_id": a_id, "quotation_id": q1_id},
        )
    ).status_code == 409

    # Restore q1
    assert (await client.post(f"/api/v1/quotations/{q1_id}/restore", headers=admin_h)).status_code == 200

    # 3. Compensating rollback: if a payment slips in immediately after delete_quotation marks is_deleted=True,
    # delete_quotation rolls back is_deleted=False and returns 409.
    class _ColProxy:
        def __init__(self, inner, on_soft_delete):
            self._inner = inner
            self._on_soft_delete = on_soft_delete
            self._injected = False

        async def update_one(self, query, update, *args, **kwargs):
            res = await self._inner.update_one(query, update, *args, **kwargs)
            if not self._injected and update.get("$set", {}).get("is_deleted") is True:
                self._injected = True
                await self._on_soft_delete()
            return res

        def __getattr__(self, name):
            return getattr(self._inner, name)

    class _DbProxy:
        def __init__(self, inner, overrides):
            self._inner = inner
            self._overrides = overrides

        def __getattr__(self, name):
            if name in self._overrides:
                return self._overrides[name]
            return getattr(self._inner, name)

    async def inject_quote_payment():
        await db.payments.insert_one(
            {
                "payment_number": "PAY-RACE-001",
                "customer_id": a_id,
                "quotation_id": q1_id,
                "amount": 11800.0,
                "currency": "INR",
                "status": "pending",
                "created_at": utc_now(),
                "updated_at": utc_now(),
            }
        )

    wrapped_q_db = _DbProxy(db, {"quotations": _ColProxy(db.quotations, inject_quote_payment)})
    with patch("app.routers.quotations.get_db", return_value=wrapped_q_db):
        del_race = await client.delete(f"/api/v1/quotations/{q1_id}", headers=admin_h)
    assert wrapped_q_db._overrides["quotations"]._injected is True
    assert del_race.status_code == 409
    q1_after_rollback = await db.quotations.find_one({"_id": ObjectId(q1_id)})
    assert q1_after_rollback["is_deleted"] is False

    # 4. Compensating rollback for delete_project and delete_milestone
    prj_r = (
        await client.post("/api/v1/projects", headers=admin_h, json={"title": "Rollback Project", "customer_id": a_id})
    ).json()
    prj_id = prj_r["id"]
    ms_r = (
        await client.post(f"/api/v1/projects/{prj_id}/milestones", headers=admin_h, json={"title": "Payable MS", "amount": 5000})
    ).json()
    ms_id = ms_r["id"]

    async def inject_prj_invoice():
        await db.invoices.insert_one(
            {
                "invoice_number": "INV-RACE-001",
                "customer_id": a_id,
                "project_id": prj_id,
                "status": "issued",
                "total_amount": 5000.0,
                "amount_paid": 0.0,
                "created_at": utc_now(),
            }
        )

    wrapped_p_db = _DbProxy(db, {"projects": _ColProxy(db.projects, inject_prj_invoice)})
    with patch("app.routers.projects.get_db", return_value=wrapped_p_db):
        assert (await client.delete(f"/api/v1/projects/{prj_id}", headers=admin_h)).status_code == 409
    assert wrapped_p_db._overrides["projects"]._injected is True
    assert (await db.projects.find_one({"_id": ObjectId(prj_id)}))["is_deleted"] is False

    async def inject_ms_payment():
        await db.payments.insert_one(
            {
                "payment_number": "PAY-MS-RACE",
                "customer_id": a_id,
                "project_id": prj_id,
                "milestone_id": ms_id,
                "amount": 5000.0,
                "currency": "INR",
                "status": "pending",
                "created_at": utc_now(),
                "updated_at": utc_now(),
            }
        )

    wrapped_m_db = _DbProxy(db, {"milestones": _ColProxy(db.milestones, inject_ms_payment)})
    with patch("app.routers.projects.get_db", return_value=wrapped_m_db):
        assert (await client.delete(f"/api/v1/milestones/{ms_id}", headers=admin_h)).status_code == 409
    assert wrapped_m_db._overrides["milestones"]._injected is True
    assert (await db.milestones.find_one({"_id": ObjectId(ms_id)}))["is_deleted"] is False

    # 5. Verified real payment auto-restores soft-deleted quotation/project/milestone so paid money is never hidden
    await db.quotations.update_one({"_id": ObjectId(q1_id)}, {"$set": {"is_deleted": True, "previous_status": "approved"}})
    await db.projects.update_one({"_id": ObjectId(prj_id)}, {"$set": {"is_deleted": True, "previous_status": "planning"}})
    await db.milestones.update_one({"_id": ObjectId(ms_id)}, {"$set": {"is_deleted": True}})
    pay_doc = {
        "payment_number": "PAY-VERIFIED-RESTORE",
        "customer_id": a_id,
        "quotation_id": q1_id,
        "project_id": prj_id,
        "milestone_id": ms_id,
        "payment_type": "milestone",
        "description": "Verified settlement",
        "amount": 5000.0,
        "currency": "INR",
        "status": "paid",
        "paid_at": utc_now(),
        "created_at": utc_now(),
        "updated_at": utc_now(),
    }
    p_ins = await db.payments.insert_one(pay_doc)
    pay_doc["_id"] = p_ins.inserted_id
    await handle_verified_payment_success(db, pay_doc, source="webhook")

    assert (await db.quotations.find_one({"_id": ObjectId(q1_id)}))["is_deleted"] is False
    assert (await db.projects.find_one({"_id": ObjectId(prj_id)}))["is_deleted"] is False
    assert (await db.milestones.find_one({"_id": ObjectId(ms_id)}))["is_deleted"] is False
    audit_actions = await _audit_actions(db)
    assert audit_actions.count("payment.auto_restore_deleted_target") == 3


@pytest.mark.asyncio
async def test_project_manager_assignment_eligibility_rbac_and_history(test_ctx):
    from bson import ObjectId

    client, db = test_ctx
    super_u = await _create_user(db, "pm-super@hysolutions.co.in", "super_admin", name="Super Lead")
    mgr_u = await _create_user(db, "pm-ops@hysolutions.co.in", "manager", name="Ops Manager")
    pm1 = await _create_user(db, "pm-one@hysolutions.co.in", "project_manager", name="Meera PM")
    pm2 = await _create_user(db, "pm-two@hysolutions.co.in", "project_manager", name="Vikram PM")
    inactive_pm = await _create_user(db, "pm-off@hysolutions.co.in", "project_manager", name="Inactive PM")
    await db.users.update_one({"_id": inactive_pm["_id"]}, {"$set": {"is_active": False}})
    fin_u = await _create_user(db, "pm-fin@hysolutions.co.in", "finance_admin", name="Finance Viewer")
    sup_u = await _create_user(db, "pm-sup@hysolutions.co.in", "support_staff", name="Support Staff")
    cust_u = await _create_user(db, "pm-cust@example.com", "customer", name="Customer X")

    super_h = await _auth_header(client, "pm-super@hysolutions.co.in")
    pm1_h = await _auth_header(client, "pm-one@hysolutions.co.in")
    fin_h = await _auth_header(client, "pm-fin@hysolutions.co.in")
    sup_h = await _auth_header(client, "pm-sup@hysolutions.co.in")
    cust_h = await _auth_header(client, "pm-cust@example.com")

    pm1_id, pm2_id, cust_id = str(pm1["_id"]), str(pm2["_id"]), str(cust_u["_id"])

    # 1. Eligible managers endpoint enforces projects:write & returns ONLY active eligible PM staff
    assert (await client.get("/api/v1/projects/eligible-managers", headers=cust_h)).status_code == 403
    assert (await client.get("/api/v1/projects/eligible-managers", headers=fin_h)).status_code == 403
    assert (await client.get("/api/v1/projects/eligible-managers", headers=sup_h)).status_code == 403

    elig_r = await client.get("/api/v1/projects/eligible-managers", headers=pm1_h)
    assert elig_r.status_code == 200
    elig_ids = {m["id"] for m in elig_r.json()["items"]}
    assert {str(super_u["_id"]), str(mgr_u["_id"]), pm1_id, pm2_id} == elig_ids
    assert str(inactive_pm["_id"]) not in elig_ids
    assert str(fin_u["_id"]) not in elig_ids
    assert str(sup_u["_id"]) not in elig_ids
    assert cust_id not in elig_ids

    # 2. Reject ineligible assignees & unknown ID on create_project
    for bad_id in (cust_id, str(fin_u["_id"]), str(sup_u["_id"]), str(inactive_pm["_id"])):
        bad_r = await client.post(
            "/api/v1/projects",
            headers=super_h,
            json={"title": "Bad Assign", "customer_id": cust_id, "manager_id": bad_id},
        )
        assert bad_r.status_code == 400, (bad_id, bad_r.text)
    assert (
        await client.post(
            "/api/v1/projects",
            headers=super_h,
            json={"title": "Missing Assign", "customer_id": cust_id, "manager_id": str(ObjectId())},
        )
    ).status_code == 404

    # 3. Create project assigned to pm1; verify manager snapshot, initial history, and customer privacy stripping
    prj = (
        await client.post(
            "/api/v1/projects",
            headers=super_h,
            json={"title": "PM Handover Project", "customer_id": cust_id, "manager_id": pm1_id},
        )
    ).json()
    prj_id = prj["id"]
    assert prj["manager_id"] == pm1_id
    assert prj["manager_name"] == "Meera PM"
    assert prj["manager_email"] == "pm-one@hysolutions.co.in"
    assert prj["manager_role"] == "project_manager"
    assert len(prj["assignment_history"]) == 1

    # Customer sees manager_name only (internal manager_id, email, role, history stripped)
    cust_prj = (await client.get(f"/api/v1/projects/{prj_id}", headers=cust_h)).json()
    assert cust_prj["manager_name"] == "Meera PM"
    for secret_key in ("manager_id", "manager_email", "manager_role", "assigned_by", "assignment_history"):
        assert secret_key not in cust_prj

    # 4. Authorization: finance_admin, support_staff, customer cannot reassign
    for ro_h in (fin_h, sup_h, cust_h):
        assert (await client.patch(f"/api/v1/projects/{prj_id}", headers=ro_h, json={"manager_id": pm2_id})).status_code == 403

    # 5. Reassign pm1 -> pm2 by pm1; pm1 keeps access per existing RBAC; history & audit preserved
    re_r = await client.patch(f"/api/v1/projects/{prj_id}", headers=pm1_h, json={"manager_id": pm2_id})
    assert re_r.status_code == 200, re_r.text
    re_prj = re_r.json()
    assert re_prj["manager_id"] == pm2_id
    assert re_prj["manager_name"] == "Vikram PM"
    assert len(re_prj["assignment_history"]) == 2
    assert re_prj["assignment_history"][-1]["from_manager_id"] == pm1_id
    assert re_prj["assignment_history"][-1]["to_manager_id"] == pm2_id
    assert (await client.get(f"/api/v1/projects/{prj_id}", headers=pm1_h)).status_code == 200

    # Filter by manager_id works for staff, ignored for customers
    assert len((await client.get(f"/api/v1/projects?manager_id={pm2_id}", headers=pm1_h)).json()["items"]) == 1
    assert (await client.get(f"/api/v1/projects?manager_id={pm1_id}", headers=pm1_h)).json()["items"] == []
    assert (await client.get("/api/v1/projects?manager_id=unassigned", headers=pm1_h)).json()["items"] == []
    assert len((await client.get(f"/api/v1/projects?manager_id={pm1_id}", headers=cust_h)).json()["items"]) == 1

    # 6. Deactivated current manager still permits unrelated title edits when manager_id is unchanged
    await db.users.update_one({"_id": pm2["_id"]}, {"$set": {"is_active": False}})
    edit_title = await client.patch(
        f"/api/v1/projects/{prj_id}",
        headers=pm1_h,
        json={"title": "PM Handover Project Updated", "manager_id": pm2_id},
    )
    assert edit_title.status_code == 200
    assert edit_title.json()["manager_id"] == pm2_id

    # 7. Unassign via null clears manager fields & records project.unassign
    unassign = await client.patch(f"/api/v1/projects/{prj_id}", headers=pm1_h, json={"manager_id": None})
    assert unassign.status_code == 200
    assert unassign.json()["manager_id"] is None
    assert unassign.json()["manager_name"] == ""
    assert len((await client.get("/api/v1/projects?manager_id=unassigned", headers=pm1_h)).json()["items"]) == 1

    # 8. Soft-deleted project rejects reassignment (409)
    assert (await client.delete(f"/api/v1/projects/{prj_id}", headers=super_h)).status_code == 200
    assert (await client.patch(f"/api/v1/projects/{prj_id}", headers=super_h, json={"manager_id": pm1_id})).status_code == 409

    actions = await _audit_actions(db)
    for expected in ("project.reassign", "project.unassign"):
        assert expected in actions
