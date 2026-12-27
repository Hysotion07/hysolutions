from __future__ import annotations

from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from app.core.deps import AuthenticatedUser, get_request_meta, require_any_permission, require_permission
from app.core.permissions import ADMIN_ROLES, ALL_PERMISSIONS, PERMISSION_KEYS
from app.core.security import hash_password, utc_now
from app.db.mongo import get_db
from app.db.utils import build_pagination_meta, parse_object_id, safe_regex, serialize_doc, serialize_list, slugify
from app.schemas.common import AdminUserCreateRequest, AdminUserUpdateRequest, RoleUpsertRequest
from app.services.audit import write_audit_log
from app.services.email_automation import cancel_pending_followups

router = APIRouter(prefix="/api/v1", tags=["Users & RBAC"])

_HISTORY_READ_PERMS = (
    "users:read",
    "audit:read",
    "enquiries:read",
    "quotations:read",
    "projects:read",
    "payments:read",
    "invoices:read",
    "tickets:read",
    "documents:read",
)


def _doc_sort_ts(doc: dict[str, Any]) -> float:
    for key in ("created_at", "updated_at", "issue_date"):
        val = doc.get(key)
        if isinstance(val, datetime):
            return val.timestamp()
        if isinstance(val, str) and val:
            try:
                return datetime.fromisoformat(val.replace("Z", "+00:00")).timestamp()
            except ValueError:
                pass
    return 0.0


def _matches_history_filters(doc: dict[str, Any], q_lower: str, status_lower: str, *, include_deleted: bool) -> bool:
    if not include_deleted and doc.get("is_deleted"):
        return False
    if status_lower:
        doc_status = str(doc.get("status") or "").lower()
        if doc_status != status_lower:
            return False
    if q_lower:
        haystack_parts = [
            doc.get("reference_no"),
            doc.get("quote_number"),
            doc.get("parent_quote_number"),
            doc.get("project_code"),
            doc.get("payment_number"),
            doc.get("cf_order_id_local"),
            doc.get("cf_payment_id"),
            doc.get("refund_id_local"),
            doc.get("invoice_number"),
            doc.get("ticket_number"),
            doc.get("title"),
            doc.get("subject"),
            doc.get("description"),
            doc.get("summary"),
            doc.get("action"),
            doc.get("reason"),
            doc.get("original_name"),
            doc.get("category"),
            doc.get("customer_name"),
            doc.get("customer_email"),
            doc.get("actor_email"),
            doc.get("payment_type"),
        ]
        if not any(q_lower in str(part).lower() for part in haystack_parts if part):
            return False
    return True


def _sanitize_history_subject(user_doc: dict[str, Any], *, is_staff_target: bool, actor: AuthenticatedUser) -> dict[str, Any]:
    out = serialize_doc(user_doc) or {}
    out["is_staff"] = is_staff_target
    if not actor.has_permission("users:read") and actor.id != str(user_doc["_id"]):
        keep = {"id", "full_name", "display_name", "email", "company_name", "role", "is_staff", "is_active", "created_at", "last_login_at"}
        if actor.has_permission("invoices:read"):
            keep.update({"address", "gstin"})
        out = {k: v for k, v in out.items() if k in keep}
    return out


async def _load_role_staff_map(db: Any) -> dict[str, bool]:
    roles = await db.roles.find({}, {"slug": 1, "is_staff": 1}).to_list(length=100)
    return {str(r["slug"]): bool(r.get("is_staff", False)) for r in roles}


def _dedupe_docs(docs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    seen: set[str] = set()
    out: list[dict[str, Any]] = []
    for doc in docs:
        did = str(doc.get("_id", ""))
        if did and did not in seen:
            seen.add(did)
            out.append(doc)
    out.sort(key=_doc_sort_ts, reverse=True)
    return out


@router.get("/permissions")
async def list_permissions(_: AuthenticatedUser = Depends(require_permission("roles:read"))) -> dict[str, object]:
    return {"items": ALL_PERMISSIONS}


@router.get("/roles")
async def list_roles(_: AuthenticatedUser = Depends(require_permission("roles:read"))) -> dict[str, object]:
    db = get_db()
    roles = await db.roles.find().sort("name", 1).to_list(length=100)
    return {"items": serialize_list(roles)}


@router.post("/roles", status_code=status.HTTP_201_CREATED)
async def create_role(
    payload: RoleUpsertRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("roles:write")),
) -> dict[str, object]:
    db = get_db()
    slug = slugify(payload.slug or payload.name).replace("-", "_")
    if await db.roles.find_one({"slug": slug}):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Role '{slug}' already exists.")

    valid_perms = [p for p in payload.permissions if p == "*" or p in PERMISSION_KEYS]
    now = utc_now()
    doc = {
        "slug": slug,
        "name": payload.name.strip(),
        "description": payload.description.strip(),
        "is_system": False,
        "is_staff": payload.is_staff,
        "permissions": sorted(set(valid_perms)),
        "created_at": now,
        "updated_at": now,
    }
    res = await db.roles.insert_one(doc)
    doc["_id"] = res.inserted_id
    await write_audit_log(
        db,
        action="role.create",
        resource_type="role",
        resource_id=str(res.inserted_id),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Created role '{slug}'",
        metadata={"permissions": doc["permissions"]},
        **get_request_meta(request),
    )
    return serialize_doc(doc) or {}


@router.patch("/roles/{role_id}")
async def update_role(
    role_id: str,
    payload: RoleUpsertRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("roles:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(role_id, "role")
    existing = await db.roles.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Role not found.")
    if existing.get("slug") == "super_admin" and "*" not in payload.permissions:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot revoke wildcard permissions from Super Admin.",
        )

    valid_perms = [p for p in payload.permissions if p == "*" or p in PERMISSION_KEYS]
    updates = {
        "name": payload.name.strip(),
        "description": payload.description.strip(),
        "permissions": sorted(set(valid_perms)),
        "updated_at": utc_now(),
    }
    await db.roles.update_one({"_id": oid}, {"$set": updates})
    updated = await db.roles.find_one({"_id": oid})
    await write_audit_log(
        db,
        action="role.update",
        resource_type="role",
        resource_id=role_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Updated permissions for role '{existing['slug']}'",
        metadata={"permissions": updates["permissions"]},
        **get_request_meta(request),
    )
    return serialize_doc(updated) or {}


@router.delete("/roles/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_role(
    role_id: str,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("roles:write")),
) -> None:
    db = get_db()
    oid = parse_object_id(role_id, "role")
    existing = await db.roles.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Role not found.")
    if existing.get("is_system"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="System roles cannot be deleted.")
    in_use = await db.users.count_documents({"role": existing["slug"]})
    if in_use > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete role while users are assigned to it.",
        )
    await db.roles.delete_one({"_id": oid})
    await write_audit_log(
        db,
        action="role.delete",
        resource_type="role",
        resource_id=role_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Deleted custom role '{existing['slug']}'",
        **get_request_meta(request),
    )


@router.get("/users")
async def list_users(
    q: str = Query(default="", max_length=100),
    role: str = Query(default="", max_length=60),
    type_filter: str = Query(default="", alias="type"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _: AuthenticatedUser = Depends(require_permission("users:read")),
) -> dict[str, object]:
    db = get_db()
    query: dict[str, object] = {}
    if role:
        query["role"] = role
    elif type_filter == "staff":
        staff_roles = await db.roles.find({"is_staff": True}, {"slug": 1}).to_list(length=50)
        query["role"] = {"$in": [r["slug"] for r in staff_roles]}
    elif type_filter == "customers":
        query["role"] = "customer"
    if q:
        rx = safe_regex(q)
        query["$or"] = [{"full_name": rx}, {"email": rx}, {"company_name": rx}]

    total = await db.users.count_documents(query)
    skip = (page - 1) * page_size
    docs = await db.users.find(query).sort("created_at", -1).skip(skip).limit(page_size).to_list(length=page_size)
    return {
        "items": serialize_list(docs),
        "meta": build_pagination_meta(total, page, page_size),
    }


@router.post("/users", status_code=status.HTTP_201_CREATED)
async def create_user(
    payload: AdminUserCreateRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("users:write")),
) -> dict[str, object]:
    db = get_db()
    email = payload.email.lower().strip()
    if await db.users.find_one({"email": email}):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email is already registered.")
    role_doc = await db.roles.find_one({"slug": payload.role})
    if not role_doc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Unknown role '{payload.role}'.")

    # Prevent non-super-admins from granting super_admin
    if payload.role == "super_admin" and actor.role != "super_admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Super Admin can assign Super Admin role.")

    now = utc_now()
    doc = {
        "full_name": payload.full_name.strip(),
        "email": email,
        "password_hash": hash_password(payload.password),
        "role": payload.role,
        "phone": payload.phone.strip(),
        "company_name": payload.company_name.strip(),
        "address": "",
        "gstin": "",
        "is_active": payload.is_active,
        "email_verified": True,
        "token_version": 0,
        "created_at": now,
        "updated_at": now,
    }
    res = await db.users.insert_one(doc)
    doc["_id"] = res.inserted_id
    await write_audit_log(
        db,
        action="user.create",
        resource_type="user",
        resource_id=str(res.inserted_id),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Created user {email} with role '{payload.role}'",
        **get_request_meta(request),
    )
    return serialize_doc(doc) or {}


@router.patch("/users/{user_id}")
async def update_user(
    user_id: str,
    payload: AdminUserUpdateRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("users:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(user_id, "user")
    existing = await db.users.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    updates = payload.model_dump(exclude_none=True)
    if "role" in updates:
        role_doc = await db.roles.find_one({"slug": updates["role"]})
        if not role_doc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown role.")
        if updates["role"] == "super_admin" and actor.role != "super_admin":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Super Admin can assign Super Admin role.")
        if str(existing["_id"]) == actor.id and updates["role"] != actor.role:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot change your own role.")
        updates["token_version"] = int(existing.get("token_version", 0)) + 1

    if "is_active" in updates and not updates["is_active"]:
        if str(existing["_id"]) == actor.id:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot deactivate your own account.")
        updates["token_version"] = int(existing.get("token_version", 0)) + 1
        await db.refresh_tokens.update_many({"user_id": user_id}, {"$set": {"revoked": True}})

    updates["updated_at"] = utc_now()
    await db.users.update_one({"_id": oid}, {"$set": updates})
    updated = await db.users.find_one({"_id": oid})
    await write_audit_log(
        db,
        action="user.update",
        resource_type="user",
        resource_id=user_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Updated user {existing['email']}",
        metadata={k: v for k, v in updates.items() if k not in {"updated_at", "token_version"}},
        **get_request_meta(request),
    )
    return serialize_doc(updated) or {}


@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_user(
    user_id: str,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("users:write")),
) -> None:
    db = get_db()
    oid = parse_object_id(user_id, "user")
    existing = await db.users.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    target_id = str(existing["_id"])
    target_role = str(existing.get("role", ""))
    target_email = str(existing.get("email", ""))

    if target_id == actor.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot delete your own account.")

    if target_role == "super_admin":
        if actor.role != "super_admin":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only Super Admin can delete a Super Admin account.",
            )
        if await db.users.count_documents({"role": "super_admin"}) <= 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot delete the last remaining Super Admin account.",
            )

    now = utc_now()
    had_deletion_request = bool(existing.get("deletion_requested_at"))

    await cancel_pending_followups(db, user_id=target_id, reason="user_deleted")
    await db.refresh_tokens.update_many({"user_id": target_id}, {"$set": {"revoked": True}})
    await db.email_verification_tokens.update_many({"user_id": target_id, "used": False}, {"$set": {"used": True}})
    await db.password_reset_tokens.update_many({"user_id": target_id, "used": False}, {"$set": {"used": True}})
    await db.account_deletion_requests.update_many(
        {"user_id": target_id, "status": "pending"},
        {"$set": {"status": "completed", "processed_by": actor.id, "processed_at": now, "updated_at": now}},
    )

    await db.users.delete_one({"_id": oid})
    await write_audit_log(
        db,
        action="user.delete",
        resource_type="user",
        resource_id=target_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Deleted user {target_email} (role '{target_role}')",
        metadata={
            "deleted_email": target_email,
            "deleted_role": target_role,
            "had_deletion_request": had_deletion_request,
        },
        **get_request_meta(request),
    )


@router.get("/history/subjects")
async def list_history_subjects(
    type_filter: str = Query(default="customers", alias="type"),
    q: str = Query(default="", max_length=100),
    limit: int = Query(default=50, ge=1, le=100),
    actor: AuthenticatedUser = Depends(require_any_permission(*_HISTORY_READ_PERMS)),
) -> dict[str, object]:
    """List customers or staff accounts eligible for history inspection within the actor's permissions."""
    db = get_db()
    can_read_users = actor.has_permission("users:read")
    q_clean = q.strip()
    q_lower = q_clean.lower()

    if type_filter == "staff" and not (can_read_users or actor.has_permission("audit:read")):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Staff history directory requires 'users:read' or 'audit:read' permission.",
        )

    role_staff_map = await _load_role_staff_map(db)

    if can_read_users:
        query: dict[str, object] = {}
        if type_filter == "staff":
            staff_slugs = [slug for slug, is_staff in role_staff_map.items() if is_staff] or list(ADMIN_ROLES)
            query["role"] = {"$in": staff_slugs}
        elif type_filter == "customers":
            query["role"] = "customer"
        if q_clean:
            rx = safe_regex(q_clean)
            query["$or"] = [{"full_name": rx}, {"email": rx}, {"company_name": rx}]
        docs = await db.users.find(query).sort("full_name", 1).limit(limit).to_list(length=limit)
        items = [
            {
                "id": str(d["_id"]),
                "full_name": d.get("full_name", ""),
                "email": d.get("email", ""),
                "company_name": d.get("company_name", ""),
                "role": d.get("role", "customer"),
                "is_staff": role_staff_map.get(str(d.get("role", "customer")), str(d.get("role", "")) in ADMIN_ROLES),
                "is_active": bool(d.get("is_active", True)),
            }
            for d in docs
        ]
        return {"items": items, "can_browse_staff": True, "source": "users"}

    # Fallback for finance/support/etc. without users:read: derive customer list ONLY from authorized modules.
    subjects: dict[str, dict[str, Any]] = {}
    if type_filter in {"", "customers"}:
        sources: list[tuple[str, str]] = [
            ("payments:read", "payments"),
            ("invoices:read", "invoices"),
            ("quotations:read", "quotations"),
            ("projects:read", "projects"),
            ("enquiries:read", "enquiries"),
            ("tickets:read", "support_tickets"),
        ]
        for perm, col_name in sources:
            if not actor.has_permission(perm):
                continue
            rows = await db[col_name].find(
                {},
                {"customer_id": 1, "customer_name": 1, "customer_email": 1, "name": 1, "email": 1, "company_name": 1},
            ).sort("created_at", -1).limit(200).to_list(length=200)
            for row in rows:
                cid = str(row.get("customer_id") or "").strip()
                if not cid:
                    continue
                if cid not in subjects:
                    subjects[cid] = {
                        "id": cid,
                        "full_name": str(row.get("customer_name") or row.get("name") or "Customer"),
                        "email": str(row.get("customer_email") or row.get("email") or ""),
                        "company_name": str(row.get("company_name") or ""),
                        "role": "customer",
                        "is_staff": False,
                        "is_active": True,
                    }
    items = list(subjects.values())
    if q_lower:
        items = [
            s for s in items
            if q_lower in s["full_name"].lower() or q_lower in s["email"].lower() or q_lower in s["company_name"].lower()
        ]
    items.sort(key=lambda s: (s["full_name"].lower(), s["email"].lower()))
    return {
        "items": items[:limit],
        "can_browse_staff": actor.has_permission("audit:read"),
        "source": "modules",
    }


@router.get("/users/{user_id}/history")
async def get_user_history(
    user_id: str,
    q: str = Query(default="", max_length=100),
    status_filter: str = Query(default="", alias="status", max_length=60),
    include_deleted: bool = Query(default=True),
    limit: int = Query(default=50, ge=1, le=200),
    actor: AuthenticatedUser = Depends(require_any_permission(*_HISTORY_READ_PERMS)),
) -> dict[str, object]:
    """Return RBAC-scoped history for either a customer (orders, quotes, projects, tickets, etc.) or a staff member."""
    db = get_db()
    oid = parse_object_id(user_id, "user")
    target = await db.users.find_one({"_id": oid})
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    target_id = str(target["_id"])
    target_role = str(target.get("role", "customer"))
    role_staff_map = await _load_role_staff_map(db)
    target_is_staff = role_staff_map.get(target_role, target_role in ADMIN_ROLES)

    if target_is_staff and not (actor.has_permission("users:read") or actor.has_permission("audit:read") or actor.id == target_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Viewing another staff member's history requires 'users:read' or 'audit:read' permission.",
        )

    q_lower = q.strip().lower()
    status_lower = status_filter.strip().lower()

    def _filter_list(docs: list[dict[str, Any]]) -> list[dict[str, Any]]:
        matched = [d for d in docs if _matches_history_filters(d, q_lower, status_lower, include_deleted=include_deleted)]
        matched.sort(key=_doc_sort_ts, reverse=True)
        return matched[:limit]

    allowed_sections: list[str] = []
    sections: dict[str, list[dict[str, Any]]] = {}
    summary: dict[str, Any] = {}

    if not target_is_staff:
        # Customer history
        raw_enquiries: list[dict[str, Any]] = []
        raw_quotations: list[dict[str, Any]] = []
        raw_projects: list[dict[str, Any]] = []
        raw_payments: list[dict[str, Any]] = []
        raw_refunds: list[dict[str, Any]] = []
        raw_invoices: list[dict[str, Any]] = []
        raw_tickets: list[dict[str, Any]] = []
        raw_documents: list[dict[str, Any]] = []
        raw_audits: list[dict[str, Any]] = []

        quote_map: dict[str, str] = {}
        project_map: dict[str, str] = {}
        related_ids: set[str] = {target_id}

        if actor.has_permission("enquiries:read"):
            allowed_sections.append("enquiries")
            raw_enquiries = await db.enquiries.find({"customer_id": target_id}).sort("created_at", -1).limit(200).to_list(length=200)
            related_ids.update(str(d["_id"]) for d in raw_enquiries)

        if actor.has_permission("quotations:read"):
            allowed_sections.append("quotations")
            raw_quotations = await db.quotations.find({"customer_id": target_id}).sort("created_at", -1).limit(200).to_list(length=200)
            quote_map = {str(d["_id"]): str(d.get("quote_number", "")) for d in raw_quotations}
            related_ids.update(quote_map.keys())

        if actor.has_permission("projects:read"):
            allowed_sections.append("projects")
            raw_projects = await db.projects.find({"customer_id": target_id}).sort("created_at", -1).limit(200).to_list(length=200)
            project_map = {str(d["_id"]): str(d.get("project_code", "")) for d in raw_projects}
            related_ids.update(project_map.keys())

        if actor.has_permission("payments:read"):
            allowed_sections.extend(["payments", "refunds"])
            raw_payments = await db.payments.find({"customer_id": target_id}).sort("created_at", -1).limit(200).to_list(length=200)
            raw_refunds = await db.refunds.find({"customer_id": target_id}).sort("created_at", -1).limit(200).to_list(length=200)
            related_ids.update(str(d["_id"]) for d in raw_payments)
            related_ids.update(str(d["_id"]) for d in raw_refunds)

            # Attach linked payment counts by status onto quotations when both sections are visible
            if raw_quotations:
                q_pay_counts: dict[str, dict[str, int]] = {}
                for pay in raw_payments:
                    qid = str(pay.get("quotation_id") or "")
                    if qid:
                        st = str(pay.get("status") or "unknown")
                        bucket = q_pay_counts.setdefault(qid, {})
                        bucket[st] = bucket.get(st, 0) + 1
                for qdoc in raw_quotations:
                    qdoc["linked_payment_counts"] = q_pay_counts.get(str(qdoc["_id"]), {})

        if actor.has_permission("invoices:read"):
            allowed_sections.append("invoices")
            raw_invoices = await db.invoices.find({"customer_id": target_id}).sort("created_at", -1).limit(200).to_list(length=200)
            related_ids.update(str(d["_id"]) for d in raw_invoices)

        if actor.has_permission("tickets:read"):
            allowed_sections.append("tickets")
            raw_tickets = await db.support_tickets.find({"customer_id": target_id}).sort("updated_at", -1).limit(200).to_list(length=200)
            related_ids.update(str(d["_id"]) for d in raw_tickets)

        if actor.has_permission("documents:read"):
            allowed_sections.append("documents")
            raw_documents = await db.documents.find({"customer_id": target_id, "visibility": "private"}).sort("created_at", -1).limit(200).to_list(length=200)
            related_ids.update(str(d["_id"]) for d in raw_documents)

        if actor.has_permission("audit:read"):
            allowed_sections.append("audit_logs")
            actor_logs = await db.audit_logs.find({"actor_id": target_id}).sort("created_at", -1).limit(200).to_list(length=200)
            target_logs = await db.audit_logs.find({"resource_id": target_id}).sort("created_at", -1).limit(200).to_list(length=200)
            rel_list = list(related_ids - {target_id})[:150]
            rel_logs: list[dict[str, Any]] = []
            if rel_list:
                rel_logs = await db.audit_logs.find({"resource_id": {"$in": rel_list}}).sort("created_at", -1).limit(200).to_list(length=200)
            raw_audits = _dedupe_docs([*actor_logs, *target_logs, *rel_logs])

        # Enrich payments with quotation & project reference codes
        if raw_payments:
            if not quote_map:
                missing_qids = {str(p["quotation_id"]) for p in raw_payments if p.get("quotation_id")}
                q_oids = []
                for qid in missing_qids:
                    try:
                        q_oids.append(parse_object_id(qid, "quotation"))
                    except HTTPException:
                        pass
                if q_oids:
                    q_docs = await db.quotations.find({"_id": {"$in": q_oids}}, {"quote_number": 1}).to_list(length=len(q_oids))
                    quote_map = {str(d["_id"]): str(d.get("quote_number", "")) for d in q_docs}
            if not project_map:
                missing_pids = {str(p["project_id"]) for p in raw_payments if p.get("project_id")}
                p_oids = []
                for pid in missing_pids:
                    try:
                        p_oids.append(parse_object_id(pid, "project"))
                    except HTTPException:
                        pass
                if p_oids:
                    p_docs = await db.projects.find({"_id": {"$in": p_oids}}, {"project_code": 1}).to_list(length=len(p_oids))
                    project_map = {str(d["_id"]): str(d.get("project_code", "")) for d in p_docs}
            for pay in raw_payments:
                if pay.get("quotation_id"):
                    pay["quote_number"] = quote_map.get(str(pay["quotation_id"]), "")
                if pay.get("project_id"):
                    pay["project_code"] = project_map.get(str(pay["project_id"]), "")

        # Compute unfiltered summary metrics (respecting include_deleted)
        def _count_active(docs: list[dict[str, Any]]) -> list[dict[str, Any]]:
            return docs if include_deleted else [d for d in docs if not d.get("is_deleted")]

        active_enq = _count_active(raw_enquiries)
        active_quo = _count_active(raw_quotations)
        active_prj = _count_active(raw_projects)
        active_tkt = _count_active(raw_tickets)
        summary = {
            "total_enquiries": len(active_enq) if "enquiries" in allowed_sections else None,
            "total_quotations": len(active_quo) if "quotations" in allowed_sections else None,
            "total_projects": len(active_prj) if "projects" in allowed_sections else None,
            "total_payments": len(raw_payments) if "payments" in allowed_sections else None,
            "paid_payments_count": sum(1 for p in raw_payments if p.get("status") in {"paid", "partially_refunded"}) if "payments" in allowed_sections else None,
            "pending_payments_count": sum(1 for p in raw_payments if p.get("status") == "pending") if "payments" in allowed_sections else None,
            "failed_payments_count": sum(1 for p in raw_payments if p.get("status") == "failed") if "payments" in allowed_sections else None,
            "total_paid_amount": round(
                sum(float(p.get("amount", 0)) for p in raw_payments if p.get("status") in {"paid", "partially_refunded", "refunded"}),
                2,
            ) if "payments" in allowed_sections else None,
            "total_refunded_amount": round(sum(float(p.get("refunded_amount", 0)) for p in raw_payments), 2) if "payments" in allowed_sections else None,
            "total_invoices": len(raw_invoices) if "invoices" in allowed_sections else None,
            "total_tickets": len(active_tkt) if "tickets" in allowed_sections else None,
            "total_documents": len(raw_documents) if "documents" in allowed_sections else None,
            "audit_events_count": len(raw_audits) if "audit_logs" in allowed_sections else None,
        }

        if "enquiries" in allowed_sections:
            sections["enquiries"] = serialize_list(_filter_list(raw_enquiries))
        if "quotations" in allowed_sections:
            sections["quotations"] = serialize_list(_filter_list(raw_quotations))
        if "projects" in allowed_sections:
            sections["projects"] = serialize_list(_filter_list(raw_projects))
        if "payments" in allowed_sections:
            sections["payments"] = serialize_list(_filter_list(raw_payments))
        if "refunds" in allowed_sections:
            sections["refunds"] = serialize_list(_filter_list(raw_refunds))
        if "invoices" in allowed_sections:
            sections["invoices"] = serialize_list(_filter_list(raw_invoices))
        if "tickets" in allowed_sections:
            sections["tickets"] = serialize_list(_filter_list(raw_tickets))
        if "documents" in allowed_sections:
            sections["documents"] = serialize_list(_filter_list(raw_documents))
        if "audit_logs" in allowed_sections:
            sections["audit_logs"] = serialize_list(_filter_list(raw_audits))
    else:
        # Staff history
        raw_audits = []
        raw_projects = []
        raw_tasks: list[dict[str, Any]] = []
        raw_quotations = []
        raw_enquiries = []
        raw_tickets = []
        raw_refunds = []
        raw_documents = []

        if actor.has_permission("audit:read") or actor.id == target_id:
            allowed_sections.append("audit_logs")
            actor_logs = await db.audit_logs.find({"actor_id": target_id}).sort("created_at", -1).limit(200).to_list(length=200)
            target_logs = (
                await db.audit_logs.find({"resource_id": target_id}).sort("created_at", -1).limit(100).to_list(length=100)
                if actor.has_permission("audit:read")
                else []
            )
            raw_audits = _dedupe_docs([*actor_logs, *target_logs])

        if actor.has_permission("projects:read"):
            allowed_sections.extend(["managed_projects", "assigned_tasks"])
            raw_projects = await db.projects.find({"manager_id": target_id}).sort("created_at", -1).limit(200).to_list(length=200)
            raw_tasks = await db.tasks.find({"assignee_id": target_id}).sort("created_at", -1).limit(200).to_list(length=200)

        if actor.has_permission("quotations:read"):
            allowed_sections.append("quotations")
            q_created = await db.quotations.find({"created_by": target_id}).sort("created_at", -1).limit(200).to_list(length=200)
            q_sent = await db.quotations.find({"sent_by": target_id}).sort("created_at", -1).limit(200).to_list(length=200)
            q_deleted = await db.quotations.find({"deleted_by": target_id}).sort("created_at", -1).limit(200).to_list(length=200)
            merged_q = _dedupe_docs([*q_created, *q_sent, *q_deleted])
            for qdoc in merged_q:
                tags: list[str] = []
                if qdoc.get("created_by") == target_id:
                    tags.append("created")
                if qdoc.get("sent_by") == target_id:
                    tags.append("sent")
                if qdoc.get("deleted_by") == target_id:
                    tags.append("deleted")
                qdoc["staff_actions"] = tags
            raw_quotations = merged_q

        if actor.has_permission("enquiries:read"):
            allowed_sections.append("enquiries")
            raw_enquiries = await db.enquiries.find({"assigned_to": target_id}).sort("created_at", -1).limit(200).to_list(length=200)

        if actor.has_permission("tickets:read"):
            allowed_sections.append("tickets")
            raw_tickets = await db.support_tickets.find({"assigned_to": target_id}).sort("updated_at", -1).limit(200).to_list(length=200)

        if actor.has_permission("payments:read"):
            allowed_sections.append("refunds")
            raw_refunds = await db.refunds.find({"initiated_by": target_id}).sort("created_at", -1).limit(200).to_list(length=200)

        if actor.has_permission("documents:read"):
            allowed_sections.append("documents")
            raw_documents = await db.documents.find({"uploaded_by": target_id, "visibility": "private"}).sort("created_at", -1).limit(200).to_list(length=200)

        def _active(docs: list[dict[str, Any]]) -> list[dict[str, Any]]:
            return docs if include_deleted else [d for d in docs if not d.get("is_deleted")]

        summary = {
            "audit_events_count": len(raw_audits) if "audit_logs" in allowed_sections else None,
            "managed_projects_count": len(_active(raw_projects)) if "managed_projects" in allowed_sections else None,
            "assigned_tasks_count": len(_active(raw_tasks)) if "assigned_tasks" in allowed_sections else None,
            "total_quotations": len(_active(raw_quotations)) if "quotations" in allowed_sections else None,
            "total_enquiries": len(raw_enquiries) if "enquiries" in allowed_sections else None,
            "total_tickets": len(_active(raw_tickets)) if "tickets" in allowed_sections else None,
            "initiated_refunds_count": len(raw_refunds) if "refunds" in allowed_sections else None,
            "total_documents": len(raw_documents) if "documents" in allowed_sections else None,
        }

        if "audit_logs" in allowed_sections:
            sections["audit_logs"] = serialize_list(_filter_list(raw_audits))
        if "managed_projects" in allowed_sections:
            sections["managed_projects"] = serialize_list(_filter_list(raw_projects))
        if "assigned_tasks" in allowed_sections:
            sections["assigned_tasks"] = serialize_list(_filter_list(raw_tasks))
        if "quotations" in allowed_sections:
            sections["quotations"] = serialize_list(_filter_list(raw_quotations))
        if "enquiries" in allowed_sections:
            sections["enquiries"] = serialize_list(_filter_list(raw_enquiries))
        if "tickets" in allowed_sections:
            sections["tickets"] = serialize_list(_filter_list(raw_tickets))
        if "refunds" in allowed_sections:
            sections["refunds"] = serialize_list(_filter_list(raw_refunds))
        if "documents" in allowed_sections:
            sections["documents"] = serialize_list(_filter_list(raw_documents))

    return {
        "user": _sanitize_history_subject(target, is_staff_target=target_is_staff, actor=actor),
        "history_type": "staff" if target_is_staff else "customer",
        "allowed_sections": allowed_sections,
        "summary": summary,
        "sections": sections,
    }
