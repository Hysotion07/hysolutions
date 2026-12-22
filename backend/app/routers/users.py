from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from app.core.deps import AuthenticatedUser, get_request_meta, require_permission
from app.core.permissions import ALL_PERMISSIONS, PERMISSION_KEYS
from app.core.security import hash_password, utc_now
from app.db.mongo import get_db
from app.db.utils import build_pagination_meta, parse_object_id, safe_regex, serialize_doc, serialize_list, slugify
from app.schemas.common import AdminUserCreateRequest, AdminUserUpdateRequest, RoleUpsertRequest
from app.services.audit import write_audit_log
from app.services.email_automation import cancel_pending_followups

router = APIRouter(prefix="/api/v1", tags=["Users & RBAC"])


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
