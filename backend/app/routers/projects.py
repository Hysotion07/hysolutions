from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from app.core.deps import (
    AuthenticatedUser,
    assert_customer_access_or_perm,
    get_current_user,
    get_request_meta,
    require_permission,
)
from app.core.permissions import role_has_permission
from app.core.security import utc_now
from app.db.mongo import get_db
from app.db.utils import build_pagination_meta, next_sequence, parse_object_id, safe_regex, serialize_doc, serialize_list, supports_transactions
from app.schemas.common import (
    MilestoneCreateRequest,
    MilestoneUpdateRequest,
    ProjectCreateRequest,
    ProjectUpdateRequest,
    TaskCreateRequest,
    TaskUpdateRequest,
)
from app.services.audit import write_audit_log
from app.services.notifications import create_notification
from app.services.workflow import recalculate_project_progress

router = APIRouter(prefix="/api/v1", tags=["Projects, Milestones & Tasks"])


async def _get_eligible_manager_roles(db) -> dict[str, dict]:
    roles = await db.roles.find({}).to_list(length=100)
    return {
        str(r["slug"]): r
        for r in roles
        if r.get("is_staff") and role_has_permission(list(r.get("permissions") or []), "projects:write")
    }


async def _resolve_eligible_manager(db, manager_id: str | None) -> dict[str, str] | None:
    cleaned = (manager_id or "").strip()
    if not cleaned:
        return None
    oid = parse_object_id(cleaned, "project manager")
    candidate = await db.users.find_one({"_id": oid})
    if not candidate:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Selected project manager was not found.")
    if not candidate.get("is_active", False):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot assign a project to an inactive account.",
        )
    role_slug = str(candidate.get("role") or "")
    role_doc = await db.roles.find_one({"slug": role_slug})
    if not role_doc or not role_doc.get("is_staff") or not role_has_permission(
        list(role_doc.get("permissions") or []), "projects:write"
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Selected user is not an eligible member of the project management team (requires an active staff role with projects:write permission).",
        )
    return {
        "manager_id": str(candidate["_id"]),
        "manager_name": str(candidate.get("full_name") or ""),
        "manager_email": str(candidate.get("email") or ""),
        "manager_role": role_slug,
    }


def _sanitize_project_for_reader(project_doc: dict, is_staff_reader: bool) -> dict:
    if is_staff_reader:
        return project_doc
    cleaned = dict(project_doc)
    for internal_key in ("manager_id", "manager_email", "manager_role", "assigned_by", "assignment_history"):
        cleaned.pop(internal_key, None)
    return cleaned


@router.get("/projects/eligible-managers")
async def list_eligible_project_managers(
    _: AuthenticatedUser = Depends(require_permission("projects:write")),
) -> dict[str, object]:
    db = get_db()
    eligible_roles = await _get_eligible_manager_roles(db)
    if not eligible_roles:
        return {"items": []}
    docs = await db.users.find(
        {"is_active": True, "role": {"$in": list(eligible_roles.keys())}},
        {"_id": 1, "full_name": 1, "email": 1, "role": 1},
    ).sort("full_name", 1).to_list(length=200)
    items = [
        {
            "id": str(d["_id"]),
            "full_name": d.get("full_name", ""),
            "email": d.get("email", ""),
            "role": d.get("role", ""),
            "role_name": eligible_roles.get(str(d.get("role", "")), {}).get("name", d.get("role", "")),
        }
        for d in docs
    ]
    return {"items": items}


@router.get("/projects")
async def list_projects(
    status_filter: str = Query(default="", alias="status"),
    priority: str = Query(default=""),
    customer_id: str = Query(default=""),
    manager_id: str = Query(default=""),
    q: str = Query(default=""),
    include_deleted: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    is_staff_reader = user.is_staff and user.has_permission("projects:read")
    query: dict[str, object] = {}
    if not is_staff_reader:
        query["customer_id"] = user.id
        query["is_deleted"] = {"$ne": True}
    else:
        if customer_id.strip():
            query["customer_id"] = customer_id.strip()
        if not include_deleted:
            query["is_deleted"] = {"$ne": True}
        if manager_id == "unassigned":
            query["manager_id"] = {"$in": [None, ""]}
        elif manager_id:
            query["manager_id"] = manager_id
    if status_filter:
        query["status"] = status_filter
    if priority:
        query["priority"] = priority
    if q:
        rx = safe_regex(q)
        or_fields = [{"project_code": rx}, {"title": rx}, {"customer_name": rx}]
        if is_staff_reader:
            or_fields.append({"customer_email": rx})
        query["$or"] = or_fields

    total = await db.projects.count_documents(query)
    docs = await db.projects.find(query).sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(length=page_size)
    items = [_sanitize_project_for_reader(item, is_staff_reader) for item in serialize_list(docs)]
    return {"items": items, "meta": build_pagination_meta(total, page, page_size)}


@router.get("/projects/{project_id}")
async def get_project_detail(
    project_id: str,
    include_deleted: bool = Query(default=False),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    doc = await db.projects.find_one({"_id": parse_object_id(project_id, "project")})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
    assert_customer_access_or_perm(user, doc.get("customer_id"), "projects:read")
    is_staff_reader = user.is_staff and user.has_permission("projects:read")
    if not is_staff_reader and doc.get("is_deleted"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    show_deleted = is_staff_reader and include_deleted
    milestone_query: dict[str, object] = {"project_id": project_id}
    if not show_deleted:
        milestone_query["is_deleted"] = {"$ne": True}
    milestones = await db.milestones.find(milestone_query).sort("order", 1).to_list(length=100)

    task_query: dict[str, object] = {"project_id": project_id}
    if not is_staff_reader:
        task_query["visible_to_customer"] = True
        task_query["is_deleted"] = {"$ne": True}
    elif not show_deleted:
        task_query["is_deleted"] = {"$ne": True}
    tasks = await db.tasks.find(task_query).sort("created_at", -1).to_list(length=200)
    documents = await db.documents.find({"project_id": project_id}).sort("created_at", -1).to_list(length=100)
    payments = await db.payments.find({"project_id": project_id}).sort("created_at", -1).to_list(length=100)
    invoices = await db.invoices.find({"project_id": project_id}).sort("created_at", -1).to_list(length=100)

    out = _sanitize_project_for_reader(serialize_doc(doc) or {}, is_staff_reader)
    out["milestones"] = serialize_list(milestones)
    out["tasks"] = serialize_list(tasks)
    out["documents"] = serialize_list(documents)
    out["payments"] = serialize_list(payments)
    out["invoices"] = serialize_list(invoices)
    return out


@router.post("/projects", status_code=status.HTTP_201_CREATED)
async def create_project(
    payload: ProjectCreateRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("projects:write")),
) -> dict[str, object]:
    db = get_db()
    customer = await db.users.find_one({"_id": parse_object_id(payload.customer_id, "customer")})
    if not customer:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Customer not found.")
    if payload.quotation_id:
        quote = await db.quotations.find_one({"_id": parse_object_id(payload.quotation_id, "quotation")})
        if not quote:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Linked quotation not found.")
        if quote.get("customer_id") != str(customer["_id"]):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Linked quotation belongs to a different customer.")
        if quote.get("is_deleted"):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Cannot create a project linked to a deleted quotation.")
        if quote.get("status") == "superseded":
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Cannot create a project linked to a superseded quotation.")

    resolved_manager = await _resolve_eligible_manager(db, payload.manager_id)
    now = utc_now()
    project_code = await next_sequence(db, "PRJ")
    assignment_history: list[dict[str, object]] = []
    if resolved_manager:
        assignment_history.append(
            {
                "from_manager_id": None,
                "from_manager_name": None,
                "from_manager_email": None,
                "to_manager_id": resolved_manager["manager_id"],
                "to_manager_name": resolved_manager["manager_name"],
                "to_manager_email": resolved_manager["manager_email"],
                "assigned_by_id": actor.id,
                "assigned_by_email": actor.email,
                "assigned_at": now,
            }
        )
    doc = {
        **payload.model_dump(),
        "project_code": project_code,
        "customer_id": str(customer["_id"]),
        "customer_name": customer.get("full_name", ""),
        "customer_email": customer.get("email", ""),
        "manager_id": resolved_manager["manager_id"] if resolved_manager else None,
        "manager_name": resolved_manager["manager_name"] if resolved_manager else "",
        "manager_email": resolved_manager["manager_email"] if resolved_manager else "",
        "manager_role": resolved_manager["manager_role"] if resolved_manager else "",
        "assigned_at": now if resolved_manager else None,
        "assigned_by": actor.email if resolved_manager else None,
        "assignment_history": assignment_history,
        "progress_percent": 0,
        "paid_amount": 0.0,
        "is_deleted": False,
        "deleted_at": None,
        "deleted_by": None,
        "deleted_by_email": None,
        "delete_reason": "",
        "previous_status": None,
        "created_at": now,
        "updated_at": now,
    }
    if payload.quotation_id and supports_transactions(db):
        quote_oid = parse_object_id(payload.quotation_id, "quotation")

        async def _create_project_tx(tx: Any) -> Any:
            quote = await tx.quotations.find_one({"_id": quote_oid})
            if not quote:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Linked quotation not found.")
            if quote.get("customer_id") != str(customer["_id"]):
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Linked quotation belongs to a different customer.")
            if quote.get("is_deleted"):
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Cannot create a project linked to a deleted quotation.")
            if quote.get("status") == "superseded":
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Cannot create a project linked to a superseded quotation.")
            return await tx.projects.insert_one(doc)

        try:
            res = await db.run_in_transaction(_create_project_tx)
        except HTTPException as conflict_exc:
            if conflict_exc.status_code == status.HTTP_409_CONFLICT:
                await write_audit_log(
                    db,
                    action="project.create_aborted_conflict",
                    resource_type="project",
                    resource_id=project_code,
                    actor_id=actor.id,
                    actor_email=actor.email,
                    actor_role=actor.role,
                    summary=f"Aborted project {project_code} after concurrent change to quotation {payload.quotation_id}",
                    metadata={"quotation_id": payload.quotation_id, "detail": str(conflict_exc.detail)},
                    **get_request_meta(request),
                )
            raise
        doc["_id"] = res.inserted_id
    else:
        res = await db.projects.insert_one(doc)
        doc["_id"] = res.inserted_id

        # Post-insert re-check for non-transactional adapters.
        if payload.quotation_id:
            quote_after = await db.quotations.find_one({"_id": parse_object_id(payload.quotation_id, "quotation")})
            if not quote_after or quote_after.get("is_deleted") or quote_after.get("status") == "superseded":
                await db.projects.delete_one({"_id": res.inserted_id})
                await write_audit_log(
                    db,
                    action="project.create_aborted_conflict",
                    resource_type="project",
                    resource_id=str(res.inserted_id),
                    actor_id=actor.id,
                    actor_email=actor.email,
                    actor_role=actor.role,
                    summary=f"Aborted project {project_code} after concurrent change to quotation {payload.quotation_id}",
                    metadata={"quotation_id": payload.quotation_id},
                    **get_request_meta(request),
                )
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Linked quotation was deleted or superseded while creating this project.",
                )
    await create_notification(
        db,
        user_id=str(customer["_id"]),
        title=f"Project {project_code} Created",
        message=f"Project '{doc['title']}' has been set up in your customer portal.",
        category="project",
        link=f"/portal/projects/{res.inserted_id}",
        email_to=customer.get("email"),
        send_email_alert=True,
    )
    await write_audit_log(
        db,
        action="project.create",
        resource_type="project",
        resource_id=str(res.inserted_id),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Created project {project_code}: {doc['title']}",
        **get_request_meta(request),
    )
    return serialize_doc(doc) or {}


@router.patch("/projects/{project_id}")
async def update_project(
    project_id: str,
    payload: ProjectUpdateRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("projects:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(project_id, "project")
    existing = await db.projects.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
    if existing.get("is_deleted"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Restore this deleted project before editing it.")
    updates = payload.model_dump(exclude_none=True)
    for field_name in ("start_date", "target_end_date"):
        if field_name in payload.model_fields_set and getattr(payload, field_name) is None:
            updates[field_name] = None

    now = utc_now()
    assignment_event: dict[str, object] | None = None
    if "manager_id" in payload.model_fields_set:
        incoming_raw = (payload.manager_id or "").strip() or None
        current_manager_id = (existing.get("manager_id") or "").strip() or None
        if incoming_raw != current_manager_id:
            resolved_manager = await _resolve_eligible_manager(db, incoming_raw)
            history = list(existing.get("assignment_history") or [])
            history_entry = {
                "from_manager_id": current_manager_id,
                "from_manager_name": existing.get("manager_name") or None,
                "from_manager_email": existing.get("manager_email") or None,
                "to_manager_id": resolved_manager["manager_id"] if resolved_manager else None,
                "to_manager_name": resolved_manager["manager_name"] if resolved_manager else None,
                "to_manager_email": resolved_manager["manager_email"] if resolved_manager else None,
                "assigned_by_id": actor.id,
                "assigned_by_email": actor.email,
                "assigned_at": now,
            }
            history.append(history_entry)
            updates["manager_id"] = resolved_manager["manager_id"] if resolved_manager else None
            updates["manager_name"] = resolved_manager["manager_name"] if resolved_manager else ""
            updates["manager_email"] = resolved_manager["manager_email"] if resolved_manager else ""
            updates["manager_role"] = resolved_manager["manager_role"] if resolved_manager else ""
            updates["assigned_at"] = now if resolved_manager else None
            updates["assigned_by"] = actor.email
            updates["assignment_history"] = history
            action_name = (
                "project.unassign"
                if not resolved_manager
                else "project.reassign"
                if current_manager_id
                else "project.assign"
            )
            assignment_event = {"action": action_name, "entry": history_entry}
        else:
            updates.pop("manager_id", None)

    updates["updated_at"] = now
    await db.projects.update_one({"_id": oid}, {"$set": updates})
    if "status" in updates and existing.get("customer_id"):
        await create_notification(
            db,
            user_id=existing["customer_id"],
            title=f"Project {existing['project_code']} Status Updated",
            message=f"'{existing['title']}' is now {updates['status'].replace('_', ' ')}.",
            category="project",
            link=f"/portal/projects/{project_id}",
            email_to=existing.get("customer_email"),
            send_email_alert=True,
        )
    if assignment_event:
        entry = assignment_event["entry"]
        target_label = (
            f"{entry['to_manager_name']} ({entry['to_manager_email']})"
            if entry["to_manager_id"]
            else "Unassigned"
        )
        prev_label = (
            f"{entry['from_manager_name'] or entry['from_manager_id']}"
            if entry["from_manager_id"]
            else "Unassigned"
        )
        await write_audit_log(
            db,
            action=str(assignment_event["action"]),
            resource_type="project",
            resource_id=project_id,
            actor_id=actor.id,
            actor_email=actor.email,
            actor_role=actor.role,
            summary=f"Changed project {existing['project_code']} manager from {prev_label} to {target_label}",
            metadata={
                "from_manager_id": entry["from_manager_id"],
                "to_manager_id": entry["to_manager_id"],
                "to_manager_email": entry["to_manager_email"],
            },
            **get_request_meta(request),
        )
    if not assignment_event or len(updates) > 8:
        await write_audit_log(
            db,
            action="project.update",
            resource_type="project",
            resource_id=project_id,
            actor_id=actor.id,
            actor_email=actor.email,
            actor_role=actor.role,
            summary=f"Updated project {existing['project_code']}",
            metadata={k: str(v) for k, v in updates.items() if k not in {"updated_at", "assignment_history"}},
            **get_request_meta(request),
        )
    return serialize_doc(await db.projects.find_one({"_id": oid})) or {}


@router.delete("/projects/{project_id}")
async def delete_project(
    project_id: str,
    request: Request,
    reason: str = Query(default="", max_length=500),
    actor: AuthenticatedUser = Depends(require_permission("projects:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(project_id, "project")
    async def _collect_project_blockers(target_db: Any, proj_doc: dict[str, Any]) -> list[str]:
        paid_amt = float(proj_doc.get("paid_amount") or 0.0)
        p_count = await target_db.payments.count_documents({"project_id": project_id})
        i_count = await target_db.invoices.count_documents({"project_id": project_id})
        m_count = await target_db.milestones.count_documents({"project_id": project_id, "payment_status": "paid"})
        found: list[str] = []
        if paid_amt > 0:
            found.append("recorded payments")
        if p_count > 0:
            found.append(f"{p_count} linked payment(s)")
        if i_count > 0:
            found.append(f"{i_count} linked invoice(s)")
        if m_count > 0:
            found.append(f"{m_count} paid milestone(s)")
        return found

    if supports_transactions(db):
        async def _delete_project_tx(tx: Any) -> tuple[dict[str, Any], str]:
            tx_existing = await tx.projects.find_one({"_id": oid})
            if not tx_existing:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
            if tx_existing.get("is_deleted"):
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Project is already deleted.")
            tx_blockers = await _collect_project_blockers(tx, tx_existing)
            if tx_blockers:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Cannot delete {tx_existing['project_code']} because it has {', '.join(tx_blockers)}. Set status to 'cancelled' or 'on_hold' instead.",
                )
            tx_now = utc_now()
            tx_prev_status = tx_existing.get("status", "planning")
            await tx.projects.update_one(
                {"_id": oid},
                {
                    "$set": {
                        "is_deleted": True,
                        "previous_status": tx_prev_status,
                        "deleted_at": tx_now,
                        "deleted_by": actor.id,
                        "deleted_by_email": actor.email,
                        "delete_reason": reason.strip(),
                        "updated_at": tx_now,
                    }
                },
            )
            return tx_existing, tx_prev_status

        existing, prev_status = await db.run_in_transaction(_delete_project_tx)
    else:
        existing = await db.projects.find_one({"_id": oid})
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
        if existing.get("is_deleted"):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Project is already deleted.")

        blockers = await _collect_project_blockers(db, existing)
        if blockers:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Cannot delete {existing['project_code']} because it has {', '.join(blockers)}. Set status to 'cancelled' or 'on_hold' instead.",
            )

        now = utc_now()
        prev_status = existing.get("status", "planning")
        await db.projects.update_one(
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

        # Post-write re-check with compensating rollback for non-transactional adapters.
        fresh_prj = await db.projects.find_one({"_id": oid}) or existing
        post_blockers = await _collect_project_blockers(db, fresh_prj)
        if post_blockers:
            await db.projects.update_one(
                {"_id": oid},
                {
                    "$set": {
                        "is_deleted": False,
                        "status": prev_status,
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
                detail=f"Deletion aborted for {existing['project_code']} because concurrent activity created {', '.join(post_blockers)}.",
            )

    await write_audit_log(
        db,
        action="project.delete",
        resource_type="project",
        resource_id=project_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Soft-deleted project {existing['project_code']} (was {prev_status})",
        metadata={"previous_status": prev_status, "reason": reason.strip()[:200]},
        **get_request_meta(request),
    )
    return serialize_doc(await db.projects.find_one({"_id": oid})) or {}


@router.post("/projects/{project_id}/restore")
async def restore_project(
    project_id: str,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("projects:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(project_id, "project")
    existing = await db.projects.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
    if not existing.get("is_deleted"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Project is not deleted.")

    restored_status = existing.get("previous_status") or existing.get("status") or "planning"
    now = utc_now()
    await db.projects.update_one(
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
        action="project.restore",
        resource_type="project",
        resource_id=project_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Restored project {existing['project_code']} to '{restored_status}'",
        metadata={"restored_status": restored_status},
        **get_request_meta(request),
    )
    return serialize_doc(await db.projects.find_one({"_id": oid})) or {}


# -------------------- MILESTONES --------------------


@router.post("/projects/{project_id}/milestones", status_code=status.HTTP_201_CREATED)
async def create_milestone(
    project_id: str,
    payload: MilestoneCreateRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("milestones:write")),
) -> dict[str, object]:
    db = get_db()
    project = await db.projects.find_one({"_id": parse_object_id(project_id, "project")})
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
    if project.get("is_deleted"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Restore this project before adding milestones.")
    now = utc_now()
    doc = {
        **payload.model_dump(),
        "project_id": project_id,
        "customer_id": project["customer_id"],
        "payment_status": "unpaid" if payload.amount > 0 else "not_applicable",
        "is_deleted": False,
        "deleted_at": None,
        "deleted_by": None,
        "deleted_by_email": None,
        "delete_reason": "",
        "created_at": now,
        "updated_at": now,
    }
    res = await db.milestones.insert_one(doc)
    doc["_id"] = res.inserted_id
    await recalculate_project_progress(db, project_id)
    await write_audit_log(
        db,
        action="milestone.create",
        resource_type="milestone",
        resource_id=str(res.inserted_id),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Added milestone '{doc['title']}' to {project['project_code']}",
        **get_request_meta(request),
    )
    return serialize_doc(doc) or {}


@router.patch("/milestones/{milestone_id}")
async def update_milestone(
    milestone_id: str,
    payload: MilestoneUpdateRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("milestones:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(milestone_id, "milestone")
    existing = await db.milestones.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Milestone not found.")
    if existing.get("is_deleted"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Restore this deleted milestone before editing it.")
    updates = payload.model_dump(exclude_none=True)
    if "due_date" in payload.model_fields_set and payload.due_date is None:
        updates["due_date"] = None
    if existing.get("payment_status") == "paid" and "amount" in updates and float(updates["amount"]) != float(existing.get("amount", 0)):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Cannot change the amount of a paid milestone.")
    updates["updated_at"] = utc_now()
    await db.milestones.update_one({"_id": oid}, {"$set": updates})
    await recalculate_project_progress(db, existing["project_id"])
    if "status" in updates:
        await create_notification(
            db,
            user_id=existing["customer_id"],
            title=f"Milestone Updated: {existing['title']}",
            message=f"Milestone status is now '{updates['status'].replace('_', ' ')}'.",
            category="project",
            link=f"/portal/projects/{existing['project_id']}",
        )
    await write_audit_log(
        db,
        action="milestone.update",
        resource_type="milestone",
        resource_id=milestone_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Updated milestone '{existing['title']}'",
        **get_request_meta(request),
    )
    return serialize_doc(await db.milestones.find_one({"_id": oid})) or {}


@router.delete("/milestones/{milestone_id}")
async def delete_milestone(
    milestone_id: str,
    request: Request,
    reason: str = Query(default="", max_length=500),
    actor: AuthenticatedUser = Depends(require_permission("milestones:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(milestone_id, "milestone")
    if supports_transactions(db):
        async def _delete_milestone_tx(tx: Any) -> dict[str, Any]:
            tx_existing = await tx.milestones.find_one({"_id": oid})
            if not tx_existing:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Milestone not found.")
            if tx_existing.get("is_deleted"):
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Milestone is already deleted.")
            tx_linked_payments = await tx.payments.count_documents({"milestone_id": milestone_id})
            if tx_existing.get("payment_status") == "paid" or tx_linked_payments > 0:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Cannot delete a paid milestone or a milestone with linked payments.",
                )
            tx_now = utc_now()
            await tx.milestones.update_one(
                {"_id": oid},
                {
                    "$set": {
                        "is_deleted": True,
                        "deleted_at": tx_now,
                        "deleted_by": actor.id,
                        "deleted_by_email": actor.email,
                        "delete_reason": reason.strip(),
                        "updated_at": tx_now,
                    }
                },
            )
            return tx_existing

        existing = await db.run_in_transaction(_delete_milestone_tx)
    else:
        existing = await db.milestones.find_one({"_id": oid})
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Milestone not found.")
        if existing.get("is_deleted"):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Milestone is already deleted.")
        linked_payments = await db.payments.count_documents({"milestone_id": milestone_id})
        if existing.get("payment_status") == "paid" or linked_payments > 0:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cannot delete a paid milestone or a milestone with linked payments.",
            )
        now = utc_now()
        await db.milestones.update_one(
            {"_id": oid},
            {
                "$set": {
                    "is_deleted": True,
                    "deleted_at": now,
                    "deleted_by": actor.id,
                    "deleted_by_email": actor.email,
                    "delete_reason": reason.strip(),
                    "updated_at": now,
                }
            },
        )

        # Post-write re-check with compensating rollback for non-transactional adapters.
        fresh_ms = await db.milestones.find_one({"_id": oid}) or existing
        post_linked_payments = await db.payments.count_documents({"milestone_id": milestone_id})
        if fresh_ms.get("payment_status") == "paid" or post_linked_payments > 0:
            await db.milestones.update_one(
                {"_id": oid},
                {
                    "$set": {
                        "is_deleted": False,
                        "deleted_at": None,
                        "deleted_by": None,
                        "deleted_by_email": None,
                        "delete_reason": "",
                        "updated_at": utc_now(),
                    }
                },
            )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Deletion aborted because this milestone was concurrently paid or linked to a payment.",
            )

    await recalculate_project_progress(db, existing["project_id"])
    await write_audit_log(
        db,
        action="milestone.delete",
        resource_type="milestone",
        resource_id=milestone_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Soft-deleted milestone '{existing['title']}'",
        metadata={"project_id": existing.get("project_id"), "reason": reason.strip()[:200]},
        **get_request_meta(request),
    )
    return serialize_doc(await db.milestones.find_one({"_id": oid})) or {}


@router.post("/milestones/{milestone_id}/restore")
async def restore_milestone(
    milestone_id: str,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("milestones:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(milestone_id, "milestone")
    existing = await db.milestones.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Milestone not found.")
    if not existing.get("is_deleted"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Milestone is not deleted.")
    now = utc_now()
    await db.milestones.update_one(
        {"_id": oid},
        {
            "$set": {
                "is_deleted": False,
                "deleted_at": None,
                "deleted_by": None,
                "deleted_by_email": None,
                "delete_reason": "",
                "updated_at": now,
            }
        },
    )
    await recalculate_project_progress(db, existing["project_id"])
    await write_audit_log(
        db,
        action="milestone.restore",
        resource_type="milestone",
        resource_id=milestone_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Restored milestone '{existing['title']}'",
        metadata={"project_id": existing.get("project_id")},
        **get_request_meta(request),
    )
    return serialize_doc(await db.milestones.find_one({"_id": oid})) or {}


# -------------------- TASKS --------------------


@router.get("/tasks")
async def list_all_tasks(
    project_id: str = Query(default=""),
    status_filter: str = Query(default="", alias="status"),
    assignee_id: str = Query(default=""),
    q: str = Query(default=""),
    include_deleted: bool = Query(default=False),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    is_staff_reader = user.is_staff and user.has_permission("projects:read")
    query: dict[str, object] = {}
    if not is_staff_reader:
        query["customer_id"] = user.id
        query["visible_to_customer"] = True
        query["is_deleted"] = {"$ne": True}
    elif not include_deleted:
        query["is_deleted"] = {"$ne": True}
    if project_id:
        query["project_id"] = project_id
    if status_filter:
        query["status"] = status_filter
    if assignee_id:
        query["assignee_id"] = assignee_id
    if q:
        rx = safe_regex(q)
        query["$or"] = [{"title": rx}, {"project_code": rx}, {"assignee_name": rx}]
    docs = await db.tasks.find(query).sort("created_at", -1).to_list(length=300)
    return {"items": serialize_list(docs)}


@router.post("/projects/{project_id}/tasks", status_code=status.HTTP_201_CREATED)
async def create_task(
    project_id: str,
    payload: TaskCreateRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("tasks:write")),
) -> dict[str, object]:
    db = get_db()
    project = await db.projects.find_one({"_id": parse_object_id(project_id, "project")})
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
    if project.get("is_deleted"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Restore this project before adding tasks.")
    assignee_name = ""
    if payload.assignee_id:
        assignee = await db.users.find_one({"_id": parse_object_id(payload.assignee_id, "assignee")})
        if assignee:
            assignee_name = assignee.get("full_name", "")
            await create_notification(
                db,
                user_id=str(assignee["_id"]),
                title=f"New Task Assigned: {payload.title}",
                message=f"You were assigned a task on project {project['project_code']}.",
                category="task",
                link="/admin/tasks",
            )
    now = utc_now()
    doc = {
        **payload.model_dump(),
        "project_id": project_id,
        "project_code": project.get("project_code", ""),
        "customer_id": project["customer_id"],
        "assignee_name": assignee_name,
        "is_deleted": False,
        "deleted_at": None,
        "deleted_by": None,
        "deleted_by_email": None,
        "delete_reason": "",
        "created_at": now,
        "updated_at": now,
    }
    res = await db.tasks.insert_one(doc)
    doc["_id"] = res.inserted_id
    await recalculate_project_progress(db, project_id)
    await write_audit_log(
        db,
        action="task.create",
        resource_type="task",
        resource_id=str(res.inserted_id),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Created task '{doc['title']}' in {project['project_code']}",
        **get_request_meta(request),
    )
    return serialize_doc(doc) or {}


@router.patch("/tasks/{task_id}")
async def update_task(
    task_id: str,
    payload: TaskUpdateRequest,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("tasks:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(task_id, "task")
    existing = await db.tasks.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    if existing.get("is_deleted"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Restore this deleted task before editing it.")
    updates = payload.model_dump(exclude_none=True)
    if "due_date" in payload.model_fields_set and payload.due_date is None:
        updates["due_date"] = None
    if "assignee_id" in updates:
        if updates["assignee_id"]:
            assignee = await db.users.find_one({"_id": parse_object_id(updates["assignee_id"], "assignee")})
            updates["assignee_name"] = assignee.get("full_name", "") if assignee else ""
        else:
            updates["assignee_name"] = ""
    updates["updated_at"] = utc_now()
    await db.tasks.update_one({"_id": oid}, {"$set": updates})
    await recalculate_project_progress(db, existing["project_id"])
    await write_audit_log(
        db,
        action="task.update",
        resource_type="task",
        resource_id=task_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Updated task '{existing['title']}'",
        **get_request_meta(request),
    )
    return serialize_doc(await db.tasks.find_one({"_id": oid})) or {}


@router.delete("/tasks/{task_id}")
async def delete_task(
    task_id: str,
    request: Request,
    reason: str = Query(default="", max_length=500),
    actor: AuthenticatedUser = Depends(require_permission("tasks:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(task_id, "task")
    existing = await db.tasks.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    if existing.get("is_deleted"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Task is already deleted.")
    now = utc_now()
    await db.tasks.update_one(
        {"_id": oid},
        {
            "$set": {
                "is_deleted": True,
                "deleted_at": now,
                "deleted_by": actor.id,
                "deleted_by_email": actor.email,
                "delete_reason": reason.strip(),
                "updated_at": now,
            }
        },
    )
    await recalculate_project_progress(db, existing["project_id"])
    await write_audit_log(
        db,
        action="task.delete",
        resource_type="task",
        resource_id=task_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Soft-deleted task '{existing['title']}'",
        metadata={"project_id": existing.get("project_id"), "reason": reason.strip()[:200]},
        **get_request_meta(request),
    )
    return serialize_doc(await db.tasks.find_one({"_id": oid})) or {}


@router.post("/tasks/{task_id}/restore")
async def restore_task(
    task_id: str,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("tasks:write")),
) -> dict[str, object]:
    db = get_db()
    oid = parse_object_id(task_id, "task")
    existing = await db.tasks.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    if not existing.get("is_deleted"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Task is not deleted.")
    now = utc_now()
    await db.tasks.update_one(
        {"_id": oid},
        {
            "$set": {
                "is_deleted": False,
                "deleted_at": None,
                "deleted_by": None,
                "deleted_by_email": None,
                "delete_reason": "",
                "updated_at": now,
            }
        },
    )
    await recalculate_project_progress(db, existing["project_id"])
    await write_audit_log(
        db,
        action="task.restore",
        resource_type="task",
        resource_id=task_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Restored task '{existing['title']}'",
        metadata={"project_id": existing.get("project_id")},
        **get_request_meta(request),
    )
    return serialize_doc(await db.tasks.find_one({"_id": oid})) or {}
