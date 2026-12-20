from __future__ import annotations

import hashlib
import io
import os
import re
import uuid
from pathlib import Path
from typing import Literal

from fastapi import HTTPException, UploadFile, status
from PIL import Image

from app.core.config import get_settings

ALLOWED_PRIVATE_EXTENSIONS = {
    ".pdf",
    ".doc",
    ".docx",
    ".xls",
    ".xlsx",
    ".csv",
    ".txt",
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
    ".zip",
}

ALLOWED_IMAGE_EXTENSIONS = {
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
}

MIME_BY_EXT = {
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".csv": "text/csv",
    ".txt": "text/plain",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".zip": "application/zip",
}


def sanitize_filename(filename: str) -> str:
    base = os.path.basename(filename or "file").strip()
    cleaned = re.sub(r"[^A-Za-z0-9._-]", "_", base)
    return cleaned[:120] or "file"


def _validate_extension_and_content(
    data: bytes,
    original_name: str,
    visibility: Literal["private", "public"],
) -> tuple[str, str]:
    ext = Path(original_name).suffix.lower()
    allowed = ALLOWED_IMAGE_EXTENSIONS if visibility == "public" else ALLOWED_PRIVATE_EXTENSIONS
    if ext not in allowed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File type '{ext or 'unknown'}' is not allowed. Allowed: {', '.join(sorted(allowed))}.",
        )

    # Verify magic headers for critical types
    if ext == ".pdf" and not data.startswith(b"%PDF"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file does not appear to be a valid PDF.",
        )

    if ext in ALLOWED_IMAGE_EXTENSIONS:
        try:
            with Image.open(io.BytesIO(data)) as img:
                img.verify()
        except Exception:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Uploaded file is not a valid image.",
            )

    if ext == ".zip" and not (data.startswith(b"PK\x03\x04") or data.startswith(b"PK\x05\x06")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is not a valid ZIP archive.",
        )

    return ext, MIME_BY_EXT.get(ext, "application/octet-stream")


async def save_upload(
    file: UploadFile,
    *,
    visibility: Literal["private", "public"] = "private",
) -> dict[str, object]:
    settings = get_settings()
    data = await file.read(settings.max_upload_bytes + 1)
    if len(data) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is empty.",
        )
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds the maximum allowed size of {settings.max_upload_size_mb} MB.",
        )

    safe_name = sanitize_filename(file.filename or "upload.bin")
    ext, content_type = _validate_extension_and_content(data, safe_name, visibility)

    storage_name = f"{uuid.uuid4().hex}{ext}"
    root = Path(settings.public_upload_dir if visibility == "public" else settings.private_upload_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)
    target = (root / storage_name).resolve()
    if root not in target.parents:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid storage path.")

    target.write_bytes(data)
    checksum = hashlib.sha256(data).hexdigest()

    return {
        "original_name": safe_name,
        "storage_name": storage_name,
        "content_type": content_type,
        "size_bytes": len(data),
        "checksum_sha256": checksum,
        "visibility": visibility,
    }


def resolve_stored_path(storage_name: str, visibility: Literal["private", "public"]) -> Path:
    settings = get_settings()
    if "/" in storage_name or "\\" in storage_name or ".." in storage_name:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid file identifier.")
    root = Path(settings.public_upload_dir if visibility == "public" else settings.private_upload_dir).resolve()
    target = (root / storage_name).resolve()
    if root not in target.parents or not target.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stored file not found.")
    return target


def delete_stored_file(storage_name: str, visibility: Literal["private", "public"]) -> None:
    settings = get_settings()
    if not storage_name or "/" in storage_name or "\\" in storage_name or ".." in storage_name:
        return
    root = Path(settings.public_upload_dir if visibility == "public" else settings.private_upload_dir).resolve()
    target = (root / storage_name).resolve()
    if root in target.parents and target.exists():
        try:
            target.unlink()
        except OSError:
            pass
