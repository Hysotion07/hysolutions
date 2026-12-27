from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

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
from app.db.utils import build_pagination_meta, next_sequence, parse_object_id, safe_regex, serialize_doc, serialize_list, supports_transactions
from app.schemas.common import (
    QuotationCreateRequest,
    QuotationDecisionRequest,
    QuotationReviseRequest,
    QuotationSendRequest,
    QuotationUpdateRequest,
)
from app.services.audit import write_audit_log
from app.services.notifications import create_notification, notify_staff_by_roles
from app.services.workflow import compute_quote_totals

router = APIRouter(prefix="/api/v1/quotations", tags=["Quotations"])

_PROTECTED_QUOTE_STATUSES = {"advance_paid", "fully_paid"}
_SUPERSEDABLE_PARENT_STATUSES = {"sent", "revision_requested", "approved", "rejected", "expired"}


def _as_utc(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, str) and value:
        try:
            dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    return None


class _DeleteBlockedError(Exception):
    def __init__(self, quote_number: str, blockers: list[str], payments_count: int) -> None:
        self.quote_number = quote_number
        self.blockers = blockers
        self.payments_count = payments_count


async def _format_payment_breakdown(db: Any, quotation_id: str) -> str:
    try:
        rows = await db.payments.find({"quotation_id": quotation_id}, {"status": 1}).to_list(length=500)
    except Exception:
        return ""
    if not rows:
        return ""
    counts: dict[str, int] = {}
    for row in rows:
        st = str(row.get("status") or "unknown").replace("_", " ")
        counts[st] = counts.get(st, 0) + 1
    parts = [f"{count} {label}" for label, count in sorted(counts.items(), key=lambda item: (-item[1], item[0]))]
    return f" ({', '.join(parts)})"


async def _find_quotation_links(db: Any, quotation_id: str, existing: dict[str, Any]) -> dict[str, Any]:
    paid_amount = float(existing.get("paid_amount") or 0.0)
    payments_count = await db.payments.count_documents({"quotation_id": quotation_id})
    invoices_count = await db.invoices.count_documents({"quotation_id": quotation_id})
    projects_count = await db.projects.count_documents({"quotation_id": quotation_id})
    child_revisions_count = await db.quotations.count_documents(
        {"parent_quotation_id": quotation_id, "is_deleted": {"$ne": True}}
    )
    return {
        "paid_amount": paid_amount,
        "payments_count": payments_count,
        "invoices_count": invoices_count,
        "projects_count": projects_count,
        "child_revisions_count": child_revisions_count,
        "has_financial_links": paid_amount > 0 or payments_count > 0 or invoices_count > 0 or projects_count > 0,
    }


async def _supersede_parent_if_eligible(
    db: Any,
    child_doc: dict[str, Any],
    *,
    now: datetime,
    actor: AuthenticatedUser,
    request: Request,
) -> dict[str, Any]:
    parent_id = child_doc.get("parent_quotation_id")
    if not parent_id:
        return {"superseded": False, "parent_kept_active": False}
    try:
        parent_oid = parse_object_id(parent_id, "quotation")
    except HTTPException:
        return {"superseded": False, "parent_kept_active": False}
    parent = await db.quotations.find_one({"_id": parent_oid})
    if not parent or parent.get("is_deleted"):
        return {"superseded": False, "parent_kept_active": False}

    links = await _find_quotation_links(db, str(parent["_id"]), parent)
    if links["has_financial_links"] or parent.get("status") in _PROTECTED_QUOTE_STATUSES:
        return {"superseded": False, "parent_kept_active": True, "parent_quote_number": parent.get("quote_number")}

    if parent.get("status") in _SUPERSEDABLE_PARENT_STATUSES:
        await db.quotations.update_one(
            {"_id": parent_oid},
            {
                "$set": {
                    "status": "superseded",
                    "superseded_by_id": str(child_doc["_id"]),
                    "superseded_by_quote_number": child_doc.get("quote_number"),
                    "superseded_at": now,
                    "updated_at": now,
                }
            },
        )
        await write_audit_log(
            db,
            action="quotation.supersede",
            resource_type="quotation",
            resource_id=str(parent["_id"]),
            actor_id=actor.id,
            actor_email=actor.email,
            actor_role=actor.role,
            summary=f"Quotation {parent.get('quote_number')} superseded by {child_doc.get('quote_number')}",
            metadata={"superseded_by_id": str(child_doc["_id"]), "superseded_by_quote_number": child_doc.get("quote_number")},
            **get_request_meta(request),
        )
        return {"superseded": True, "parent_kept_active": False, "parent_quote_number": parent.get("quote_number")}
    return {"superseded": False, "parent_kept_active": False}


async def _issue_draft_quotation(
    db: Any,
    existing: dict[str, Any],
    *,
    actor: AuthenticatedUser,
    request: Request,
    notes: str = "",
) -> tuple[dict[str, Any], dict[str, Any]]:
    now = utc_now()
    oid = existing["_id"]
    updates: dict[str, Any] = {
        "status": "sent",
        "sent_at": existing.get("sent_at") or now,
        "sent_by": actor.id,
        "updated_at": now,
    }
    if notes.strip():
        updates["send_notes"] = notes.strip()

    await db.quotations.update_one({"_id": oid}, {"$set": updates})
    updated = await db.quotations.find_one({"_id": oid}) or existing

    supersede_info = await _supersede_parent_if_eligible(db, updated, now=now, actor=actor, request=request)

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
        action="quotation.send",
        resource_type="quotation",
        resource_id=str(oid),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Sent quotation {existing['quote_number']} to {existing.get('customer_email', '')}",
        metadata={
            "total_amount": updated.get("total_amount"),
            "currency": updated.get("currency"),
            "parent_superseded": supersede_info.get("superseded", False),
            "parent_kept_active": supersede_info.get("parent_kept_active", False),
        },
        **get_request_meta(request),
    )
    return updated, supersede_info


@router.get("")
async def list_quotations(
    status_filter: str = Query(default="", alias="status"),
    customer_id: str = Query(default=""),
    q: str = Query(default=""),
    include_deleted: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    is_staff_reader = user.is_staff and user.has_permission("quotations:read")
    query: dict[str, object] = {}

    if not is_staff_reader:
        query["customer_id"] = user.id
        query["is_deleted"] = {"$ne": True}
        if status_filter == "draft":
            return {"items": [], "meta": build_pagination_meta(0, page, page_size)}
        query["status"] = status_filter if status_filter else {"$ne": "draft"}
    else:
        if customer_id.strip():
            query["customer_id"] = customer_id.strip()
        if not include_deleted:
            query["is_deleted"] = {"$ne": True}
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
    is_staff_reader = user.is_staff and user.has_permission("quotations:read")
    if not is_staff_reader and (doc.get("status") == "draft" or doc.get("is_deleted")):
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
        "revision_number": 1,
        "parent_quotation_id": None,
        "root_quotation_id": None,
        "superseded_by_id": None,
        "superseded_by_quote_number": None,
        "superseded_at": None,
        "is_deleted": False,
        "deleted_at": None,
        "deleted_by": None,
        "deleted_by_email": None,
        "delete_reason": "",
        "previous_status": None,
        "sent_at": now if payload.send_immediately else None,
        "sent_by": actor.id if payload.send_immediately else None,
        "approved_at": None,
        "created_by": actor.id,
        "created_at": now,
        "updated_at": now,
    }
    res = await db.quotations.insert_one(doc)
    doc["_id"] = res.inserted_id
    doc["root_quotation_id"] = str(res.inserted_id)
    await db.quotations.update_one({"_id": res.inserted_id}, {"$set": {"root_quotation_id": str(res.inserted_id)}})

    if payload.enquiry_id:
        try:
            enq_oid = parse_object_id(payload.enquiry_id, "enquiry")
            enq = await db.enquiries.find_one({"_id": enq_oid})
            if enq and (not enq.get("customer_id") or enq.get("customer_id") == str(customer["_id"])):
                await db.enquiries.update_one(
                    {"_id": enq_oid},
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
    if existing.get("is_deleted"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Restore this deleted quotation before editing it.",
        )

    current_status = existing.get("status", "draft")
    raw_updates = payload.model_dump(exclude_none=True)
    if "valid_until" in payload.model_fields_set and payload.valid_until is None:
        raw_updates["valid_until"] = None
    if current_status != "draft":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Quotations in status '{current_status}' cannot be edited directly. Create a revision instead to preserve quotation history.",
        )

    requested_status = raw_updates.pop("status", None)
    if requested_status not in {None, "draft", "sent"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Draft quotations can only stay in 'draft' or be sent to the customer.",
        )

    recalc_items = raw_updates.get("items") or existing.get("items", [])
    discount = raw_updates.get("discount_amount", existing.get("discount_amount", 0.0))
    tax_rate = raw_updates.get("tax_rate_percent", existing.get("tax_rate_percent", 18.0))
    advance_pct = raw_updates.get("advance_percent", existing.get("advance_percent", 50.0))
    totals = compute_quote_totals(recalc_items, discount_amount=discount, tax_rate_percent=tax_rate, advance_percent=advance_pct)

    now = utc_now()
    updates = {**raw_updates, **totals, "updated_at": now}
    await db.quotations.update_one({"_id": oid}, {"$set": updates})
    updated = await db.quotations.find_one({"_id": oid}) or existing

    await write_audit_log(
        db,
        action="quotation.update",
        resource_type="quotation",
        resource_id=quotation_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Updated draft quotation {existing['quote_number']}",
        metadata={"changed_fields": sorted(raw_updates.keys()), "total_amount": updated.get("total_amount")},
        **get_request_meta(request),
    )

    if requested_status == "sent":
        updated, _ = await _issue_draft_quotation(db, updated, actor=actor, request=request)

    return serialize_doc(updated) or {}


@router.post("/{quotation_id}/send")
async def send_quotation(
    quotation_id: str,
    request: Request,
    payload: QuotationSendRequest | None = None,
    actor: AuthenticatedUser = Depends(require_permission("quotations:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(quotation_id, "quotation")
    existing = await db.quotations.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")
    if existing.get("is_deleted"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Restore this quotation before sending it.")
    if existing.get("status") != "draft":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Only draft quotations can be sent (current status: '{existing.get('status')}'). Create a revision to reissue changes.",
        )

    updated, supersede_info = await _issue_draft_quotation(
        db,
        existing,
        actor=actor,
        request=request,
        notes=(payload.notes if payload else ""),
    )
    out = serialize_doc(updated) or {}
    out["parent_superseded"] = supersede_info.get("superseded", False)
    out["parent_kept_active"] = supersede_info.get("parent_kept_active", False)
    return out


@router.post("/{quotation_id}/revise", status_code=status.HTTP_201_CREATED)
async def revise_quotation(
    quotation_id: str,
    request: Request,
    payload: QuotationReviseRequest | None = None,
    actor: AuthenticatedUser = Depends(require_permission("quotations:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(quotation_id, "quotation")
    existing = await db.quotations.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")
    if existing.get("is_deleted"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Cannot revise a deleted quotation. Restore it first.")

    current_status = existing.get("status")
    if current_status == "draft":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Draft quotations can be edited directly without creating a revision.",
        )
    if current_status == "fully_paid":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Fully paid quotations cannot be revised. Create a new quotation for additional scope.",
        )
    if current_status == "superseded":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This quotation has already been superseded. Revise the latest active quotation instead.",
        )

    overrides = payload.model_dump(exclude_none=True) if payload else {}
    reason = str(overrides.pop("reason", "") or "").strip()

    items_src = overrides.get("items") or existing.get("items", [])
    totals = compute_quote_totals(
        items_src,
        discount_amount=overrides.get("discount_amount", existing.get("discount_amount", 0.0)),
        tax_rate_percent=overrides.get("tax_rate_percent", existing.get("tax_rate_percent", 18.0)),
        advance_percent=overrides.get("advance_percent", existing.get("advance_percent", 50.0)),
    )

    now = utc_now()
    quote_number = await next_sequence(db, "QUO")
    root_id = str(existing.get("root_quotation_id") or existing["_id"])
    siblings = await db.quotations.find({"root_quotation_id": root_id}, {"revision_number": 1}).to_list(length=200)
    max_rev = max([int(existing.get("revision_number") or 1)] + [int(s.get("revision_number") or 1) for s in siblings])
    next_rev = max_rev + 1
    parent_links = await _find_quotation_links(db, quotation_id, existing)

    new_doc = {
        "quote_number": quote_number,
        "customer_id": existing["customer_id"],
        "customer_name": existing.get("customer_name", ""),
        "customer_email": existing.get("customer_email", ""),
        "enquiry_id": existing.get("enquiry_id"),
        "service_id": existing.get("service_id"),
        "title": str(overrides.get("title") or existing.get("title") or "").strip(),
        "scope_summary": str(overrides.get("scope_summary") if "scope_summary" in overrides else existing.get("scope_summary") or "").strip(),
        "currency": existing.get("currency", "INR"),
        **totals,
        "paid_amount": 0.0,
        "milestones": overrides.get("milestones") if "milestones" in overrides else (existing.get("milestones") or []),
        "valid_until": overrides.get("valid_until") if "valid_until" in overrides else existing.get("valid_until"),
        "terms": str(overrides.get("terms") if "terms" in overrides else existing.get("terms") or "").strip(),
        "status": "draft",
        "customer_notes": "",
        "revision_number": next_rev,
        "parent_quotation_id": quotation_id,
        "parent_quote_number": existing.get("quote_number"),
        "root_quotation_id": root_id,
        "revision_reason": reason,
        "superseded_by_id": None,
        "superseded_by_quote_number": None,
        "superseded_at": None,
        "is_deleted": False,
        "deleted_at": None,
        "deleted_by": None,
        "deleted_by_email": None,
        "delete_reason": "",
        "previous_status": None,
        "sent_at": None,
        "sent_by": None,
        "approved_at": None,
        "created_by": actor.id,
        "created_at": now,
        "updated_at": now,
    }
    res = await db.quotations.insert_one(new_doc)
    new_doc["_id"] = res.inserted_id

    await write_audit_log(
        db,
        action="quotation.revise",
        resource_type="quotation",
        resource_id=str(res.inserted_id),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Created draft revision {quote_number} (Rev {next_rev}) from {existing['quote_number']}",
        metadata={
            "parent_quotation_id": quotation_id,
            "parent_quote_number": existing.get("quote_number"),
            "parent_has_financial_links": parent_links["has_financial_links"],
            "reason": reason[:200],
        },
        **get_request_meta(request),
    )

    out = serialize_doc(new_doc) or {}
    out["parent_has_financial_links"] = parent_links["has_financial_links"]
    if parent_links["has_financial_links"]:
        out["warning"] = (
            f"Original quotation {existing['quote_number']} has linked payments, invoices, or projects. "
            "It will remain preserved and active when this revision is sent."
        )
    return out


@router.delete("/{quotation_id}")
async def delete_quotation(
    quotation_id: str,
    request: Request,
    reason: str = Query(default="", max_length=500),
    actor: AuthenticatedUser = Depends(require_permission("quotations:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(quotation_id, "quotation")
    def _collect_delete_blockers(doc_state: dict[str, Any], link_info: dict[str, Any], *, include_superseded: bool = False) -> list[str]:
        found: list[str] = []
        status_val = doc_state.get("status", "draft")
        if include_superseded and status_val == "superseded":
            found.append("superseded revision status")
        if status_val in _PROTECTED_QUOTE_STATUSES or link_info["paid_amount"] > 0:
            found.append("recorded payments")
        if link_info["payments_count"] > 0:
            found.append(f"{link_info['payments_count']} linked payment(s)")
        if link_info["invoices_count"] > 0:
            found.append(f"{link_info['invoices_count']} linked invoice(s)")
        if link_info["projects_count"] > 0:
            found.append(f"{link_info['projects_count']} linked project(s)")
        if link_info["child_revisions_count"] > 0:
            found.append(f"{link_info['child_revisions_count']} active revision(s)")
        return found

    if supports_transactions(db):
        async def _delete_quotation_tx(tx: Any) -> tuple[dict[str, Any], str]:
            tx_existing = await tx.quotations.find_one({"_id": oid})
            if not tx_existing:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")
            if tx_existing.get("is_deleted"):
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Quotation is already deleted.")
            tx_status = tx_existing.get("status", "draft")
            if tx_status == "superseded":
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Superseded quotations are preserved for revision history and cannot be deleted.",
                )
            tx_links = await _find_quotation_links(tx, quotation_id, tx_existing)
            tx_blockers = _collect_delete_blockers(tx_existing, tx_links)
            if tx_blockers:
                raise _DeleteBlockedError(tx_existing["quote_number"], tx_blockers, tx_links["payments_count"])
            tx_now = utc_now()
            await tx.quotations.update_one(
                {"_id": oid},
                {
                    "$set": {
                        "is_deleted": True,
                        "previous_status": tx_status,
                        "deleted_at": tx_now,
                        "deleted_by": actor.id,
                        "deleted_by_email": actor.email,
                        "delete_reason": reason.strip(),
                        "updated_at": tx_now,
                    }
                },
            )
            return tx_existing, tx_status

        try:
            existing, current_status = await db.run_in_transaction(_delete_quotation_tx)
        except _DeleteBlockedError as blocked:
            enriched_blockers = list(blocked.blockers)
            if blocked.payments_count > 0:
                breakdown = await _format_payment_breakdown(db, quotation_id)
                if breakdown:
                    target_label = f"{blocked.payments_count} linked payment(s)"
                    enriched_blockers = [f"{b}{breakdown}" if b == target_label else b for b in enriched_blockers]
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Cannot delete {blocked.quote_number} because it has {', '.join(enriched_blockers)}. History and financial records must be preserved.",
            )
    else:
        existing = await db.quotations.find_one({"_id": oid})
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")
        if existing.get("is_deleted"):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Quotation is already deleted.")

        current_status = existing.get("status", "draft")
        if current_status == "superseded":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Superseded quotations are preserved for revision history and cannot be deleted.",
            )

        links = await _find_quotation_links(db, quotation_id, existing)
        blockers = _collect_delete_blockers(existing, links)
        if blockers:
            if links["payments_count"] > 0:
                breakdown = await _format_payment_breakdown(db, quotation_id)
                if breakdown:
                    target_label = f"{links['payments_count']} linked payment(s)"
                    blockers = [f"{b}{breakdown}" if b == target_label else b for b in blockers]
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Cannot delete {existing['quote_number']} because it has {', '.join(blockers)}. History and financial records must be preserved.",
            )

        now = utc_now()
        updates = {
            "is_deleted": True,
            "previous_status": current_status,
            "deleted_at": now,
            "deleted_by": actor.id,
            "deleted_by_email": actor.email,
            "delete_reason": reason.strip(),
            "updated_at": now,
        }
        await db.quotations.update_one({"_id": oid}, {"$set": updates})

        # Post-write re-check with compensating rollback for non-transactional adapters.
        fresh = await db.quotations.find_one({"_id": oid}) or existing
        post_links = await _find_quotation_links(db, quotation_id, fresh)
        post_blockers = _collect_delete_blockers(fresh, post_links, include_superseded=True)
        if post_blockers:
            await db.quotations.update_one(
                {"_id": oid},
                {
                    "$set": {
                        "is_deleted": False,
                        "deleted_at": None,
                        "deleted_by": None,
                        "deleted_by_email": None,
                        "delete_reason": "",
                        "previous_status": None,
                        "updated_at": utc_now(),
                    }
                },
            )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Deletion aborted for {existing['quote_number']} because concurrent activity created {', '.join(post_blockers)}.",
            )

    await write_audit_log(
        db,
        action="quotation.delete",
        resource_type="quotation",
        resource_id=quotation_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Soft-deleted quotation {existing['quote_number']} (was {current_status})",
        metadata={"previous_status": current_status, "reason": reason.strip()[:200]},
        **get_request_meta(request),
    )
    return serialize_doc(await db.quotations.find_one({"_id": oid})) or {}


@router.post("/{quotation_id}/restore")
async def restore_quotation(
    quotation_id: str,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("quotations:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(quotation_id, "quotation")
    existing = await db.quotations.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")
    if not existing.get("is_deleted"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Quotation is not deleted.")

    restored_status = existing.get("previous_status") or existing.get("status") or "draft"
    now = utc_now()
    await db.quotations.update_one(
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
        action="quotation.restore",
        resource_type="quotation",
        resource_id=quotation_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Restored quotation {existing['quote_number']} to '{restored_status}'",
        metadata={"restored_status": restored_status},
        **get_request_meta(request),
    )
    return serialize_doc(await db.quotations.find_one({"_id": oid})) or {}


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
    if not existing or existing.get("is_deleted"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quotation not found.")
    if existing.get("customer_id") != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the assigned customer can respond to this quotation.")
    if existing.get("status") not in {"sent", "revision_requested"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Quotation in status '{existing.get('status')}' cannot be updated by decision.",
        )

    valid_until = _as_utc(existing.get("valid_until"))
    if payload.decision == "approve" and valid_until and valid_until < utc_now():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This quotation has expired. Please request a revised quotation.",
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
