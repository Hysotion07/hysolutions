from __future__ import annotations

import logging
from typing import Any

from app.core.security import utc_now

logger = logging.getLogger("hy_solution.audit")


async def write_audit_log(
    db: Any,
    *,
    action: str,
    resource_type: str,
    resource_id: str | None = None,
    actor_id: str | None = None,
    actor_email: str | None = None,
    actor_role: str | None = None,
    summary: str = "",
    metadata: dict[str, Any] | None = None,
    ip_address: str = "",
    user_agent: str = "",
) -> None:
    try:
        doc = {
            "action": action,
            "resource_type": resource_type,
            "resource_id": resource_id,
            "actor_id": actor_id or "system",
            "actor_email": actor_email or "system",
            "actor_role": actor_role or "system",
            "summary": summary,
            "metadata": metadata or {},
            "ip_address": ip_address,
            "user_agent": user_agent[:300],
            "created_at": utc_now(),
        }
        await db.audit_logs.insert_one(doc)
    except Exception as exc:
        logger.warning("Failed to record audit log (%s): %s", action, exc)
