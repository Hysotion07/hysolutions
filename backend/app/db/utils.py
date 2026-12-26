from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

from bson import ObjectId
from fastapi import HTTPException, status
from pymongo import ReturnDocument


SENSITIVE_FIELDS = {"password_hash", "token_hash", "reset_token_hash"}


def parse_object_id(raw_id: str, field_name: str = "id") -> Any:
    from app.core.config import get_settings

    cleaned = (raw_id or "").strip()
    if get_settings().database_backend == "firestore":
        if not cleaned or "/" in cleaned or "\\" in cleaned or ".." in cleaned or len(cleaned) > 128:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Invalid {field_name}.",
            )
        return cleaned
    try:
        return ObjectId(cleaned)
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Invalid {field_name}.",
        )


def serialize_value(val: Any) -> Any:
    if isinstance(val, ObjectId):
        return str(val)
    if isinstance(val, datetime):
        if val.tzinfo is None:
            val = val.replace(tzinfo=timezone.utc)
        return val.isoformat()
    if isinstance(val, list):
        return [serialize_value(item) for item in val]
    if isinstance(val, dict):
        return {
            k: serialize_value(v)
            for k, v in val.items()
            if k not in SENSITIVE_FIELDS
        }
    return val


def serialize_doc(doc: dict[str, Any] | None) -> dict[str, Any] | None:
    if doc is None:
        return None
    result: dict[str, Any] = {}
    for k, v in doc.items():
        if k in SENSITIVE_FIELDS:
            continue
        if k == "_id":
            result["id"] = str(v)
        else:
            result[k] = serialize_value(v)
    return result


def serialize_list(docs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [serialize_doc(doc) for doc in docs if doc is not None]  # type: ignore[misc]


def slugify(text: str) -> str:
    value = text.strip().lower()
    value = re.sub(r"[^a-z0-9\s-]", "", value)
    value = re.sub(r"[\s_-]+", "-", value).strip("-")
    return value or "item"


def safe_regex(query: str) -> dict[str, str]:
    """Build a safe case-insensitive Mongo regex escaping user input to prevent ReDoS/injection."""
    return {"$regex": re.escape(query.strip()), "$options": "i"}


async def next_sequence(db: Any, prefix: str) -> str:
    year = datetime.now(timezone.utc).year
    key = f"{prefix.upper()}-{year}"
    counter = await db.counters.find_one_and_update(
        {"_id": key},
        {"$inc": {"seq": 1}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    seq = int(counter["seq"])
    return f"{key}-{seq:04d}"


def supports_transactions(db: Any) -> bool:
    """Return True only when the database class explicitly defines run_in_transaction (avoids Motor __getattr__ proxies)."""
    return callable(getattr(type(db), "run_in_transaction", None))


def build_pagination_meta(total: int, page: int, page_size: int) -> dict[str, int]:
    total_pages = max(1, (total + page_size - 1) // page_size) if total > 0 else 1
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
    }
