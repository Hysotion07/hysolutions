from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import FileResponse

from app.core.deps import (
    AuthenticatedUser,
    assert_customer_access_or_perm,
    get_current_user,
    get_request_meta,
    require_any_permission,
)
from app.core.security import utc_now
from app.db.mongo import get_db
from app.db.utils import parse_object_id, serialize_doc, serialize_list
from app.services.audit import write_audit_log
from app.services.storage import delete_stored_file, resolve_stored_path, save_upload

router = APIRouter(prefix="/api/v1", tags=["Documents & Files"])


async def _load_parent_project_for_doc(db, project_id: str | None) -> dict | None:
    if not project_id:
        return None
    try:
        return await db.projects.find_one({"_id": parse_object_id(project_id, "project")})
    except HTTPException:
        return None


@router.get("/documents")
async def list_documents(
    project_id: str = Query(default=""),
    category: str = Query(default=""),
    customer_id: str = Query(default=""),
    q: str = Query(default=""),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    is_staff_reader = user.is_staff and user.has_permission("documents:read")
    query: dict[str, object] = {}
    if not is_staff_reader:
        query["customer_id"] = user.id
        query["visibility"] = "private"
    elif customer_id.strip():
        query["customer_id"] = customer_id.strip()
    if project_id:
        query["project_id"] = project_id
    if category:
        query["category"] = category
    docs = await db.documents.find(query).sort("created_at", -1).to_list(length=200)
    if not is_staff_reader and docs:
        deleted_projects = await db.projects.find(
            {"customer_id": user.id, "is_deleted": True},
            {"_id": 1},
        ).to_list(length=500)
        deleted_project_ids = {str(p["_id"]) for p in deleted_projects}
        if deleted_project_ids:
            docs = [d for d in docs if not d.get("project_id") or str(d.get("project_id")) not in deleted_project_ids]
    needle = q.strip().lower()
    if needle:
        docs = [
            d for d in docs
            if needle in str(d.get("title", "")).lower()
            or needle in str(d.get("original_name", "")).lower()
            or needle in str(d.get("category", "")).lower()
        ]
    return {"items": serialize_list(docs)}


@router.post("/documents/upload", status_code=status.HTTP_201_CREATED)
async def upload_private_document(
    request: Request,
    file: UploadFile = File(...),
    title: str = Form(default=""),
    category: str = Form(default="project_file"),
    project_id: str = Form(default=""),
    customer_id: str = Form(default=""),
    invoice_id: str = Form(default=""),
    user: AuthenticatedUser = Depends(get_current_user),
) -> dict[str, object]:
    db = get_db()
    resolved_customer_id = user.id
    resolved_project_id = project_id.strip() or None

    if user.is_staff and user.has_permission("documents:write"):
        if customer_id.strip():
            resolved_customer_id = customer_id.strip()
    elif customer_id.strip() and customer_id.strip() != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot upload documents for another customer.")

    if resolved_project_id:
        project = await db.projects.find_one({"_id": parse_object_id(resolved_project_id, "project")})
        if not project:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
        assert_customer_access_or_perm(user, project.get("customer_id"), "documents:write")
        if project.get("is_deleted"):
            if user.is_staff and user.has_permission("documents:write"):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Restore this deleted project before uploading documents.",
                )
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
        resolved_customer_id = project["customer_id"]

    saved = await save_upload(file, visibility="private")
    now = utc_now()
    doc = {
        "title": title.strip() or str(saved["original_name"]),
        "original_name": saved["original_name"],
        "storage_name": saved["storage_name"],
        "content_type": saved["content_type"],
        "size_bytes": saved["size_bytes"],
        "checksum_sha256": saved["checksum_sha256"],
        "visibility": "private",
        "category": category.strip() or "project_file",
        "customer_id": resolved_customer_id,
        "project_id": resolved_project_id,
        "invoice_id": invoice_id.strip() or None,
        "uploaded_by": user.id,
        "uploaded_by_name": user.full_name,
        "created_at": now,
    }
    res = await db.documents.insert_one(doc)
    doc["_id"] = res.inserted_id
    await write_audit_log(
        db,
        action="document.upload",
        resource_type="document",
        resource_id=str(res.inserted_id),
        actor_id=user.id,
        actor_email=user.email,
        actor_role=user.role,
        summary=f"Uploaded document '{doc['title']}'",
        metadata={"size_bytes": doc["size_bytes"], "category": doc["category"]},
        **get_request_meta(request),
    )
    out = serialize_doc(doc) or {}
    out.pop("storage_name", None)
    return out


@router.get("/documents/{doc_id}/download")
async def download_document(
    doc_id: str,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
) -> FileResponse:
    db = get_db()
    doc = await db.documents.find_one({"_id": parse_object_id(doc_id, "document")})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    assert_customer_access_or_perm(user, doc.get("customer_id"), "documents:read")
    is_staff_reader = user.is_staff and user.has_permission("documents:read")
    if not is_staff_reader and doc.get("project_id"):
        parent_project = await _load_parent_project_for_doc(db, str(doc["project_id"]))
        if not parent_project or parent_project.get("is_deleted"):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    path = resolve_stored_path(str(doc["storage_name"]), doc.get("visibility", "private"))
    await write_audit_log(
        db,
        action="document.download",
        resource_type="document",
        resource_id=doc_id,
        actor_id=user.id,
        actor_email=user.email,
        actor_role=user.role,
        summary=f"Downloaded document '{doc.get('original_name')}'",
        **get_request_meta(request),
    )
    return FileResponse(
        path=str(path),
        media_type=doc.get("content_type", "application/octet-stream"),
        filename=doc.get("original_name", "document"),
    )


@router.delete("/documents/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_document(
    doc_id: str,
    request: Request,
    user: AuthenticatedUser = Depends(get_current_user),
) -> None:
    db = get_db()
    oid = parse_object_id(doc_id, "document")
    doc = await db.documents.find_one({"_id": oid})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    is_staff_writer = user.is_staff and user.has_permission("documents:write")
    is_owner_uploader = doc.get("customer_id") == user.id and doc.get("uploaded_by") == user.id
    if not (is_staff_writer or is_owner_uploader):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You cannot delete this document.")
    if not is_staff_writer and doc.get("project_id"):
        parent_project = await _load_parent_project_for_doc(db, str(doc["project_id"]))
        if not parent_project or parent_project.get("is_deleted"):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    delete_stored_file(str(doc["storage_name"]), doc.get("visibility", "private"))
    await db.documents.delete_one({"_id": oid})
    await write_audit_log(
        db,
        action="document.delete",
        resource_type="document",
        resource_id=doc_id,
        actor_id=user.id,
        actor_email=user.email,
        actor_role=user.role,
        summary=f"Deleted document '{doc.get('title')}'",
        **get_request_meta(request),
    )


# -------------------- PUBLIC MEDIA (Portfolio/Blog/Service Images) --------------------


@router.post("/media/upload", status_code=status.HTTP_201_CREATED)
async def upload_public_image(
    request: Request,
    file: UploadFile = File(...),
    alt_text: str = Form(default=""),
    actor: AuthenticatedUser = Depends(
        require_any_permission("portfolio:write", "blogs:write", "services:write", "content:write")
    ),
) -> dict[str, object]:
    db = get_db()
    saved = await save_upload(file, visibility="public")
    now = utc_now()
    doc = {
        "title": alt_text.strip() or str(saved["original_name"]),
        "original_name": saved["original_name"],
        "storage_name": saved["storage_name"],
        "content_type": saved["content_type"],
        "size_bytes": saved["size_bytes"],
        "checksum_sha256": saved["checksum_sha256"],
        "visibility": "public",
        "category": "media",
        "customer_id": None,
        "uploaded_by": actor.id,
        "uploaded_by_name": actor.full_name,
        "created_at": now,
    }
    res = await db.documents.insert_one(doc)
    media_url = f"/api/v1/media/{res.inserted_id}"
    await write_audit_log(
        db,
        action="media.upload",
        resource_type="media",
        resource_id=str(res.inserted_id),
        actor_id=actor.id,
        actor_email=actor.email,
        actor_role=actor.role,
        summary=f"Uploaded public image '{saved['original_name']}'",
        **get_request_meta(request),
    )
    return {
        "id": str(res.inserted_id),
        "url": media_url,
        "original_name": saved["original_name"],
        "content_type": saved["content_type"],
        "size_bytes": saved["size_bytes"],
    }


@router.get("/media/{media_id}")
async def serve_public_media(media_id: str) -> FileResponse:
    db = get_db()
    doc = await db.documents.find_one({"_id": parse_object_id(media_id, "media"), "visibility": "public"})
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media asset not found.")
    path = resolve_stored_path(str(doc["storage_name"]), "public")
    return FileResponse(
        path=str(path),
        media_type=doc.get("content_type", "image/webp"),
        headers={"Cache-Control": "public, max-age=86400"},
    )
