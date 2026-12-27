from __future__ import annotations

import hashlib
import json
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import Response

from app.core.config import get_settings
from app.core.deps import (
    AuthenticatedUser,
    assert_customer_access_or_perm,
    get_current_user,
    get_request_meta,
    require_permission,
)
from app.core.rate_limit import rate_limit_dependency
from app.core.security import utc_now
from app.db.mongo import get_db
from app.db.utils import build_pagination_meta, next_sequence, parse_object_id, safe_regex, serialize_doc, serialize_list, supports_transactions
from app.schemas.common import (
    CreatePaymentOrderRequest,
    InvoiceCreateRequest,
    InvoiceUpdateRequest,
    RefundCreateRequest,
)
from app.services.audit import write_audit_log
from app.services.cashfree import CashfreeClient, verify_cashfree_webhook_signature
from app.services.invoices import generate_invoice_pdf_bytes
from app.services.notifications import create_notification, notify_staff_by_roles
from app.services.workflow import compute_quote_totals, handle_verified_payment_success

logger = logging.getLogger("hy_solution.payments")
router = APIRouter(prefix="/api/v1", tags=["Payments, Refunds & Invoices"])

payment_limiter = rate_limit_dependency(
    "payment",
    lambda: get_settings().payment_rate_limit_requests,
    lambda: get_settings().payment_rate_limit_window_seconds,
)


# -------------------- PAYMENTS --------------------


async def _enrich_payments_with_refs(db: Any, docs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    items = serialize_list(docs)
    if not items:
        return items
    quote_ids = {str(p["quotation_id"]) for p in items if p.get("quotation_id")}
    project_ids = {str(p["project_id"]) for p in items if p.get("project_id")}

    quote_map: dict[str, str] = {}
    if quote_ids:
        q_oids = []
        for qid in quote_ids:
            try:
                q_oids.append(parse_object_id(qid, "quotation"))
            except HTTPException:
                pass
        if q_oids:
            q_docs = await db.quotations.find({"_id": {"$in": q_oids}}, {"quote_number": 1}).to_list(length=len(q_oids))
            quote_map = {str(q["_id"]): str(q.get("quote_number", "")) for q in q_docs}

    project_map: dict[str, str] = {}
    if project_ids:
        p_oids = []
        for pid in project_ids:
            try:
                p_oids.append(parse_object_id(pid, "project"))
            except HTTPException:
                pass
        if p_oids:
            p_docs = await db.projects.find({"_id": {"$in": p_oids}}, {"project_code": 1}).to_list(length=len(p_oids))
            project_map = {str(p["_id"]): str(p.get("project_code", "")) for p in p_docs}

    for item in items:
        if item.get("quotation_id"):
            item["quote_number"] = quote_map.get(str(item["quotation_id"]), "")
        if item.get("project_id"):
            item["project_code"] = project_map.get(str(item["project_id"]), "")
    return items


@router.get("/payments")
async def list_payments(
    status_filter: str = Query(default="", alias="status"),
    customer_id: str = Query(default=""),
    quotation_id: str = Query(default=""),
    project_id: str = Query(default=""),
    q: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    is_staff_reader = user.is_staff and user.has_permission("payments:read")
    query: dict[str, object] = {}
    if not is_staff_reader:
        query["customer_id"] = user.id
    elif customer_id.strip():
        query["customer_id"] = customer_id.strip()
    if quotation_id.strip():
        query["quotation_id"] = quotation_id.strip()
    if project_id.strip():
        query["project_id"] = project_id.strip()
    if status_filter:
        query["status"] = status_filter
    if q:
        rx = safe_regex(q)
        query["$or"] = [
            {"payment_number": rx},
            {"cf_order_id_local": rx},
            {"cf_payment_id": rx},
            {"customer_name": rx},
            {"customer_email": rx},
            {"description": rx},
            {"payment_type": rx},
        ]
    total = await db.payments.count_documents(query)
    docs = await db.payments.find(query).sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(length=page_size)
    return {"items": await _enrich_payments_with_refs(db, docs), "meta": build_pagination_meta(total, page, page_size)}


@router.post("/payments/orders", status_code=status.HTTP_201_CREATED, dependencies=[Depends(payment_limiter)])
async def create_payment_order(
    payload: CreatePaymentOrderRequest,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    """
    Create a server-verified Cashfree payment order.
    Amount is always derived server-side from the quotation/milestone/invoice wherever linked.
    """
    db = get_db()
    settings = get_settings()
    amount: float = 0.0
    currency = settings.default_currency
    description = payload.description.strip()
    quotation_id = payload.quotation_id
    project_id = payload.project_id
    milestone_id = payload.milestone_id
    invoice_id = payload.invoice_id

    if quotation_id:
        quotation = await db.quotations.find_one({"_id": parse_object_id(quotation_id, "quotation")})
        if not quotation or (quotation.get("is_deleted") and not (user.is_staff and user.has_permission("payments:write"))):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")
        assert_customer_access_or_perm(user, quotation.get("customer_id"), "payments:write")
        if quotation.get("is_deleted"):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Cannot create a payment order for a deleted quotation.")
        if quotation.get("status") == "superseded":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This quotation has been superseded by a newer revision. Please use the latest approved quotation.",
            )
        if quotation.get("status") not in {"approved", "advance_paid"}:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Please approve the quotation before making a payment.",
            )
        currency = str(quotation.get("currency", currency))
        remaining = max(0.0, round(float(quotation.get("total_amount", 0)) - float(quotation.get("paid_amount", 0)), 2))
        if remaining <= 0:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Quotation is already fully paid.")
        if payload.payment_type == "advance":
            amount = min(remaining, float(quotation.get("advance_amount", remaining)))
            description = description or f"Advance payment for {quotation['quote_number']}"
        elif payload.payment_type == "final":
            amount = remaining
            description = description or f"Final payment for {quotation['quote_number']}"
        else:
            amount = min(remaining, float(payload.amount or remaining))
            description = description or f"Payment for {quotation['quote_number']}"

    elif milestone_id:
        milestone = await db.milestones.find_one({"_id": parse_object_id(milestone_id, "milestone")})
        if not milestone or (milestone.get("is_deleted") and not (user.is_staff and user.has_permission("payments:write"))):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Milestone not found.")
        assert_customer_access_or_perm(user, milestone.get("customer_id"), "payments:write")
        if milestone.get("is_deleted"):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Cannot create a payment order for a deleted milestone.")
        if milestone.get("payment_status") == "paid":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Milestone is already paid.")
        amount = float(milestone.get("amount", 0))
        project_id = milestone.get("project_id")
        description = description or f"Milestone payment: {milestone['title']}"

    elif invoice_id:
        invoice = await db.invoices.find_one({"_id": parse_object_id(invoice_id, "invoice")})
        if not invoice:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found.")
        assert_customer_access_or_perm(user, invoice.get("customer_id"), "payments:write")
        remaining = max(0.0, round(float(invoice.get("total_amount", 0)) - float(invoice.get("amount_paid", 0)), 2))
        if remaining <= 0:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invoice is already settled.")
        amount = remaining
        currency = str(invoice.get("currency", currency))
        project_id = invoice.get("project_id")
        description = description or f"Settlement for Invoice {invoice['invoice_number']}"

    elif project_id:
        project = await db.projects.find_one({"_id": parse_object_id(project_id, "project")})
        if not project or (project.get("is_deleted") and not (user.is_staff and user.has_permission("payments:write"))):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
        assert_customer_access_or_perm(user, project.get("customer_id"), "payments:write")
        if project.get("is_deleted"):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Cannot create a payment order for a deleted project.")
        remaining = max(0.0, round(float(project.get("budget_amount", 0)) - float(project.get("paid_amount", 0)), 2))
        amount = float(payload.amount) if payload.amount else remaining
        currency = str(project.get("currency", currency))
        description = description or f"Project payment for {project['project_code']}"
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Payment order must reference a quotation, milestone, invoice, or project.",
        )

    amount = round(float(amount), 2)
    if amount <= 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Payable amount must be greater than zero.")

    payment_number = await next_sequence(db, "PAY")
    cf_order_id_local = f"HY_{payment_number.replace('-', '_')}"
    origin = (request.headers.get("origin") or "").rstrip("/")
    frontend_base = origin if origin in settings.cors_origin_list else settings.public_site_url
    return_url = f"{frontend_base}/portal/payments?order_id={{order_id}}"
    notify_url = (
        f"{settings.backend_public_url}/api/v1/webhooks/cashfree"
        if settings.backend_public_url.startswith("https://")
        else ""
    )

    async def _ensure_targets_active(target_db: Any) -> None:
        if quotation_id:
            q_check = await target_db.quotations.find_one({"_id": parse_object_id(quotation_id, "quotation")})
            if not q_check or q_check.get("is_deleted"):
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Quotation was deleted while creating this payment order.")
            if q_check.get("status") == "superseded":
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Quotation was superseded by a newer revision while creating this payment order.",
                )
        if milestone_id:
            m_check = await target_db.milestones.find_one({"_id": parse_object_id(milestone_id, "milestone")})
            if not m_check or m_check.get("is_deleted"):
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Milestone was deleted while creating this payment order.")
        if project_id:
            p_check = await target_db.projects.find_one({"_id": parse_object_id(project_id, "project")})
            if not p_check or p_check.get("is_deleted"):
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Project was deleted while creating this payment order.")

    cf_client = CashfreeClient()
    cf_response = await cf_client.create_order(
        order_id=cf_order_id_local,
        order_amount=amount,
        order_currency=currency,
        customer_id=user.id,
        customer_name=user.full_name,
        customer_email=user.email,
        customer_phone=str(user.raw.get("phone", "")),
        return_url=return_url,
        notify_url=notify_url,
        order_note=description,
    )

    # Re-check target lifecycle immediately after the external Cashfree HTTP call.
    await _ensure_targets_active(db)

    now = utc_now()
    doc = {
        "payment_number": payment_number,
        "cf_order_id_local": cf_order_id_local,
        "cf_order_id": str(cf_response.get("cf_order_id", "")),
        "cf_payment_id": None,
        "payment_session_id": str(cf_response.get("payment_session_id", "")),
        "gateway": "cashfree",
        "gateway_environment": settings.cashfree_env,
        "customer_id": user.id,
        "customer_name": user.full_name,
        "customer_email": user.email,
        "quotation_id": quotation_id,
        "project_id": project_id,
        "milestone_id": milestone_id,
        "invoice_id": invoice_id,
        "payment_type": payload.payment_type,
        "description": description,
        "amount": amount,
        "refunded_amount": 0.0,
        "currency": currency.upper(),
        "status": "pending",
        "payment_method": "",
        "paid_at": None,
        "created_at": now,
        "updated_at": now,
    }
    if supports_transactions(db):
        async def _insert_payment_tx(tx: Any) -> Any:
            await _ensure_targets_active(tx)
            return await tx.payments.insert_one(doc)

        try:
            res = await db.run_in_transaction(_insert_payment_tx)
        except HTTPException as conflict_exc:
            if conflict_exc.status_code == status.HTTP_409_CONFLICT:
                await write_audit_log(
                    db,
                    action="payment.order_aborted_conflict",
                    resource_type="payment",
                    resource_id=cf_order_id_local,
                    actor_id=user.id,
                    actor_email=user.email,
                    actor_role=user.role,
                    summary=f"Aborted pending order {cf_order_id_local} after concurrent target change",
                    metadata={"detail": str(conflict_exc.detail), "quotation_id": quotation_id, "project_id": project_id, "milestone_id": milestone_id},
                    **get_request_meta(request),
                )
            raise
        doc["_id"] = res.inserted_id
    else:
        res = await db.payments.insert_one(doc)
        doc["_id"] = res.inserted_id

        # Best-effort compensating check for non-transactional adapters.
        try:
            await _ensure_targets_active(db)
        except HTTPException as conflict_exc:
            await db.payments.delete_one({"_id": res.inserted_id, "status": "pending"})
            await write_audit_log(
                db,
                action="payment.order_aborted_conflict",
                resource_type="payment",
                resource_id=str(res.inserted_id),
                actor_id=user.id,
                actor_email=user.email,
                actor_role=user.role,
                summary=f"Aborted pending order {cf_order_id_local} after concurrent target change",
                metadata={"detail": str(conflict_exc.detail), "quotation_id": quotation_id, "project_id": project_id, "milestone_id": milestone_id},
                **get_request_meta(request),
            )
            raise

    await write_audit_log(
        db,
        action="payment.order_created",
        resource_type="payment",
        resource_id=str(res.inserted_id),
        actor_id=user.id,
        actor_email=user.email,
        actor_role=user.role,
        summary=f"Initiated Cashfree order {cf_order_id_local} ({currency} {amount:,.2f})",
        **get_request_meta(request),
    )

    return {
        "payment": serialize_doc(doc),
        "checkout": {
            "order_id": cf_order_id_local,
            "payment_session_id": doc["payment_session_id"],
            "environment": settings.cashfree_env,
            "amount": amount,
            "currency": currency.upper(),
        },
    }


@router.post("/payments/{order_id_or_id}/verify")
async def verify_payment(
    order_id_or_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    """Server-side payment verification directly against Cashfree PG API. Never trusts client status."""
    db = get_db()
    payment = await db.payments.find_one({"cf_order_id_local": order_id_or_id})
    if not payment:
        payment = await db.payments.find_one({"_id": parse_object_id(order_id_or_id, "payment")})
    if not payment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment record not found.")
    assert_customer_access_or_perm(user, payment.get("customer_id"), "payments:read")

    if payment.get("status") == "paid":
        return {"payment": serialize_doc(payment), "verified": True, "already_processed": True}

    cf_client = CashfreeClient()
    order_data = await cf_client.get_order(payment["cf_order_id_local"])
    cf_status = str(order_data.get("order_status", "")).upper()
    cf_payments = await cf_client.get_order_payments(payment["cf_order_id_local"])

    success_tx = next((tx for tx in cf_payments if str(tx.get("payment_status", "")).upper() == "SUCCESS"), None)
    now = utc_now()

    if cf_status == "PAID" or success_tx:
        updates: dict[str, Any] = {
            "status": "paid",
            "paid_at": now,
            "updated_at": now,
        }
        if success_tx:
            updates["cf_payment_id"] = str(success_tx.get("cf_payment_id", ""))
            updates["payment_method"] = str(success_tx.get("payment_group", ""))
        await db.payments.update_one({"_id": payment["_id"]}, {"$set": updates})
        payment = await db.payments.find_one({"_id": payment["_id"]})
        invoice = await handle_verified_payment_success(db, payment, source="verify")
        payment = await db.payments.find_one({"_id": payment["_id"]})
        return {"payment": serialize_doc(payment), "invoice": serialize_doc(invoice), "verified": True}

    if cf_status in {"EXPIRED", "TERMINATED", "FAILED"}:
        await db.payments.update_one({"_id": payment["_id"]}, {"$set": {"status": "failed", "updated_at": now}})
        payment = await db.payments.find_one({"_id": payment["_id"]})
        await create_notification(
            db,
            user_id=payment["customer_id"],
            title=f"Payment Failed ({payment['payment_number']})",
            message=f"Payment for order {payment['cf_order_id_local']} did not succeed ({cf_status}). You may retry anytime.",
            category="payment",
            link="/portal/payments",
        )
        return {"payment": serialize_doc(payment), "verified": False, "gateway_status": cf_status}

    return {"payment": serialize_doc(payment), "verified": False, "gateway_status": cf_status or "PENDING"}


@router.post("/webhooks/cashfree")
async def cashfree_webhook(request: Request) -> dict[str, object]:
    """
    Signature-verified, idempotent Cashfree webhook receiver.
    Handles PAYMENT_SUCCESS_WEBHOOK, PAYMENT_FAILED_WEBHOOK, PAYMENT_USER_DROPPED_WEBHOOK, and REFUND_STATUS_WEBHOOK.
    """
    raw_body = await request.body()
    signature = request.headers.get("x-webhook-signature")
    timestamp = request.headers.get("x-webhook-timestamp")

    if not verify_cashfree_webhook_signature(raw_body, signature, timestamp):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Cashfree webhook signature.")

    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Malformed webhook JSON.")

    event_type = str(payload.get("type", "UNKNOWN"))
    data = payload.get("data", {}) or {}
    order_obj = data.get("order", {}) or {}
    payment_obj = data.get("payment", {}) or {}
    refund_obj = data.get("refund", {}) or {}

    order_id = str(order_obj.get("order_id") or refund_obj.get("order_id") or "")
    tx_id = str(payment_obj.get("cf_payment_id") or refund_obj.get("cf_refund_id") or "")
    event_key = hashlib.sha256(f"{event_type}:{order_id}:{tx_id}:{timestamp}".encode("utf-8")).hexdigest()

    db = get_db()
    now = utc_now()
    existing_evt = await db.webhook_events.find_one({"event_key": event_key})
    if existing_evt:
        return {"received": True, "duplicate": True, "event_type": event_type}

    await db.webhook_events.insert_one(
        {
            "event_key": event_key,
            "provider": "cashfree",
            "event_type": event_type,
            "order_id": order_id,
            "received_at": now,
        }
    )

    if event_type == "PAYMENT_SUCCESS_WEBHOOK" and order_id:
        payment = await db.payments.find_one({"cf_order_id_local": order_id})
        if payment and payment.get("status") != "paid":
            await db.payments.update_one(
                {"_id": payment["_id"]},
                {
                    "$set": {
                        "status": "paid",
                        "cf_payment_id": tx_id or payment.get("cf_payment_id"),
                        "payment_method": str(payment_obj.get("payment_group", "")),
                        "paid_at": now,
                        "updated_at": now,
                    }
                },
            )
            updated = await db.payments.find_one({"_id": payment["_id"]})
            await handle_verified_payment_success(db, updated, source="webhook")

    elif event_type in {"PAYMENT_FAILED_WEBHOOK", "PAYMENT_USER_DROPPED_WEBHOOK"} and order_id:
        payment = await db.payments.find_one({"cf_order_id_local": order_id})
        if payment and payment.get("status") == "pending":
            await db.payments.update_one(
                {"_id": payment["_id"]},
                {"$set": {"status": "failed", "failure_reason": str(payment_obj.get("payment_message", event_type)), "updated_at": now}},
            )
            await create_notification(
                db,
                user_id=payment["customer_id"],
                title=f"Payment Failed ({payment['payment_number']})",
                message="Your recent payment attempt was not completed. Please retry from your Payments tab.",
                category="payment",
                link="/portal/payments",
            )

    elif event_type == "REFUND_STATUS_WEBHOOK":
        refund_id_local = str(refund_obj.get("refund_id", ""))
        cf_refund_status = str(refund_obj.get("refund_status", "")).lower()
        if refund_id_local:
            mapped = "processed" if cf_refund_status == "success" else ("failed" if cf_refund_status in {"cancelled", "failed"} else "pending")
            await db.refunds.update_one(
                {"refund_id_local": refund_id_local},
                {"$set": {"status": mapped, "updated_at": now}},
            )

    return {"received": True, "duplicate": False, "event_type": event_type}


# -------------------- REFUNDS --------------------


@router.get("/refunds")
async def list_refunds(
    status_filter: str = Query(default="", alias="status"),
    customer_id: str = Query(default=""),
    q: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=100),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    is_staff_reader = user.is_staff and user.has_permission("payments:read")
    query: dict[str, object] = {}
    if not is_staff_reader:
        query["customer_id"] = user.id
    elif customer_id.strip():
        query["customer_id"] = customer_id.strip()
    if status_filter:
        query["status"] = status_filter
    if q:
        rx = safe_regex(q)
        query["$or"] = [{"refund_id_local": rx}, {"payment_number": rx}, {"customer_name": rx}, {"reason": rx}]
    total = await db.refunds.count_documents(query)
    docs = await db.refunds.find(query).sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(length=page_size)
    return {"items": serialize_list(docs), "meta": build_pagination_meta(total, page, page_size)}


@router.post("/payments/{payment_id}/refunds", status_code=status.HTTP_201_CREATED)
async def create_refund(
    payment_id: str,
    payload: RefundCreateRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("payments:refund")),
) -> dict[str, object]:
    db = get_db()
    payment = await db.payments.find_one({"_id": parse_object_id(payment_id, "payment")})
    if not payment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment not found.")
    if payment.get("status") not in {"paid", "partially_refunded"}:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only paid transactions can be refunded.")

    available = round(float(payment.get("amount", 0)) - float(payment.get("refunded_amount", 0)), 2)
    if payload.amount > available:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Refund amount exceeds remaining refundable balance ({payment.get('currency', 'INR')} {available:,.2f}).",
        )

    refund_id_local = f"REF_{await next_sequence(db, 'REF')}".replace("-", "_")
    cf_client = CashfreeClient()
    cf_res = await cf_client.create_refund(
        order_id=payment["cf_order_id_local"],
        refund_id=refund_id_local,
        refund_amount=payload.amount,
        refund_note=payload.reason,
    )

    now = utc_now()
    cf_status = str(cf_res.get("refund_status", "PENDING")).lower()
    mapped_status = "processed" if cf_status == "success" else "pending"
    refund_doc = {
        "refund_id_local": refund_id_local,
        "cf_refund_id": str(cf_res.get("cf_refund_id", "")),
        "payment_id": str(payment["_id"]),
        "payment_number": payment.get("payment_number", ""),
        "customer_id": payment["customer_id"],
        "customer_name": payment.get("customer_name", ""),
        "amount": round(float(payload.amount), 2),
        "currency": payment.get("currency", "INR"),
        "reason": payload.reason.strip(),
        "status": mapped_status,
        "initiated_by": actor.id,
        "created_at": now,
        "updated_at": now,
    }
    res = await db.refunds.insert_one(refund_doc)
    refund_doc["_id"] = res.inserted_id

    new_refunded = round(float(payment.get("refunded_amount", 0)) + float(payload.amount), 2)
    new_pay_status = "refunded" if new_refunded >= float(payment.get("amount", 0)) else "partially_refunded"
    await db.payments.update_one(
        {"_id": payment["_id"]},
        {"$set": {"refunded_amount": new_refunded, "status": new_pay_status, "updated_at": now}},
    )
    if payment.get("invoice_id"):
        try:
            await db.invoices.update_one(
                {"_id": parse_object_id(payment["invoice_id"], "invoice")},
                {
                    "$set": {
                        "refunded_amount": new_refunded,
                        "status": "refunded" if new_pay_status == "refunded" else "partially_paid",
                        "updated_at": now,
                    }
                },
            )
        except HTTPException:
            pass

    await create_notification(
        db,
        user_id=payment["customer_id"],
        title=f"Refund Initiated ({refund_id_local})",
        message=f"A refund of {refund_doc['currency']} {refund_doc['amount']:,.2f} has been initiated for {payment['payment_number']}.",
        category="payment",
        link="/portal/payments",
    )
    await write_audit_log(
        db,
        action="payment.refund",
        resource_type="refund",
        resource_id=str(res.inserted_id),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Refunded {refund_doc['currency']} {refund_doc['amount']:,.2f} on {payment['payment_number']}",
        **get_request_meta(request),
    )
    return serialize_doc(refund_doc) or {}


# -------------------- INVOICES --------------------


@router.get("/invoices")
async def list_invoices(
    status_filter: str = Query(default="", alias="status"),
    customer_id: str = Query(default=""),
    project_id: str = Query(default=""),
    q: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    is_staff_reader = user.is_staff and user.has_permission("invoices:read")
    query: dict[str, object] = {}
    if not is_staff_reader:
        query["customer_id"] = user.id
        if status_filter == "draft":
            return {"items": [], "meta": build_pagination_meta(0, page, page_size)}
        query["status"] = status_filter if status_filter else {"$ne": "draft"}
    else:
        if customer_id.strip():
            query["customer_id"] = customer_id.strip()
        if status_filter:
            query["status"] = status_filter
    if project_id.strip():
        query["project_id"] = project_id.strip()
    if q:
        rx = safe_regex(q)
        query["$or"] = [
            {"invoice_number": rx},
            {"customer_name": rx},
            {"customer_email": rx},
            {"project_code": rx},
            {"payment_reference": rx},
        ]
    total = await db.invoices.count_documents(query)
    docs = await db.invoices.find(query).sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(length=page_size)
    return {"items": serialize_list(docs), "meta": build_pagination_meta(total, page, page_size)}


@router.post("/invoices", status_code=status.HTTP_201_CREATED)
async def create_invoice(
    payload: InvoiceCreateRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("invoices:write")),
) -> dict[str, object]:
    db = get_db()
    customer = await db.users.find_one({"_id": parse_object_id(payload.customer_id, "customer")})
    if not customer:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found.")
    totals = compute_quote_totals(
        [item.model_dump() for item in payload.items],
        discount_amount=payload.discount_amount,
        tax_rate_percent=payload.tax_rate_percent,
        advance_percent=0.0,
    )
    project_code = None
    if payload.project_id:
        proj = await db.projects.find_one({"_id": parse_object_id(payload.project_id, "project")})
        if proj:
            project_code = proj.get("project_code")
    now = utc_now()
    inv_no = await next_sequence(db, "INV")
    doc = {
        "invoice_number": inv_no,
        "customer_id": str(customer["_id"]),
        "customer_name": customer.get("full_name", ""),
        "customer_email": customer.get("email", ""),
        "customer_company": customer.get("company_name", ""),
        "project_id": payload.project_id,
        "project_code": project_code,
        "quotation_id": payload.quotation_id,
        "payment_ids": [],
        "payment_reference": "",
        "currency": payload.currency.upper(),
        "items": totals["items"],
        "subtotal": totals["subtotal"],
        "discount_amount": totals["discount_amount"],
        "tax_rate_percent": totals["tax_rate_percent"],
        "tax_amount": totals["tax_amount"],
        "total_amount": totals["total_amount"],
        "amount_paid": totals["total_amount"] if payload.status == "paid" else 0.0,
        "refunded_amount": 0.0,
        "status": payload.status,
        "issue_date": now,
        "due_date": payload.due_date or now,
        "notes": payload.notes.strip(),
        "created_at": now,
        "updated_at": now,
    }
    res = await db.invoices.insert_one(doc)
    doc["_id"] = res.inserted_id
    if payload.status != "draft":
        await create_notification(
            db,
            user_id=str(customer["_id"]),
            title=f"Invoice Issued ({inv_no})",
            message=f"Invoice {inv_no} for {doc['currency']} {doc['total_amount']:,.2f} is available in your portal.",
            category="invoice",
            link="/portal/invoices",
            email_to=customer.get("email"),
            send_email_alert=True,
        )
    await write_audit_log(
        db,
        action="invoice.create",
        resource_type="invoice",
        resource_id=str(res.inserted_id),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Created invoice {inv_no} ({doc['currency']} {doc['total_amount']:,.2f})",
        **get_request_meta(request),
    )
    return serialize_doc(doc) or {}


@router.patch("/invoices/{invoice_id}")
async def update_invoice(
    invoice_id: str,
    payload: InvoiceUpdateRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("invoices:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(invoice_id, "invoice")
    existing = await db.invoices.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found.")
    updates = payload.model_dump(exclude_none=True)
    updates["updated_at"] = utc_now()
    await db.invoices.update_one({"_id": oid}, {"$set": updates})
    await write_audit_log(
        db,
        action="invoice.update",
        resource_type="invoice",
        resource_id=invoice_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Updated invoice {existing['invoice_number']}",
        **get_request_meta(request),
    )
    return serialize_doc(await db.invoices.find_one({"_id": oid})) or {}


@router.get("/invoices/{invoice_id}/pdf")
async def download_invoice_pdf(
    invoice_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
) -> Response:
    db = get_db()
    invoice = await db.invoices.find_one({"_id": parse_object_id(invoice_id, "invoice")})
    if not invoice:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found.")
    assert_customer_access_or_perm(user, invoice.get("customer_id"), "invoices:read")
    business_doc = await db.site_content.find_one({"key": "business_settings"})
    business = (business_doc or {}).get("data", {})
    customer = await db.users.find_one({"_id": parse_object_id(invoice["customer_id"], "customer")})
    pdf_bytes = generate_invoice_pdf_bytes(invoice, business, customer)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{invoice["invoice_number"]}.pdf"'},
    )
