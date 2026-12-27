from __future__ import annotations

import pytest

from app.core.security import hash_password, utc_now


async def _create_user(db, email: str, role: str, name: str, password: str = "PassWord123!") -> dict:
    doc = {
        "full_name": name,
        "email": email,
        "password_hash": hash_password(password),
        "role": role,
        "phone": "9876543210",
        "company_name": f"{name} Co",
        "address": "123 Test St",
        "gstin": "29ABCDE1234F1Z5",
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
async def test_customer_search_filters_and_draft_invoice_isolation(test_ctx):
    client, db = test_ctx
    await _create_user(db, "admin-f@hysolutions.co.in", "super_admin", "Admin User")
    cust_a = await _create_user(db, "alice-f@example.com", "customer", "Alice Buyer")
    cust_b = await _create_user(db, "bob-f@example.com", "customer", "Bob Buyer")
    a_id, b_id = str(cust_a["_id"]), str(cust_b["_id"])

    admin_h = await _auth(client, "admin-f@hysolutions.co.in")
    a_h = await _auth(client, "alice-f@example.com")

    # Seed quotations for Alice and Bob
    q_a1 = (
        await client.post(
            "/api/v1/quotations",
            headers=admin_h,
            json={
                "customer_id": a_id,
                "title": "Alpha Website Redesign",
                "items": [{"description": "Design", "quantity": 1, "unit_price": 10000}],
                "send_immediately": True,
            },
        )
    ).json()
    await client.post(
        "/api/v1/quotations",
        headers=admin_h,
        json={
            "customer_id": b_id,
            "title": "Bob Secret App",
            "items": [{"description": "Build", "quantity": 1, "unit_price": 20000}],
            "send_immediately": True,
        },
    )

    # Customer cannot bypass isolation by passing another customer_id
    q_res = await client.get(f"/api/v1/quotations?customer_id={b_id}", headers=a_h)
    assert q_res.status_code == 200
    assert [x["customer_id"] for x in q_res.json()["items"]] == [a_id]

    # Draft invoice leak protection: Alice MUST NOT see draft invoices even with ?status=draft
    await client.post(
        "/api/v1/invoices",
        headers=admin_h,
        json={
            "customer_id": a_id,
            "items": [{"description": "Draft Work", "quantity": 1, "unit_price": 5000}],
            "status": "draft",
        },
    )
    issued_inv = (
        await client.post(
            "/api/v1/invoices",
            headers=admin_h,
            json={
                "customer_id": a_id,
                "items": [{"description": "Issued Work", "quantity": 1, "unit_price": 8000}],
                "status": "issued",
            },
        )
    ).json()
    draft_attempt = await client.get("/api/v1/invoices?status=draft", headers=a_h)
    assert draft_attempt.status_code == 200
    assert draft_attempt.json()["items"] == []
    assert draft_attempt.json()["meta"]["total"] == 0

    issued_res = await client.get(f"/api/v1/invoices?q={issued_inv['invoice_number']}&status=issued", headers=a_h)
    assert issued_res.status_code == 200
    assert [x["id"] for x in issued_res.json()["items"]] == [issued_inv["id"]]

    # Seed projects & tickets for priority/category filters
    p_high = (
        await client.post(
            "/api/v1/projects",
            headers=admin_h,
            json={"customer_id": a_id, "title": "Urgent Launch Portal", "priority": "high"},
        )
    ).json()
    await client.post(
        "/api/v1/projects",
        headers=admin_h,
        json={"customer_id": a_id, "title": "Routine Maintenance", "priority": "low"},
    )
    proj_filter = await client.get(f"/api/v1/projects?priority=high&customer_id={b_id}", headers=a_h)
    assert proj_filter.status_code == 200
    assert [x["id"] for x in proj_filter.json()["items"]] == [p_high["id"]]

    t_bill = (
        await client.post(
            "/api/v1/tickets",
            headers=a_h,
            json={"subject": "Invoice GST query", "message": "Need GST number updated on receipt.", "category": "billing", "priority": "high"},
        )
    ).json()
    await client.post(
        "/api/v1/tickets",
        headers=a_h,
        json={"subject": "Logo alignment", "message": "Minor alignment tweak on homepage.", "category": "technical", "priority": "low"},
    )
    tkt_filter = await client.get("/api/v1/tickets?category=billing&q=GST", headers=a_h)
    assert tkt_filter.status_code == 200
    assert [x["id"] for x in tkt_filter.json()["items"]] == [t_bill["id"]]

    # Seed documents and verify search filter
    await db.documents.insert_one(
        {
            "title": "Brand Guidelines PDF",
            "original_name": "brand-guide.pdf",
            "storage_name": "brand-guide.pdf",
            "content_type": "application/pdf",
            "size_bytes": 1024,
            "checksum_sha256": "abc",
            "visibility": "private",
            "category": "brief",
            "customer_id": a_id,
            "project_id": None,
            "uploaded_by": a_id,
            "uploaded_by_name": "Alice Buyer",
            "created_at": utc_now(),
        }
    )
    await db.documents.insert_one(
        {
            "title": "Bob Private File",
            "original_name": "bob.pdf",
            "storage_name": "bob.pdf",
            "content_type": "application/pdf",
            "size_bytes": 2048,
            "checksum_sha256": "def",
            "visibility": "private",
            "category": "brief",
            "customer_id": b_id,
            "project_id": None,
            "uploaded_by": b_id,
            "uploaded_by_name": "Bob Buyer",
            "created_at": utc_now(),
        }
    )
    docs_res = await client.get(f"/api/v1/documents?q=brand&customer_id={b_id}", headers=a_h)
    assert docs_res.status_code == 200
    assert len(docs_res.json()["items"]) == 1
    assert docs_res.json()["items"][0]["title"] == "Brand Guidelines PDF"

    # Admin delete breakdown message shows exact pending & failed counts
    await client.post(f"/api/v1/quotations/{q_a1['id']}/decision", headers=a_h, json={"decision": "approve"})
    for idx, st in enumerate(["pending", "pending", "pending", "failed", "failed"], start=1):
        await db.payments.insert_one(
            {
                "payment_number": f"PAY-BRK-{idx:03d}",
                "cf_order_id_local": f"HY_PAY_BRK_{idx:03d}",
                "customer_id": a_id,
                "customer_name": "Alice Buyer",
                "customer_email": "alice-f@example.com",
                "quotation_id": q_a1["id"],
                "project_id": p_high["id"],
                "payment_type": "advance",
                "description": f"Attempt {idx}",
                "amount": 5900.0,
                "refunded_amount": 0.0,
                "currency": "INR",
                "status": st,
                "created_at": utc_now(),
                "updated_at": utc_now(),
            }
        )

    del_r = await client.delete(f"/api/v1/quotations/{q_a1['id']}", headers=admin_h)
    assert del_r.status_code == 409
    err_msg = del_r.json()["error"]["message"]
    assert "5 linked payment(s) (3 pending, 2 failed)" in err_msg

    # Admin payment filter by quotation_id returns enriched quote_number & project_code
    pay_res = await client.get(f"/api/v1/payments?quotation_id={q_a1['id']}&status=failed", headers=admin_h)
    assert pay_res.status_code == 200
    assert len(pay_res.json()["items"]) == 2
    assert all(p["quote_number"] == q_a1["quote_number"] for p in pay_res.json()["items"])
    assert all(p["project_code"] == p_high["project_code"] for p in pay_res.json()["items"])

    # Admin refunds endpoint returns pagination meta & filters
    await db.refunds.insert_one(
        {
            "refund_id_local": "REF_TEST_001",
            "payment_number": "PAY-BRK-001",
            "customer_id": a_id,
            "customer_name": "Alice Buyer",
            "amount": 500.0,
            "currency": "INR",
            "reason": "Partial adjustment",
            "status": "processed",
            "initiated_by": "admin_x",
            "created_at": utc_now(),
            "updated_at": utc_now(),
        }
    )
    ref_res = await client.get(f"/api/v1/refunds?customer_id={a_id}&status=processed&q=adjustment", headers=admin_h)
    assert ref_res.status_code == 200
    assert len(ref_res.json()["items"]) == 1
    assert ref_res.json()["meta"]["total"] == 1


@pytest.mark.asyncio
async def test_customer_and_staff_check_history_rbac(test_ctx):
    client, db = test_ctx
    super_u = await _create_user(db, "super-h@hysolutions.co.in", "super_admin", "Super H")
    fin_u = await _create_user(db, "fin-h@hysolutions.co.in", "finance_admin", "Finance H")
    pm_u = await _create_user(db, "pm-h@hysolutions.co.in", "project_manager", "PM H")
    cust_u = await _create_user(db, "cust-h@example.com", "customer", "Customer H")
    super_id, fin_id, pm_id, cust_id = str(super_u["_id"]), str(fin_u["_id"]), str(pm_u["_id"]), str(cust_u["_id"])

    super_h = await _auth(client, "super-h@hysolutions.co.in")
    fin_h = await _auth(client, "fin-h@hysolutions.co.in")
    cust_h = await _auth(client, "cust-h@example.com")

    # Seed customer records & staff assignments
    q_doc = (
        await client.post(
            "/api/v1/quotations",
            headers=super_h,
            json={
                "customer_id": cust_id,
                "title": "History Quote",
                "items": [{"description": "MVP", "quantity": 1, "unit_price": 25000}],
                "send_immediately": True,
            },
        )
    ).json()
    p_doc = (
        await client.post(
            "/api/v1/projects",
            headers=super_h,
            json={"customer_id": cust_id, "title": "History Project", "manager_id": pm_id},
        )
    ).json()
    await client.post(
        f"/api/v1/projects/{p_doc['id']}/tasks",
        headers=super_h,
        json={"title": "Deliver History UI", "assignee_id": pm_id},
    )
    await db.payments.insert_one(
        {
            "payment_number": "PAY-HIST-001",
            "cf_order_id_local": "HY_PAY_HIST_001",
            "customer_id": cust_id,
            "customer_name": "Customer H",
            "customer_email": "cust-h@example.com",
            "quotation_id": q_doc["id"],
            "project_id": p_doc["id"],
            "payment_type": "advance",
            "description": "History Advance",
            "amount": 14750.0,
            "refunded_amount": 0.0,
            "currency": "INR",
            "status": "pending",
            "created_at": utc_now(),
            "updated_at": utc_now(),
        }
    )
    await client.post(
        "/api/v1/tickets",
        headers=cust_h,
        json={"subject": "History Ticket", "message": "Testing history access controls."},
    )

    # 1. Customer is forbidden from history endpoints
    assert (await client.get("/api/v1/history/subjects", headers=cust_h)).status_code == 403
    assert (await client.get(f"/api/v1/users/{cust_id}/history", headers=cust_h)).status_code == 403

    # 2. Super admin can browse both customers and staff
    subj_c = await client.get("/api/v1/history/subjects?type=customers", headers=super_h)
    assert subj_c.status_code == 200
    assert subj_c.json()["can_browse_staff"] is True
    assert any(s["id"] == cust_id for s in subj_c.json()["items"])

    subj_s = await client.get("/api/v1/history/subjects?type=staff", headers=super_h)
    assert subj_s.status_code == 200
    assert any(s["id"] == pm_id for s in subj_s.json()["items"])

    # 3. Super admin customer history includes all sections, linked payment counts, and audit events
    cust_hist_r = await client.get(f"/api/v1/users/{cust_id}/history", headers=super_h)
    assert cust_hist_r.status_code == 200
    cust_hist = cust_hist_r.json()
    assert cust_hist["history_type"] == "customer"
    for sec in ("enquiries", "quotations", "projects", "payments", "refunds", "invoices", "tickets", "documents", "audit_logs"):
        assert sec in cust_hist["allowed_sections"]
    assert cust_hist["summary"]["pending_payments_count"] == 1
    assert cust_hist["sections"]["quotations"][0]["linked_payment_counts"] == {"pending": 1}
    assert cust_hist["sections"]["payments"][0]["quote_number"] == q_doc["quote_number"]
    assert cust_hist["sections"]["audit_logs"]

    # 4. Super admin staff history shows managed project, assigned task, created/sent quote, and audit logs
    pm_hist_r = await client.get(f"/api/v1/users/{pm_id}/history", headers=super_h)
    assert pm_hist_r.status_code == 200
    pm_hist = pm_hist_r.json()
    assert pm_hist["history_type"] == "staff"
    assert pm_hist["summary"]["managed_projects_count"] == 1
    assert pm_hist["summary"]["assigned_tasks_count"] == 1

    super_hist_r = await client.get(f"/api/v1/users/{super_id}/history?q=History+Quote", headers=super_h)
    assert super_hist_r.status_code == 200
    super_hist = super_hist_r.json()
    assert len(super_hist["sections"]["quotations"]) == 1
    assert "created" in super_hist["sections"]["quotations"][0]["staff_actions"]
    assert "sent" in super_hist["sections"]["quotations"][0]["staff_actions"]

    # 5. finance_admin (no users:read, no tickets:read, no audit:read):
    #    - cannot browse staff directory (403)
    #    - can browse customers derived from authorized modules
    #    - cannot inspect another staff member's history (403), CAN inspect own history (200)
    #    - sees ONLY authorized sections on customer history, and phone is stripped
    assert (await client.get("/api/v1/history/subjects?type=staff", headers=fin_h)).status_code == 403
    fin_subj = await client.get("/api/v1/history/subjects?type=customers", headers=fin_h)
    assert fin_subj.status_code == 200
    assert fin_subj.json()["source"] == "modules"
    assert any(s["id"] == cust_id for s in fin_subj.json()["items"])

    assert (await client.get(f"/api/v1/users/{pm_id}/history", headers=fin_h)).status_code == 403
    assert (await client.get(f"/api/v1/users/{fin_id}/history", headers=fin_h)).status_code == 200

    fin_cust_hist = (await client.get(f"/api/v1/users/{cust_id}/history", headers=fin_h)).json()
    assert "payments" in fin_cust_hist["allowed_sections"]
    assert "quotations" in fin_cust_hist["allowed_sections"]
    assert "tickets" not in fin_cust_hist["allowed_sections"]
    assert "audit_logs" not in fin_cust_hist["allowed_sections"]
    assert "phone" not in fin_cust_hist["user"]

    # 6. Audit logs endpoint filters by actor_id and resource_type
    al_r = await client.get(f"/api/v1/audit-logs?actor_id={super_id}&resource_type=quotation", headers=super_h)
    assert al_r.status_code == 200
    assert len(al_r.json()["items"]) >= 1
    assert all(item["resource_type"] == "quotation" for item in al_r.json()["items"])
