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


@router.get("/projects")
async def list_projects(
    status_filter: str = Query(default="", alias="status"),
    q: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    query: dict[str, object] = {}
    if not (user.is_staff and user.has_permission("projects:read")):
        query["customer_id"] = user.id
    if status_filter:
        query["status"] = status_filter
    if q:
        rx = safe_regex(q)
        query["$or"] = [{"project_code": rx}, {"title": rx}, {"customer_name": rx}]

    total = await db.projects.count_documents(query)
    docs = await db.projects.find(query).sort("created_at", -1).skip((page - 1) * page_size).limit(page_size).to_list(length=page_size)
    return {"items": serialize_list(docs), "meta": build_pagination_meta(total, page, page_size)}


@router.get("/projects/{project_id}")
async def get_project_detail(
    project_id: str,
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    doc = await db.projects.find_one({"_id": parse_object_id(project_id, "project")})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
    assert_customer_access_or_perm(user, doc.get("customer_id"), "projects:read")

    milestones = await db.milestones.find({"project_id": project_id}).sort("order", 1).to_list(length=100)
    task_query: dict[str, object] = {"project_id": project_id}
    if not (user.is_staff and user.has_permission("projects:read")):
        task_query["visible_to_customer"] = True
    tasks = await db.tasks.find(task_query).sort("created_at", -1).to_list(length=200)
    documents = await db.documents.find({"project_id": project_id}).sort("created_at", -1).to_list(length=100)
    payments = await db.payments.find({"project_id": project_id}).sort("created_at", -1).to_list(length=100)
    invoices = await db.invoices.find({"project_id": project_id}).sort("created_at", -1).to_list(length=100)

    out = serialize_doc(doc) or {}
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
    now = utc_now()
    project_code = await next_sequence(db, "PRJ")
    doc = {
        **payload.model_dump(),
        "project_code": project_code,
        "customer_id": str(customer["_id"]),
        "customer_name": customer.get("full_name", ""),
        "customer_email": customer.get("email", ""),
        "progress_percent": 0,
        "paid_amount": 0.0,
        "created_at": now,
        "updated_at": now,
    }
    res = await db.projects.insert_one(doc)
    doc["_id"] = res.inserted_id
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
    updates = payload.model_dump(exclude_none=True)
    updates["updated_at"] = utc_now()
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
    await write_audit_log(
        db,
        action="project.update",
        resource_type="project",
        resource_id=project_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Updated project {existing['project_code']}",
        metadata={k: str(v) for k, v in updates.items() if k != "updated_at"},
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
    now = utc_now()
    doc = {
        **payload.model_dump(),
        "project_id": project_id,
        "customer_id": project["customer_id"],
        "payment_status": "unpaid" if payload.amount > 0 else "not_applicable",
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
    updates = payload.model_dump(exclude_none=True)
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


@router.delete("/milestones/{milestone_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_milestone(
    milestone_id: str,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("milestones:write")),
) -> None:
    db = get_db()
    oid = parse_object_id(milestone_id, "milestone")
    existing = await db.milestones.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Milestone not found.")
    await db.milestones.delete_one({"_id": oid})
    await recalculate_project_progress(db, existing["project_id"])
    await write_audit_log(
        db,
        action="milestone.delete",
        resource_type="milestone",
        resource_id=milestone_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Deleted milestone '{existing['title']}'",
        **get_request_meta(request),
    )


# -------------------- TASKS --------------------


@router.get("/tasks")
async def list_all_tasks(
    project_id: str = Query(default=""),
    status_filter: str = Query(default="", alias="status"),
    assignee_id: str = Query(default=""),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    query: dict[str, object] = {}
    if user.is_staff and user.has_permission("projects:read"):
        pass
    else:
        query["customer_id"] = user.id
        query["visible_to_customer"] = True
    if project_id:
        query["project_id"] = project_id
    if status_filter:
        query["status"] = status_filter
    if assignee_id:
        query["assignee_id"] = assignee_id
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
    updates = payload.model_dump(exclude_none=True)
    if "assignee_id" in updates and updates["assignee_id"]:
        assignee = await db.users.find_one({"_id": parse_object_id(updates["assignee_id"], "assignee")})
        updates["assignee_name"] = assignee.get("full_name", "") if assignee else ""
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


@router.delete("/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_task(
    task_id: str,
    request: Request,
    actor: AuthenticatedUser = Depends(require_permission("tasks:write")),
) -> None:
    db = get_db()
    oid = parse_object_id(task_id, "task")
    existing = await db.tasks.find_one({"_id": oid})
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    await db.tasks.delete_one({"_id": oid})
    await recalculate_project_progress(db, existing["project_id"])
    await write_audit_log(
        db,
        action="task.delete",
        resource_type="task",
        resource_id=task_id,
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Deleted task '{existing['title']}'",
        **get_request_meta(request),
    )
