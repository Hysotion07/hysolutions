from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

from app.core.config import get_settings
from app.core.errors import register_exception_handlers
from app.db.bootstrap import bootstrap_system_defaults
from app.db.indexes import ensure_indexes
from app.db.mongo import close_mongo_connection, connect_to_mongo, get_db, ping_database
from app.routers import analytics, auth, catalog, documents, enquiries, health, payments, projects, quotations, support, users

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s - %(message)s",
)
logger = logging.getLogger("hy_solution")


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings = get_settings()
    if settings.app_env != "test":
        await connect_to_mongo()
        if await ping_database():
            db = get_db()
            await ensure_indexes(db)
            await bootstrap_system_defaults(db)
            logger.info("MongoDB connected, indexes verified, system defaults bootstrapped.")
        else:
            logger.warning("MongoDB is unreachable at startup. Health check will report 'degraded' until available.")
    yield
    if settings.app_env != "test":
        await close_mongo_connection()


def create_app() -> FastAPI:
    settings = get_settings()
    docs_url = f"{settings.api_prefix}/docs" if settings.enable_api_docs else None
    redoc_url = f"{settings.api_prefix}/redoc" if settings.enable_api_docs else None
    openapi_url = f"{settings.api_prefix}/openapi.json" if settings.enable_api_docs else None

    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description="Shared REST API for HY Solution 2.0 public website, admin dashboard, and customer portal.",
        docs_url=docs_url,
        redoc_url=redoc_url,
        openapi_url=openapi_url,
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Requested-With"],
        expose_headers=["Content-Disposition"],
    )

    @app.middleware("http")
    async def security_headers(request: Request, call_next) -> Response:
        response: Response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        if settings.app_env == "production":
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        return response

    register_exception_handlers(app)

    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(users.router)
    app.include_router(catalog.router)
    app.include_router(enquiries.router)
    app.include_router(quotations.router)
    app.include_router(projects.router)
    app.include_router(documents.router)
    app.include_router(payments.router)
    app.include_router(support.router)
    app.include_router(analytics.router)

    return app


app = create_app()
