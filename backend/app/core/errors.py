from __future__ import annotations

import logging
from typing import Any

import httpx
from fastapi import FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pymongo.errors import ConnectionFailure, ServerSelectionTimeoutError

logger = logging.getLogger("hy_solution")


def api_error_response(
    status_code: int,
    message: str,
    code: str = "ERROR",
    details: Any = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    payload: dict[str, Any] = {
        "error": {
            "code": code,
            "message": message,
        }
    }
    if details is not None:
        payload["error"]["details"] = details
    return JSONResponse(status_code=status_code, content=payload, headers=headers)


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(HTTPException)
    async def http_exception_handler(_: Request, exc: HTTPException) -> JSONResponse:
        code_map = {
            400: "BAD_REQUEST",
            401: "UNAUTHORIZED",
            403: "FORBIDDEN",
            404: "NOT_FOUND",
            409: "CONFLICT",
            413: "PAYLOAD_TOO_LARGE",
            422: "VALIDATION_ERROR",
            429: "RATE_LIMITED",
            502: "UPSTREAM_ERROR",
            503: "SERVICE_UNAVAILABLE",
        }
        detail = exc.detail
        message = detail if isinstance(detail, str) else "Request failed"
        details = None if isinstance(detail, str) else detail
        return api_error_response(
            status_code=exc.status_code,
            message=message,
            code=code_map.get(exc.status_code, "HTTP_ERROR"),
            details=details,
            headers=dict(exc.headers) if exc.headers else None,
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(_: Request, exc: RequestValidationError) -> JSONResponse:
        sanitized = []
        for err in exc.errors():
            sanitized.append(
                {
                    "loc": [str(part) for part in err.get("loc", ())],
                    "msg": err.get("msg", "Invalid value"),
                    "type": err.get("type", "validation_error"),
                }
            )
        return api_error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            message="Validation failed. Please check the submitted fields.",
            code="VALIDATION_ERROR",
            details=sanitized,
        )

    @app.exception_handler(httpx.TransportError)
    async def upstream_transport_handler(_: Request, exc: Exception) -> JSONResponse:
        logger.warning("Upstream network error: %s: %s", type(exc).__name__, exc)
        return api_error_response(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            message="Temporary network issue connecting to Cloud Firestore. Please try again in a moment.",
            code="DATABASE_NETWORK_ERROR",
        )

    @app.exception_handler(ServerSelectionTimeoutError)
    @app.exception_handler(ConnectionFailure)
    async def database_unavailable_handler(_: Request, exc: Exception) -> JSONResponse:
        logger.warning("Database connection error: %s", exc)
        return api_error_response(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            message="Database is unreachable. Start MongoDB locally or set a valid MONGODB_URI in backend/.env and restart the backend.",
            code="DATABASE_UNAVAILABLE",
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error on %s %s: %s", request.method, request.url.path, exc)
        return api_error_response(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            message="An unexpected internal server error occurred.",
            code="INTERNAL_SERVER_ERROR",
        )
