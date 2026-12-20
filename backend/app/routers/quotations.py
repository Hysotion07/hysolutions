from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from app.core.deps import (
    AuthenticatedUser,
    assert_customer_access_or_perm,
    get_current_user,
    get_request_meta,
    require_permission,
)
from app.core.security import utc_now
from app.db.mongo import get_db
from app.db.utils import build_pagination_meta, next_sequence, parse_object_id, safe_regex, serialize_doc, serialize_list
from app.schemas.common import QuotationCreateRequest, QuotationDecisionRequest, QuotationUpdateRequest
from app.services.audit import write_audit_log
from app.services.notifications import create_notification, notify_staff_by_roles
from app.services.workflow import compute_quote_totals

router = APIRouter(prefix="/api/v1/quotations", tags=["Quotations"])


@router.get("")
async def list_quotations(
    status_filter: str = Query(default="", alias="status"),
    q: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    query: dict[str, object] = {}
    if user.is_staff and user.has_permission("quotations:read"):
        pass
    else:
        query["customer_id"] = user.id
        # Hide draft quotations from customers until sent
        query["status"] = {"$ne": "draft"}

    if status_filter:
        query["status"] = status_filter
    if q:
        rx = safe_regex(q)
        query["$or"] = [{"quote_number": rx}, {"title": rx}, {"customer_name": rx}, {"customer_email": rx}]

    total = await db.quotations.count_documents(query)
    docs = await db.quotations.find(query).sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(length=page_size)
    return {"items": serialize_list(docs), "meta": build_pagination_meta(total, page, page_size)}


@router.get("/{quotation_id}")
async def get_quotation(
    quotation_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    doc = await db.quotations.find_one({"_id": parse_object_id(quotation_id, "quotation")})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")
    assert_customer_access_or_perm(user, doc.get("customer_id"), "quotations:read")
    if not (user.is_staff and user.has_permission("quotations:read")) and doc.get("status") == "draft":
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")
    return serialize_doc(doc) or {}


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_quotation(
    payload: QuotationCreateRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("quotations:write")),
) -> dict[str, object]:
    db = get_db()
    customer = await db.users.find_one({"_id": parse_object_id(payload.customer_id, "customer")})
    if not customer:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer account not found.")

    totals = compute_quote_totals(
        [item.model_dump() for item in payload.items],
        discount_amount=payload.discount_amount,
        tax_rate_percent=payload.tax_rate_percent,
        advance_percent=payload.advance_percent,
    )
    now = utc_now()
    quote_number = await next_sequence(db, "QUO")
    initial_status = "sent" if payload.send_immediately else "draft"

    doc = {
        "quote_number": quote_number,
        "customer_id": str(customer["_id"]),
        "customer_name": customer.get("full_name", ""),
        "customer_email": customer.get("email", ""),
        "enquiry_id": payload.enquiry_id,
        "service_id": payload.service_id,
        "title": payload.title.strip(),
        "scope_summary": payload.scope_summary.strip(),
        "currency": payload.currency.upper(),
        **totals,
        "paid_amount": 0.0,
        "milestones": [m.model_dump() for m in payload.milestones],
        "valid_until": payload.valid_until,
        "terms": payload.terms.strip(),
        "status": initial_status,
        "customer_notes": "",
        "sent_at": now if payload.send_immediately else None,
        "approved_at": None,
        "created_by": actor.id,
        "created_at": now,
        "updated_at": now,
    }
    res = await db.quotations.insert_one(doc)
    doc["_id"] = res.inserted_id

    if payload.enquiry_id:
        try:
            await db.enquiries.update_one(
                {"_id": parse_object_id(payload.enquiry_id, "enquiry")},
                {"$set": {"status": "quoted", "updated_at": now}},
            )
        except HTTPException:
            pass

    if payload.send_immediately:
        await create_notification(
            db,
            user_id=str(customer["_id"]),
            title=f"New Quotation {quote_number}",
            message=f"HY Solution sent you a quotation for '{doc['title']}' totaling {doc['currency']} {doc['total_amount']:,.2f}.",
            category="quotation",
            link="/portal/quotations",
            email_to=customer.get("email"),
            send_email_alert=True,
        )

    await write_audit_log(
        db,
        action="quotation.create",
        resource_type="quotation",
        resource_id=str(res.inserted_id),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Created quotation {quote_number} ({initial_status}) for {customer['email']}",
        metadata={"total_amount": doc["total_amount"], "currency": doc["currency"]},
        **get_request_meta(request),
    )
    return serialize_doc(doc) or {}


@router.patch("/{quotation_id}")
async def update_quotation(
    quotation_id: str,
    payload: QuotationUpdateRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("quotations:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(quotation_id, "quotation")
    existing = await db.quotations.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")

    raw_updates = payload.model_dump(exclude_none=True)
    recalc_items = raw_updates.get("items") or existing.get("items", [])
    discount = raw_updates.get("discount_amount", existing.get("discount_amount", 0.0))
    tax_rate = raw_updates.get("tax_rate_percent", existing.get("tax_rate_percent", 18.0))
    advance_pct = raw_updates.get("advance_percent", existing.get("advance_percent", 50.0))
    totals = compute_quote_totals(recalc_items, discount_amount=discount, tax_rate_percent=tax_rate, advance_percent=advance_pct)

    now = utc_now()
    updates = {**raw_updates, **totals, "updated_at": now}
    if raw_updates.get("status") == "sent" and not existing.get("sent_at"):
        updates["sent_at"] = now

    await db.quotations.update_one({"_id": oid}, {"$set": updates})
    updated = await db.quotations.find_one({"_id": oid})

    if raw_updates.get("status") == "sent" and existing.get("status") != "sent":
        await create_notification(
            db,
            user_id=existing["customer_id"],
            title=f"Quotation Ready: {existing['quote_number']}",
            message=f"Please review and approve '{updated['title']}' in your customer portal.",
            category="quotation",
            link="/portal/quotations",
            email_to=existing.get("customer_email"),
            send_email_alert=True,
        )

    await write_audit_log(
        db,
        action="quotation.update",
        resource_type="quotation",
        resource_id=quotation_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Updated quotation {existing['quote_number']}",
        **get_request_meta(request),
    )
    return serialize_doc(updated) or {}


@router.post("/{quotation_id}/decision")
async def decide_quotation(
    quotation_id: str,
    payload: QuotationDecisionRequest,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    """Customer approves, rejects, or requests revision on their own sent quotation."""
    db = get_db()
    oid = parse_object_id(quotation_id, "quotation")
    existing = await db.quotations.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")
    if existing.get("customer_id") != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the assigned customer can respond to this quotation.")
    if existing.get("status") not in {"sent", "revision_requested"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Quotation in status '{existing.get('status')}' cannot be updated by decision.",
        )

    status_map = {
        "approve": "approved",
        "reject": "rejected",
        "request_revision": "revision_requested",
    }
    new_status = status_map[payload.decision]
    now = utc_now()
    updates = {
        "status": new_status,
        "customer_notes": payload.notes.strip(),
        "updated_at": now,
    }
    if payload.decision == "approve":
        updates["approved_at"] = now

    await db.quotations.update_one({"_id": oid}, {"$set": updates})
    await notify_staff_by_roles(
        db,
        title=f"Quotation {existing['quote_number']} — {new_status.replace('_', ' ').title()}",
        message=f"{user.full_name} responded '{new_status}' on '{existing['title']}'.",
        category="quotation",
        link="/admin/quotations",
        roles={"super_admin", "manager", "finance_admin", "project_manager"},
    )
    await write_audit_log(
        db,
        action=f"quotation.{payload.decision}",
        resource_type="quotation",
        resource_id=quotation_id,
        actor_id=user.id,
        actor_email=user.email,
        actor_role=user.role,
        summary=f"Customer chose '{payload.decision}' on {existing['quote_number']}",
        metadata={"notes": payload.notes[:200]},
        **get_request_meta(request),
    )
    return serialize_doc(await db.quotations.find_one({"_id": oid})) or {}
