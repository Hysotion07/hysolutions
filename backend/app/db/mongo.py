from __future__ import annotations

import json
import logging
import os
from pathlib import Path
from typing import Any

from motor.motor_asyncio import AsyncIOMotorClient

from app.core.config import BASE_DIR, get_settings
from app.db.firestore_adapter import FirestoreAuthClient, FirestoreDatabase

logger = logging.getLogger("hy_solution.db")


class DatabaseManager:
    client: Any = None
    db: Any = None
    backend: str = "firestore"


db_manager = DatabaseManager()


def _resolve_firebase_credentials() -> tuple[str | None, dict[str, Any] | None, str]:
    settings = get_settings()
    project_id = settings.firebase_project_id

    if settings.firebase_credentials_json:
        info = json.loads(settings.firebase_credentials_json)
        project_id = str(info.get("project_id") or project_id)
        return None, info, project_id

    cred_path = settings.firebase_credentials_path or os.environ.get("GOOGLE_APPLICATION_CREDENTIALS", "")
    if cred_path:
        p = Path(cred_path)
        if not p.is_absolute():
            p = (BASE_DIR / p).resolve()
        if p.exists():
            info = json.loads(p.read_text(encoding="utf-8"))
            project_id = str(info.get("project_id") or project_id)
            return str(p), None, project_id
        raise RuntimeError(f"Firebase credentials file not found: {p}")

    raise RuntimeError(
        "Firebase credentials missing. Set FIREBASE_CREDENTIALS_PATH or FIREBASE_CREDENTIALS_JSON in backend/.env."
    )


async def connect_to_mongo() -> None:
    """Initialize configured database backend (Cloud Firestore REST or MongoDB Motor)."""
    settings = get_settings()
    db_manager.backend = settings.database_backend

    if settings.database_backend == "firestore":
        cred_file, cred_info, project_id = _resolve_firebase_credentials()
        logger.info("Connecting to Cloud Firestore project '%s' database '%s'...", project_id, settings.firebase_database_id)
        client = FirestoreAuthClient(
            project_id=project_id,
            database_id=settings.firebase_database_id,
            credentials_file=cred_file,
            credentials_info=cred_info,
        )
        db_manager.client = client
        db_manager.db = FirestoreDatabase(client)
        return

    logger.info("Connecting to MongoDB database '%s'...", settings.mongodb_db_name)
    client_mongo: AsyncIOMotorClient = AsyncIOMotorClient(
        settings.mongodb_uri,
        serverSelectionTimeoutMS=5000,
        uuidRepresentation="standard",
    )
    db_manager.client = client_mongo
    db_manager.db = client_mongo[settings.mongodb_db_name]


async def close_mongo_connection() -> None:
    if db_manager.client is not None:
        if db_manager.backend == "firestore":
            await db_manager.client.close()
        else:
            db_manager.client.close()
        db_manager.client = None
        db_manager.db = None
        logger.info("Database connection closed.")


def set_database_override(db: Any) -> None:
    db_manager.db = db


def get_db() -> Any:
    if db_manager.db is None:
        raise RuntimeError("Database connection has not been initialized.")
    return db_manager.db


async def ping_database() -> bool:
    if db_manager.db is None:
        return False
    try:
        await db_manager.db.command("ping")
        return True
    except Exception as exc:
        logger.warning("Database ping failed (%s): %s", db_manager.backend, exc)
        return False
