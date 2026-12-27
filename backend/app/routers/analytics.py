from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query

from app.core.deps import AuthenticatedUser, get_current_user, require_permission
from app.db.mongo import get_db
from app.db.utils import build_pagination_meta, safe_regex, serialize_list

router = APIRouter(prefix="/api/v1", tags=["Analytics & Audit Logs"])


@router.get("/analytics/dashboard")
async def get_admin_dashboard_analytics(
    _: AuthenticatedUser = Depends(require_permission("dashboard:read")),
) -> dict[str, object]:
    db = get_db()
    total_customers = await db.users.count_documents({"role": "customer"})
    total_staff = await db.users.count_documents({"role": {"$ne": "customer"}})
    total_enquiries = await db.enquiries.count_documents({})
    open_enquiries = await db.enquiries.count_documents({"status": {"$in": ["new", "in_review", "qualified"]}})
    total_quotations = await db.quotations.count_documents({"is_deleted": {"$ne": True}})
    approved_quotations = await db.quotations.count_documents(
        {"is_deleted": {"$ne": True}, "status": {"$in": ["approved", "advance_paid", "fully_paid"]}}
    )
    total_projects = await db.projects.count_documents({"is_deleted": {"$ne": True}})
    active_projects = await db.projects.count_documents(
        {"is_deleted": {"$ne": True}, "status": {"$in": ["planning", "in_progress", "review"]}}
    )
    open_tickets = await db.support_tickets.count_documents(
        {"is_deleted": {"$ne": True}, "status": {"$in": ["open", "in_progress", "waiting_customer"]}}
    )
    unpaid_invoices = await db.invoices.count_documents({"status": {"$in": ["issued", "partially_paid"]}})

    paid_payments = await db.payments.find({"status": {"$in": ["paid", "partially_refunded", "refunded"]}}).to_list(length=5000)
    gross_revenue = round(sum(float(p.get("amount", 0)) for p in paid_payments), 2)
    total_refunds = round(sum(float(p.get("refunded_amount", 0)) for p in paid_payments), 2)
    net_revenue = round(gross_revenue - total_refunds, 2)

    # Monthly revenue trend for last 6 months from real payment records
    now = datetime.now(timezone.utc)
    month_buckets: dict[str, float] = {}
    month_order: list[str] = []
    for offset in range(5, -1, -1):
        d = (now.replace(day=1) - timedelta(days=offset * 28)).replace(day=1)
        label = d.strftime("%b %Y")
        if label not in month_buckets:
            month_buckets[label] = 0.0
            month_order.append(label)
    for p in paid_payments:
        dt = p.get("paid_at") or p.get("created_at")
        if isinstance(dt, datetime):
            label = dt.strftime("%b %Y")
            if label in month_buckets:
                month_buckets[label] = round(
                    month_buckets[label] + float(p.get("amount", 0)) - float(p.get("refunded_amount", 0)),
                    2,
                )
    revenue_series = [{"month": m, "revenue": month_buckets[m]} for m in month_order]

    # Project status distribution
    project_docs = await db.projects.find({"is_deleted": {"$ne": True}}, {"status": 1}).to_list(length=2000)
    proj_counts: dict[str, int] = defaultdict(int)
    for p in project_docs:
        proj_counts[str(p.get("status", "planning"))] += 1
    project_breakdown = [{"status": k, "count": v} for k, v in proj_counts.items()]

    # Enquiry status distribution
    enq_docs = await db.enquiries.find({}, {"status": 1}).to_list(length=2000)
    enq_counts: dict[str, int] = defaultdict(int)
    for e in enq_docs:
        enq_counts[str(e.get("status", "new"))] += 1
    enquiry_breakdown = [{"status": k, "count": v} for k, v in enq_counts.items()]

    recent_enquiries = await db.enquiries.find().sort("created_at", -1).limit(5).to_list(length=5)
    recent_payments = await db.payments.find().sort("created_at", -1).limit(5).to_list(length=5)
    recent_audits = await db.audit_logs.find().sort("created_at", -1).limit(8).to_list(length=8)

    return {
        "metrics": {
            "total_customers": total_customers,
            "total_staff": total_staff,
            "total_enquiries": total_enquiries,
            "open_enquiries": open_enquiries,
            "total_quotations": total_quotations,
            "approved_quotations": approved_quotations,
            "total_projects": total_projects,
            "active_projects": active_projects,
            "open_tickets": open_tickets,
            "unpaid_invoices": unpaid_invoices,
            "gross_revenue": gross_revenue,
            "total_refunds": total_refunds,
            "net_revenue": net_revenue,
        },
        "revenue_series": revenue_series,
        "project_breakdown": project_breakdown,
        "enquiry_breakdown": enquiry_breakdown,
        "recent_enquiries": serialize_list(recent_enquiries),
        "recent_payments": serialize_list(recent_payments),
        "recent_activity": serialize_list(recent_audits),
    }


@router.get("/portal/summary")
async def get_customer_portal_summary(user: AuthenticatedUser = Depends(get_current_user)) -> dict[str, object]:
    db = get_db()
    uid = user.id
    projects = await db.projects.find({"customer_id": uid, "is_deleted": {"$ne": True}}).sort("updated_at", -1).to_list(length=50)
    quotations = await db.quotations.find({"customer_id": uid, "is_deleted": {"$ne": True}, "status": {"$ne": "draft"}}).sort("created_at", -1).to_list(length=50)
    payments = await db.payments.find({"customer_id": uid}).sort("created_at", -1).to_list(length=50)
    invoices = await db.invoices.find({"customer_id": uid, "status": {"$ne": "draft"}}).sort("created_at", -1).to_list(length=50)
    tickets = await db.support_tickets.find({"customer_id": uid, "is_deleted": {"$ne": True}}).sort("updated_at", -1).to_list(length=50)
    unread_notifications = await db.notifications.count_documents({"user_id": uid, "is_read": False})

    total_paid = round(sum(float(p.get("amount", 0)) - float(p.get("refunded_amount", 0)) for p in payments if p.get("status") in {"paid", "partially_refunded"}), 2)
    pending_quotes = sum(1 for q in quotations if q.get("status") in {"sent", "approved"})
    active_projects = sum(1 for p in projects if p.get("status") in {"planning", "in_progress", "review"})
    open_tickets = sum(1 for t in tickets if t.get("status") in {"open", "in_progress", "waiting_customer"})

    return {
        "metrics": {
            "active_projects": active_projects,
            "total_projects": len(projects),
            "pending_quotations": pending_quotes,
            "open_tickets": open_tickets,
            "total_paid": total_paid,
            "invoices_count": len(invoices),
            "unread_notifications": unread_notifications,
        },
        "recent_projects": serialize_list(projects[:5]),
        "pending_quotes": serialize_list([q for q in quotations if q.get("status") in {"sent", "approved", "advance_paid"}][:5]),
        "recent_payments": serialize_list(payments[:5]),
    }


@router.get("/audit-logs")
async def list_audit_logs(
    resource_type: str = Query(default=""),
    resource_id: str = Query(default=""),
    actor_id: str = Query(default=""),
    actor_email: str = Query(default=""),
    action: str = Query(default=""),
    q: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=30, ge=1, le=100),
    _: AuthenticatedUser = Depends(require_permission("audit:read")),
) -> dict[str, object]:
    db = get_db()
    query: dict[str, object] = {}
    if resource_type:
        query["resource_type"] = resource_type
    if resource_id:
        query["resource_id"] = resource_id
    if actor_id:
        query["actor_id"] = actor_id
    if actor_email:
        query["actor_email"] = safe_regex(actor_email)
    if action:
        query["action"] = safe_regex(action)
    if q:
        rx = safe_regex(q)
        query["$or"] = [{"summary": rx}, {"actor_email": rx}, {"action": rx}]
    total = await db.audit_logs.count_documents(query)
    docs = await db.audit_logs.find(query).sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(length=page_size)
    return {"items": serialize_list(docs), "meta": build_pagination_meta(total, page, page_size)}
