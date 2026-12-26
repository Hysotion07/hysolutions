from __future__ import annotations

from typing import Any

from app.core.security import utc_now
from app.db.utils import next_sequence
from app.services.audit import write_audit_log
from app.services.invoices import create_invoice_from_payment
from app.services.notifications import create_notification, notify_staff_by_roles


def compute_quote_totals(
    items: list[dict[str, Any]],
    discount_amount: float = 0.0,
    tax_rate_percent: float = 18.0,
    advance_percent: float = 50.0,
) -> dict[str, Any]:
    normalized_items = []
    subtotal = 0.0
    for item in items:
        qty = float(item.get("quantity", 1))
        unit_price = float(item.get("unit_price", 0))
        amount = round(qty * unit_price, 2)
        subtotal += amount
        normalized_items.append(
            {
                "description": str(item.get("description", "")).strip(),
                "quantity": qty,
                "unit_price": round(unit_price, 2),
                "amount": amount,
            }
        )
    subtotal = round(subtotal, 2)
    discount = round(min(max(float(discount_amount), 0.0), subtotal), 2)
    taxable = round(subtotal - discount, 2)
    tax_amount = round(taxable * (max(float(tax_rate_percent), 0.0) / 100.0), 2)
    total_amount = round(taxable + tax_amount, 2)
    advance_amount = round(total_amount * (min(max(float(advance_percent), 0.0), 100.0) / 100.0), 2)
    return {
        "items": normalized_items,
        "subtotal": subtotal,
        "discount_amount": discount,
        "tax_rate_percent": round(float(tax_rate_percent), 2),
        "tax_amount": tax_amount,
        "total_amount": total_amount,
        "advance_percent": round(float(advance_percent), 2),
        "advance_amount": advance_amount,
    }


async def recalculate_project_progress(db: Any, project_id: str) -> int:
    milestones = await db.milestones.find({"project_id": project_id, "is_deleted": {"$ne": True}}).to_list(length=200)
    if milestones:
        total = len(milestones)
        done = sum(1 for m in milestones if m.get("status") == "completed")
        in_prog = sum(1 for m in milestones if m.get("status") == "in_progress")
        progress = int(round(((done * 1.0) + (in_prog * 0.45)) / total * 100))
    else:
        tasks = await db.tasks.find({"project_id": project_id, "is_deleted": {"$ne": True}}).to_list(length=500)
        if not tasks:
            progress = 0
        else:
            done = sum(1 for t in tasks if t.get("status") in {"done", "completed"})
            in_prog = sum(1 for t in tasks if t.get("status") in {"in_progress", "review"})
            progress = int(round(((done * 1.0) + (in_prog * 0.5)) / len(tasks) * 100))
    progress = max(0, min(100, progress))
    from app.db.utils import parse_object_id

    await db.projects.update_one(
        {"_id": parse_object_id(project_id, "project")},
        {"$set": {"progress_percent": progress, "updated_at": utc_now()}},
    )
    return progress


async def handle_verified_payment_success(db: Any, payment: dict[str, Any], source: str = "verify") -> dict[str, Any]:
    """
    Idempotent business workflow triggered whenever a payment transitions to 'paid':
    1. Auto-generate invoice/receipt if not already present.
    2. If linked to quotation and type=='advance', auto-create project (if missing) with default kickoff milestones.
    3. Update project paid_amount & quotation status.
    4. Notify customer & finance/admin team and record audit log.
    """
    from app.db.utils import parse_object_id

    now = utc_now()
    customer = None
    if payment.get("customer_id"):
        customer = await db.users.find_one({"_id": parse_object_id(payment["customer_id"], "user")})

    quotation = None
    if payment.get("quotation_id"):
        quotation = await db.quotations.find_one({"_id": parse_object_id(payment["quotation_id"], "quotation")})

    project = None
    if payment.get("project_id"):
        project = await db.projects.find_one({"_id": parse_object_id(payment["project_id"], "project")})

    # Create/link project automatically when advance payment clears for an approved quotation
    if quotation and payment.get("payment_type") == "advance" and not project:
        existing_project = await db.projects.find_one({"quotation_id": str(quotation["_id"])})
        if existing_project:
            project = existing_project
        else:
            project_code = await next_sequence(db, "PRJ")
            project_doc = {
                "project_code": project_code,
                "title": quotation.get("title") or f"Project for {quotation.get('quote_number')}",
                "description": quotation.get("scope_summary") or "",
                "customer_id": quotation["customer_id"],
                "customer_name": (customer or {}).get("full_name", quotation.get("customer_name", "")),
                "customer_email": (customer or {}).get("email", quotation.get("customer_email", "")),
                "enquiry_id": quotation.get("enquiry_id"),
                "quotation_id": str(quotation["_id"]),
                "service_id": quotation.get("service_id"),
                "status": "in_progress",
                "priority": "medium",
                "progress_percent": 0,
                "budget_amount": float(quotation.get("total_amount", 0)),
                "paid_amount": float(payment.get("amount", 0)),
                "currency": quotation.get("currency", "INR"),
                "manager_id": None,
                "start_date": now,
                "target_end_date": None,
                "created_at": now,
                "updated_at": now,
            }
            res = await db.projects.insert_one(project_doc)
            project_doc["_id"] = res.inserted_id
            project = project_doc

            # Seed initial milestones from quotation milestones if provided
            q_milestones = quotation.get("milestones") or [
                {"title": "Discovery & Architecture", "description": "Kickoff, requirements confirmation, and technical design.", "order": 1},
                {"title": "Development & Integration", "description": "Core engineering, APIs, UI, and integrations.", "order": 2},
                {"title": "QA Testing & Final Delivery", "description": "Testing, deployment, handover, and documentation.", "order": 3},
            ]
            for idx, m in enumerate(q_milestones, start=1):
                await db.milestones.insert_one(
                    {
                        "project_id": str(project["_id"]),
                        "customer_id": quotation["customer_id"],
                        "title": m.get("title", f"Milestone {idx}"),
                        "description": m.get("description", ""),
                        "amount": float(m.get("amount", 0)),
                        "status": "pending",
                        "due_date": None,
                        "order": int(m.get("order", idx)),
                        "created_at": now,
                        "updated_at": now,
                    }
                )

            await create_notification(
                db,
                user_id=quotation["customer_id"],
                title=f"Project {project_code} Created",
                message=f"Your advance payment was verified and project '{project_doc['title']}' is now active.",
                category="project",
                link=f"/portal/projects/{project['_id']}",
                email_to=(customer or {}).get("email"),
                send_email_alert=True,
            )

        await db.payments.update_one(
            {"_id": payment["_id"]},
            {"$set": {"project_id": str(project["_id"]), "updated_at": now}},
        )
        payment["project_id"] = str(project["_id"])

    # Update quotation status & paid amount (never leave real verified payments hidden on a soft-deleted record)
    if quotation:
        paid_cursor = db.payments.find({"quotation_id": str(quotation["_id"]), "status": "paid"})
        paid_list = await paid_cursor.to_list(length=100)
        q_paid = round(sum(float(p.get("amount", 0)) for p in paid_list), 2)
        new_q_status = "fully_paid" if q_paid >= float(quotation.get("total_amount", 0)) else "advance_paid"
        q_updates: dict[str, Any] = {"paid_amount": q_paid, "status": new_q_status, "updated_at": now}
        if quotation.get("is_deleted"):
            q_updates.update(
                {
                    "is_deleted": False,
                    "deleted_at": None,
                    "deleted_by": None,
                    "deleted_by_email": None,
                    "delete_reason": "",
                    "previous_status": None,
                }
            )
            await write_audit_log(
                db,
                action="payment.auto_restore_deleted_target",
                resource_type="quotation",
                resource_id=str(quotation["_id"]),
                actor_id="system",
                actor_email="system",
                actor_role="system",
                summary=f"Auto-restored deleted quotation {quotation.get('quote_number')} after verified payment {payment['payment_number']}",
            )
        await db.quotations.update_one({"_id": quotation["_id"]}, {"$set": q_updates})

    # Update project paid amount
    if project:
        paid_cursor = db.payments.find({"project_id": str(project["_id"]), "status": "paid"})
        paid_list = await paid_cursor.to_list(length=100)
        p_paid = round(sum(float(p.get("amount", 0)) for p in paid_list), 2)
        p_updates: dict[str, Any] = {"paid_amount": p_paid, "updated_at": now}
        if project.get("is_deleted"):
            p_updates.update(
                {
                    "is_deleted": False,
                    "deleted_at": None,
                    "deleted_by": None,
                    "deleted_by_email": None,
                    "delete_reason": "",
                    "previous_status": None,
                }
            )
            await write_audit_log(
                db,
                action="payment.auto_restore_deleted_target",
                resource_type="project",
                resource_id=str(project["_id"]),
                actor_id="system",
                actor_email="system",
                actor_role="system",
                summary=f"Auto-restored deleted project {project.get('project_code')} after verified payment {payment['payment_number']}",
            )
        await db.projects.update_one({"_id": project["_id"]}, {"$set": p_updates})

    # If payment is for a milestone, mark milestone paid
    if payment.get("milestone_id"):
        ms_oid = parse_object_id(payment["milestone_id"], "milestone")
        ms_doc = await db.milestones.find_one({"_id": ms_oid})
        ms_updates: dict[str, Any] = {"payment_status": "paid", "updated_at": now}
        if ms_doc and ms_doc.get("is_deleted"):
            ms_updates.update(
                {
                    "is_deleted": False,
                    "deleted_at": None,
                    "deleted_by": None,
                    "deleted_by_email": None,
                    "delete_reason": "",
                }
            )
            await write_audit_log(
                db,
                action="payment.auto_restore_deleted_target",
                resource_type="milestone",
                resource_id=str(ms_oid),
                actor_id="system",
                actor_email="system",
                actor_role="system",
                summary=f"Auto-restored deleted milestone '{ms_doc.get('title', '')}' after verified payment {payment['payment_number']}",
            )
        await db.milestones.update_one({"_id": ms_oid}, {"$set": ms_updates})

    # Auto-create invoice / receipt
    invoice = await create_invoice_from_payment(
        db,
        payment,
        customer=customer,
        project=project,
        quotation=quotation,
    )
    if not payment.get("invoice_id"):
        await db.payments.update_one(
            {"_id": payment["_id"]},
            {"$set": {"invoice_id": str(invoice["_id"]), "updated_at": now}},
        )

    await create_notification(
        db,
        user_id=payment["customer_id"],
        title=f"Payment Confirmed ({payment['payment_number']})",
        message=f"Your payment of {payment.get('currency', 'INR')} {float(payment.get('amount', 0)):,.2f} has been verified. Invoice {invoice['invoice_number']} is ready.",
        category="payment",
        link="/portal/invoices",
        email_to=(customer or {}).get("email"),
        send_email_alert=True,
    )
    await notify_staff_by_roles(
        db,
        title=f"Payment Received ({payment['payment_number']})",
        message=f"{(customer or {}).get('full_name', 'Customer')} paid {payment.get('currency', 'INR')} {float(payment.get('amount', 0)):,.2f} via Cashfree ({source}).",
        category="payment",
        link="/admin/payments",
        roles={"super_admin", "manager", "finance_admin"},
    )
    await write_audit_log(
        db,
        action=f"payment.verified.{source}",
        resource_type="payment",
        resource_id=str(payment["_id"]),
        actor_id=payment.get("customer_id", "system"),
        actor_email=(customer or {}).get("email", "system"),
        actor_role="system",
        summary=f"Payment {payment['payment_number']} confirmed; invoice {invoice['invoice_number']} generated.",
        metadata={"amount": payment.get("amount"), "currency": payment.get("currency"), "source": source},
    )
    return invoice
