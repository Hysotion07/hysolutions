from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from mongomock_motor import AsyncMongoMockClient

os.environ["APP_ENV"] = "test"
os.environ["DATABASE_BACKEND"] = "mongodb"
os.environ["JWT_SECRET_KEY"] = "test-super-secret-jwt-key-minimum-32-chars-ok"
os.environ["CASHFREE_ENV"] = "sandbox"
os.environ["CASHFREE_APP_ID"] = "cf_test_app_id"
os.environ["CASHFREE_SECRET_KEY"] = "cf_test_secret_key_for_hmac_signing"
os.environ["EMAIL_PROVIDER"] = "console"

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import get_settings
from app.core.rate_limit import rate_limiter
from app.db.bootstrap import bootstrap_system_defaults
from app.db.indexes import ensure_indexes
from app.db.mongo import set_database_override
from app.main import create_app
from app.routers.catalog import invalidate_public_site_bundle_cache


@pytest_asyncio.fixture
async def test_ctx(tmp_path):
    # Reset cached settings for clean isolated upload dirs per test run
    os.environ["PRIVATE_UPLOAD_DIR"] = str(tmp_path / "private_uploads")
    os.environ["PUBLIC_UPLOAD_DIR"] = str(tmp_path / "public_uploads")
    get_settings.cache_clear()
    rate_limiter.reset()
    invalidate_public_site_bundle_cache()

    mock_client = AsyncMongoMockClient()
    mock_db = mock_client["hy_solution_test"]
    set_database_override(mock_db)
    await ensure_indexes(mock_db)
    await bootstrap_system_defaults(mock_db)

    app = create_app()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client, mock_db

    mock_client.close()
    invalidate_public_site_bundle_cache()
    get_settings.cache_clear()
