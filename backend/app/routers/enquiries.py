from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from app.core.config import get_settings
from app.core.deps import (
    AuthenticatedUser,
    assert_customer_access_or_perm,
    get_current_user,
    get_optional_user,
    get_request_meta,
    require_permission,
)
from app.core.rate_limit import rate_limit_dependency
from app.core.security import utc_now
from app.db.mongo import get_db
from app.db.utils import build_pagination_meta, next_sequence, parse_object_id, safe_regex, serialize_doc, serialize_list
from app.schemas.common import EnquiryCreateRequest, EnquiryUpdateRequest
from app.services.audit import write_audit_log
from app.services.notifications import create_notification, notify_staff_by_roles

router = APIRouter(prefix="/api/v1/enquiries", tags=["Enquiries"])

enquiry_limiter = rate_limit_dependency(
    "enquiry",
    lambda: get_settings().enquiry_rate_limit_requests,
    lambda: get_settings().enquiry_rate_limit_window_seconds,
)


@router.post("", status_code=status.HTTP_201_CREATED, dependencies=[Depends(enquiry_limiter)])
async def submit_enquiry(
    payload: EnquiryCreateRequest,
    request: Request,
    current_user: AuthenticatedUser | None = Depends(get_optional_user),
) -> dict[str, object]:
    db = get_db()
    now = utc_now()
    ref_no = await next_sequence(db, "ENQ")

    customer_id = current_user.id if current_user and not current_user.is_staff else None
    if not customer_id:
        matched_user = await db.users.find_one({"email": payload.email.lower().strip()})
        if matched_user:
            customer_id = str(matched_user["_id"])

    service_name = payload.service_name.strip()
    if payload.service_id and not service_name:
        try:
            svc = await db.services.find_one({"_id": parse_object_id(payload.service_id, "service")})
            if svc:
                service_name = svc.get("title", "")
        except HTTPException:
            pass

    doc = {
        "reference_no": ref_no,
        "customer_id": customer_id,
        "name": payload.name.strip(),
        "email": payload.email.lower().strip(),
        "phone": payload.phone.strip(),
        "company_name": payload.company_name.strip(),
        "service_id": payload.service_id,
        "service_name": service_name,
        "package_id": payload.package_id,
        "budget_range": payload.budget_range.strip(),
        "timeline": payload.timeline.strip(),
        "subject": payload.subject.strip(),
        "message": payload.message.strip(),
        "status": "new",
        "assigned_to": None,
        "internal_notes": "",
        "created_at": now,
        "updated_at": now,
    }
    res = await db.enquiries.insert_one(doc)
    doc["_id"] = res.inserted_id

    await notify_staff_by_roles(
        db,
        title=f"New Enquiry {ref_no}",
        message=f"{doc['name']} submitted an enquiry: {doc['subject']}",
        category="enquiry",
        link="/admin/enquiries",
        roles={"super_admin", "manager", "project_manager", "support_staff"},
    )
    if customer_id:
        await create_notification(
            db,
            user_id=customer_id,
            title=f"Enquiry Received ({ref_no})",
            message=f"We received your enquiry '{doc['subject']}'. Our team will review it and respond shortly.",
            category="enquiry",
            link="/portal",
            email_to=doc["email"],
            send_email_alert=True,
        )
    await write_audit_log(
        db,
        action="enquiry.create",
        resource_type="enquiry",
        resource_id=str(res.inserted_id),
        actor_id=current_user.id if current_user else "public",
        actor_email=current_user.email if current_user else doc["email"],
        actor_role=current_user.role if current_user else "guest",
        summary=f"Enquiry {ref_no} submitted: {doc['subject']}",
        **get_request_meta(request),
    )
    return serialize_doc(doc) or {}


@router.get("")
async def list_enquiries(
    status_filter: str = Query(default="", alias="status"),
    customer_id: str = Query(default=""),
    q: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    query: dict[str, object] = {}
    is_staff_reader = user.is_staff and user.has_permission("enquiries:read")
    if is_staff_reader:
        if customer_id.strip():
            query["customer_id"] = customer_id.strip()
    else:
        query["customer_id"] = user.id

    if status_filter:
        query["status"] = status_filter
    if q:
        rx = safe_regex(q)
        query["$or"] = [{"reference_no": rx}, {"name": rx}, {"email": rx}, {"subject": rx}, {"company_name": rx}]

    total = await db.enquiries.count_documents(query)
    docs = await db.enquiries.find(query).sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(length=page_size)
    # Strip internal notes for customers
    items = serialize_list(docs)
    if not (user.is_staff and user.has_permission("enquiries:read")):
        for item in items:
            item.pop("internal_notes", None)
    return {"items": items, "meta": build_pagination_meta(total, page, page_size)}


@router.get("/{enquiry_id}")
async def get_enquiry(
    enquiry_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    doc = await db.enquiries.find_one({"_id": parse_object_id(enquiry_id, "enquiry")})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Enquiry not found.")
    assert_customer_access_or_perm(user, doc.get("customer_id"), "enquiries:read")
    out = serialize_doc(doc) or {}
    if not (user.is_staff and user.has_permission("enquiries:read")):
        out.pop("internal_notes", None)
    return out


@router.patch("/{enquiry_id}")
async def update_enquiry(
    enquiry_id: str,
    payload: EnquiryUpdateRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("enquiries:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(enquiry_id, "enquiry")
    existing = await db.enquiries.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Enquiry not found.")
    updates = payload.model_dump(exclude_none=True)
    updates["updated_at"] = utc_now()
    await db.enquiries.update_one({"_id": oid}, {"$set": updates})

    if existing.get("customer_id") and "status" in updates:
        await create_notification(
            db,
            user_id=existing["customer_id"],
            title=f"Enquiry {existing['reference_no']} Updated",
            message=f"Status updated to '{updates['status'].replace('_', ' ')}'.",
            category="enquiry",
            link="/portal",
        )
    await write_audit_log(
        db,
        action="enquiry.update",
        resource_type="enquiry",
        resource_id=enquiry_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Updated enquiry {existing['reference_no']}",
        metadata={k: v for k, v in updates.items() if k != "updated_at"},
        **get_request_meta(request),
    )
    return serialize_doc(await db.enquiries.find_one({"_id": oid})) or {}
