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
from app.schemas.common import NotificationBroadcastRequest, TicketCreateRequest, TicketReplyRequest, TicketUpdateRequest
from app.services.audit import write_audit_log
from app.services.notifications import create_notification, notify_staff_by_roles

router = APIRouter(prefix="/api/v1", tags=["Support & Notifications"])


# -------------------- SUPPORT TICKETS --------------------


@router.get("/tickets")
async def list_tickets(
    status_filter: str = Query(default="", alias="status"),
    priority: str = Query(default=""),
    category: str = Query(default=""),
    customer_id: str = Query(default=""),
    q: str = Query(default=""),
    include_deleted: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    query: dict[str, object] = {}
    is_staff_reader = user.is_staff and user.has_permission("tickets:read")
    if not is_staff_reader:
        query["customer_id"] = user.id
        query["is_deleted"] = {"$ne": True}
    else:
        if customer_id.strip():
            query["customer_id"] = customer_id.strip()
        if not include_deleted:
            query["is_deleted"] = {"$ne": True}
    if status_filter:
        query["status"] = status_filter
    if priority:
        query["priority"] = priority
    if category:
        query["category"] = category
    if q:
        rx = safe_regex(q)
        or_fields = [{"ticket_number": rx}, {"subject": rx}, {"customer_name": rx}]
        if is_staff_reader:
            or_fields.append({"customer_email": rx})
        query["$or"] = or_fields
    total = await db.support_tickets.count_documents(query)
    docs = await db.support_tickets.find(query).sort("updated_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(length=page_size)
    items = serialize_list(docs)
    if not is_staff_reader:
        for item in items:
            item["messages"] = [m for m in item.get("messages", []) if not m.get("is_internal")]
    return {"items": items, "meta": build_pagination_meta(total, page, page_size)}


@router.get("/tickets/{ticket_id}")
async def get_ticket(
    ticket_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    doc = await db.support_tickets.find_one({"_id": parse_object_id(ticket_id, "ticket")})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Support ticket not found.")
    assert_customer_access_or_perm(user, doc.get("customer_id"), "tickets:read")
    is_staff_reader = user.is_staff and user.has_permission("tickets:read")
    if not is_staff_reader and doc.get("is_deleted"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Support ticket not found.")
    out = serialize_doc(doc) or {}
    if not is_staff_reader:
        out["messages"] = [m for m in out.get("messages", []) if not m.get("is_internal")]
    return out


@router.post("/tickets", status_code=status.HTTP_201_CREATED)
async def create_ticket(
    payload: TicketCreateRequest,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    now = utc_now()
    ticket_number = await next_sequence(db, "TKT")
    doc = {
        "ticket_number": ticket_number,
        "customer_id": user.id,
        "customer_name": user.full_name,
        "customer_email": user.email,
        "project_id": payload.project_id,
        "subject": payload.subject.strip(),
        "category": payload.category,
        "priority": payload.priority,
        "status": "open",
        "assigned_to": None,
        "is_deleted": False,
        "deleted_at": None,
        "deleted_by": None,
        "deleted_by_email": None,
        "delete_reason": "",
        "previous_status": None,
        "messages": [
            {
                "sender_id": user.id,
                "sender_name": user.full_name,
                "sender_role": user.role,
                "is_staff": user.is_staff,
                "is_internal": False,
                "message": payload.message.strip(),
                "created_at": now,
            }
        ],
        "created_at": now,
        "updated_at": now,
    }
    res = await db.support_tickets.insert_one(doc)
    doc["_id"] = res.inserted_id
    await notify_staff_by_roles(
        db,
        title=f"New Ticket {ticket_number} ({payload.priority.upper()})",
        message=f"{user.full_name}: {doc['subject']}",
        category="support",
        link="/admin/tickets",
        roles={"super_admin", "manager", "support_staff", "project_manager"},
    )
    await write_audit_log(
        db,
        action="ticket.create",
        resource_type="ticket",
        resource_id=str(res.inserted_id),
        actor_id=user.id,
        actor_email=user.email,
        actor_role=user.role,
        summary=f"Created support ticket {ticket_number}",
        **get_request_meta(request),
    )
    return serialize_doc(doc) or {}


@router.post("/tickets/{ticket_id}/reply")
async def reply_ticket(
    ticket_id: str,
    payload: TicketReplyRequest,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(ticket_id, "ticket")
    ticket = await db.support_tickets.find_one({"_id": oid})
    if not ticket:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Support ticket not found.")
    assert_customer_access_or_perm(user, ticket.get("customer_id"), "tickets:write")
    is_staff_writer = user.is_staff and user.has_permission("tickets:write")
    if ticket.get("is_deleted"):
        if not is_staff_writer:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Support ticket not found.")
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Restore this deleted ticket before replying.")
    is_internal = bool(payload.is_internal and is_staff_writer)

    now = utc_now()
    msg = {
        "sender_id": user.id,
        "sender_name": user.full_name,
        "sender_role": user.role,
        "is_staff": user.is_staff,
        "is_internal": is_internal,
        "message": payload.message.strip(),
        "created_at": now,
    }
    next_status = ticket.get("status", "open")
    if not is_internal:
        next_status = "waiting_customer" if user.is_staff else "in_progress"
    await db.support_tickets.update_one(
        {"_id": oid},
        {"$push": {"messages": msg}, "$set": {"status": next_status, "updated_at": now}},
    )
    if user.is_staff and not is_internal:
        await create_notification(
            db,
            user_id=ticket["customer_id"],
            title=f"Reply on Ticket {ticket['ticket_number']}",
            message=f"Support replied to '{ticket['subject']}'.",
            category="support",
            link="/portal/support",
            email_to=ticket.get("customer_email"),
            send_email_alert=True,
        )
    elif not user.is_staff:
        await notify_staff_by_roles(
            db,
            title=f"Customer Reply on {ticket['ticket_number']}",
            message=f"{user.full_name} replied to '{ticket['subject']}'.",
            category="support",
            link="/admin/tickets",
            roles={"super_admin", "manager", "support_staff"},
        )
    updated = await db.support_tickets.find_one({"_id": oid})
    out = serialize_doc(updated) or {}
    if not (user.is_staff and user.has_permission("tickets:read")):
        out["messages"] = [m for m in out.get("messages", []) if not m.get("is_internal")]
    return out


@router.patch("/tickets/{ticket_id}")
async def update_ticket(
    ticket_id: str,
    payload: TicketUpdateRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("tickets:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(ticket_id, "ticket")
    ticket = await db.support_tickets.find_one({"_id": oid})
    if not ticket:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Support ticket not found.")
    if ticket.get("is_deleted"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Restore this deleted ticket before updating it.")
    updates = payload.model_dump(exclude_none=True)
    updates["updated_at"] = utc_now()
    await db.support_tickets.update_one({"_id": oid}, {"$set": updates})
    if "status" in updates:
        await create_notification(
            db,
            user_id=ticket["customer_id"],
            title=f"Ticket {ticket['ticket_number']} Status Updated",
            message=f"Your ticket is now '{updates['status'].replace('_', ' ')}'.",
            category="support",
            link="/portal/support",
        )
    await write_audit_log(
        db,
        action="ticket.update",
        resource_type="ticket",
        resource_id=ticket_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Updated ticket {ticket['ticket_number']}",
        **get_request_meta(request),
    )
    return serialize_doc(await db.support_tickets.find_one({"_id": oid})) or {}


@router.delete("/tickets/{ticket_id}")
async def delete_ticket(
    ticket_id: str,
    request: Request,
    reason: str = Query(default="", max_length=500),
    actor: AuthenticatedUser = Depends(require_permission("tickets:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(ticket_id, "ticket")
    ticket = await db.support_tickets.find_one({"_id": oid})
    if not ticket:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Support ticket not found.")
    if ticket.get("is_deleted"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Support ticket is already deleted.")
    now = utc_now()
    prev_status = ticket.get("status", "open")
    await db.support_tickets.update_one(
        {"_id": oid},
        {
            "$set": {
                "is_deleted": True,
                "previous_status": prev_status,
                "deleted_at": now,
                "deleted_by": actor.id,
                "deleted_by_email": actor.email,
                "delete_reason": reason.strip(),
                "updated_at": now,
            }
        },
    )
    await write_audit_log(
        db,
        action="ticket.delete",
        resource_type="ticket",
        resource_id=ticket_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Soft-deleted support ticket {ticket['ticket_number']} (was {prev_status})",
        metadata={"previous_status": prev_status, "message_count": len(ticket.get("messages", [])), "reason": reason.strip()[:200]},
        **get_request_meta(request),
    )
    return serialize_doc(await db.support_tickets.find_one({"_id": oid})) or {}


@router.post("/tickets/{ticket_id}/restore")
async def restore_ticket(
    ticket_id: str,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("tickets:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(ticket_id, "ticket")
    ticket = await db.support_tickets.find_one({"_id": oid})
    if not ticket:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Support ticket not found.")
    if not ticket.get("is_deleted"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Support ticket is not deleted.")
    restored_status = ticket.get("previous_status") or ticket.get("status") or "open"
    now = utc_now()
    await db.support_tickets.update_one(
        {"_id": oid},
        {
            "$set": {
                "is_deleted": False,
                "status": restored_status,
                "deleted_at": None,
                "deleted_by": None,
                "deleted_by_email": None,
                "delete_reason": "",
                "previous_status": None,
                "updated_at": now,
            }
        },
    )
    await write_audit_log(
        db,
        action="ticket.restore",
        resource_type="ticket",
        resource_id=ticket_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Restored support ticket {ticket['ticket_number']} to '{restored_status}'",
        metadata={"restored_status": restored_status},
        **get_request_meta(request),
    )
    return serialize_doc(await db.support_tickets.find_one({"_id": oid})) or {}


# -------------------- NOTIFICATIONS --------------------


@router.get("/notifications")
async def list_notifications(
    unread_only: bool = Query(default=False),
    limit: int = Query(default=40, ge=1, le=100),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    query: dict[str, object] = {"user_id": user.id}
    if unread_only:
        query["is_read"] = False
    docs = await db.notifications.find(query).sort("created_at", -1).limit(limit).to_list(length=limit)
    unread_count = await db.notifications.count_documents({"user_id": user.id, "is_read": False})
    return {"items": serialize_list(docs), "unread_count": unread_count}


@router.patch("/notifications/{notification_id}/read")
async def mark_notification_read(
    notification_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(notification_id, "notification")
    await db.notifications.update_one({"_id": oid, "user_id": user.id}, {"$set": {"is_read": True}})
    return {"ok": True}


@router.post("/notifications/read-all")
async def mark_all_notifications_read(user: AuthenticatedUser = Depends(get_current_user)) -> dict[str, object]:
    db = get_db()
    await db.notifications.update_many({"user_id": user.id, "is_read": False}, {"$set": {"is_read": True}})
    return {"ok": True}


@router.post("/notifications/broadcast", status_code=status.HTTP_201_CREATED)
async def broadcast_notification(
    payload: NotificationBroadcastRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("notifications:write")),
) -> dict[str, object]:
    db = get_db()
    recipients: list[dict] = []
    if payload.target_user_ids:
        oids = [parse_object_id(uid, "user") for uid in payload.target_user_ids]
        recipients = await db.users.find({"_id": {"$in": oids}}, {"_id": 1, "email": 1}).to_list(length=200)
    elif payload.target_role:
        recipients = await db.users.find({"role": payload.target_role, "is_active": True}, {"_id": 1, "email": 1}).to_list(length=500)
    else:
        recipients = await db.users.find({"is_active": True}, {"_id": 1, "email": 1}).to_list(length=500)

    for rec in recipients:
        await create_notification(
            db,
            user_id=str(rec["_id"]),
            title=payload.title,
            message=payload.message,
            category=payload.category,
            link=payload.link,
            email_to=rec.get("email"),
            send_email_alert=payload.send_email_alert,
        )
    await write_audit_log(
        db,
        action="notification.broadcast",
        resource_type="notification",
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Sent notification '{payload.title}' to {len(recipients)} user(s)",
        **get_request_meta(request),
    )
    return {"sent_count": len(recipients)}
