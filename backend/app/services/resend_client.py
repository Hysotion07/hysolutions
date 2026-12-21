from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import logging
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

import httpx

from app.core.config import get_settings

logger = logging.getLogger("hy_solution.resend")

RESEND_API_BASE = "https://api.resend.com"
_TRANSIENT_STATUSES = {429, 500, 502, 503, 504}


@dataclass
class ResendResult:
    ok: bool
    id: str | None = None
    status_code: int = 0
    error: str | None = None
    data: dict[str, Any] | None = None


def verify_resend_webhook_signature(
    *,
    raw_body: bytes,
    headers: dict[str, str],
    secret: str,
    tolerance_seconds: int = 300,
    now_ts: float | None = None,
) -> tuple[bool, str]:
    """
    Verify a Resend/Svix webhook signature using pure-Python HMAC-SHA256.
    Spec: signed content is f"{svix-id}.{svix-timestamp}.{raw_body}" signed with
    base64-decoded secret (after stripping the 'whsec_' prefix).
    """
    if not secret or not secret.strip():
        return False, "Webhook signing secret is not configured."

    norm_headers = {k.lower(): v for k, v in headers.items()}
    svix_id = (norm_headers.get("svix-id") or norm_headers.get("webhook-id") or "").strip()
    svix_ts = (norm_headers.get("svix-timestamp") or norm_headers.get("webhook-timestamp") or "").strip()
    svix_sig = (norm_headers.get("svix-signature") or norm_headers.get("webhook-signature") or "").strip()

    if not svix_id or not svix_ts or not svix_sig:
        return False, "Missing required Svix signature headers."

    try:
        ts_int = int(svix_ts)
    except ValueError:
        return False, "Invalid Svix timestamp header."

    current = time.time() if now_ts is None else now_ts
    if abs(current - ts_int) > max(30, tolerance_seconds):
        return False, "Webhook timestamp outside allowed tolerance window."

    raw_secret = secret.strip()
    if raw_secret.startswith("whsec_"):
        raw_secret = raw_secret[len("whsec_") :]
    try:
        secret_bytes = base64.b64decode(raw_secret)
    except Exception:
        return False, "Invalid webhook signing secret encoding."
    if not secret_bytes:
        return False, "Empty decoded webhook signing secret."

    body_text = raw_body.decode("utf-8", errors="strict")
    signed_content = f"{svix_id}.{svix_ts}.{body_text}".encode("utf-8")
    expected_b64 = base64.b64encode(hmac.new(secret_bytes, signed_content, hashlib.sha256).digest()).decode("ascii")

    # svix-signature can contain multiple space-separated entries like "v1,abc= v1,def="
    for part in svix_sig.split():
        if "," not in part:
            continue
        version, candidate = part.split(",", 1)
        if version == "v1" and hmac.compare_digest(expected_b64, candidate.strip()):
            return True, "ok"

    return False, "Webhook signature verification failed."


class ResendClient:
    """Async REST client for Resend emails, templates, contacts, segments/audiences, and broadcasts."""

    def __init__(self, api_key: str | None = None, *, timeout: float = 15.0) -> None:
        self.api_key = (api_key if api_key is not None else get_settings().resend_api_key).strip()
        self.timeout = timeout

    @property
    def configured(self) -> bool:
        return bool(self.api_key)

    def _headers(self, *, idempotency_key: str | None = None) -> dict[str, str]:
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key[:200]
        return headers

    async def _request(
        self,
        method: str,
        path: str,
        *,
        json_body: dict[str, Any] | None = None,
        idempotency_key: str | None = None,
        max_retries: int = 1,
    ) -> ResendResult:
        if not self.configured:
            return ResendResult(ok=False, status_code=0, error="RESEND_API_KEY is not configured.")

        url = f"{RESEND_API_BASE}{path}"
        headers = self._headers(idempotency_key=idempotency_key)

        for attempt in range(max_retries + 1):
            try:
                async with httpx.AsyncClient(timeout=self.timeout) as client:
                    resp = await client.request(method, url, headers=headers, json=json_body)
                data: dict[str, Any] | None = None
                try:
                    parsed = resp.json()
                    if isinstance(parsed, dict):
                        data = parsed
                except ValueError:
                    data = None

                if resp.status_code < 300:
                    obj_id = str(data["id"]) if data and data.get("id") else None
                    return ResendResult(ok=True, id=obj_id, status_code=resp.status_code, data=data)

                if resp.status_code in _TRANSIENT_STATUSES and attempt < max_retries:
                    retry_after_raw = resp.headers.get("retry-after") or ""
                    try:
                        delay = min(2.0, float(retry_after_raw))
                    except ValueError:
                        delay = 0.4 * (attempt + 1)
                    await asyncio.sleep(delay)
                    continue

                err_msg = ""
                if data and data.get("message"):
                    err_msg = str(data["message"])
                else:
                    err_msg = resp.text[:400]
                return ResendResult(ok=False, status_code=resp.status_code, error=err_msg, data=data)
            except Exception as exc:
                if attempt < max_retries:
                    await asyncio.sleep(0.4 * (attempt + 1))
                    continue
                return ResendResult(ok=False, status_code=0, error=f"{type(exc).__name__}: {exc}")

        return ResendResult(ok=False, status_code=0, error="Unknown Resend request error.")

    async def send_email(
        self,
        *,
        from_address: str,
        to_email: str,
        subject: str,
        html_body: str | None = None,
        text_body: str | None = None,
        template_id: str | None = None,
        template_variables: dict[str, str] | None = None,
        headers: dict[str, str] | None = None,
        reply_to: str | None = None,
        tags: list[dict[str, str]] | None = None,
        idempotency_key: str | None = None,
        max_retries: int = 1,
    ) -> ResendResult:
        payload: dict[str, Any] = {
            "from": from_address,
            "to": [to_email],
            "subject": subject,
        }
        if template_id:
            payload["template"] = {
                "id": template_id,
                "variables": template_variables or {},
            }
        else:
            if html_body is not None:
                payload["html"] = html_body
            if text_body is not None:
                payload["text"] = text_body
        if headers:
            payload["headers"] = headers
        if reply_to:
            payload["reply_to"] = reply_to
        if tags:
            payload["tags"] = tags

        return await self._request(
            "POST",
            "/emails",
            json_body=payload,
            idempotency_key=idempotency_key,
            max_retries=max_retries,
        )

    async def list_templates(self) -> ResendResult:
        return await self._request("GET", "/templates")

    async def list_audiences(self) -> ResendResult:
        # Resend modern API uses /segments; fall back to legacy /audiences if unavailable.
        res = await self._request("GET", "/segments")
        if res.ok:
            return res
        return await self._request("GET", "/audiences")

    async def upsert_contact(
        self,
        *,
        email: str,
        first_name: str = "",
        last_name: str = "",
        unsubscribed: bool = False,
        segment_id: str | None = None,
    ) -> ResendResult:
        payload: dict[str, Any] = {
            "email": email.strip().lower(),
            "first_name": first_name.strip()[:60],
            "last_name": last_name.strip()[:60],
            "unsubscribed": bool(unsubscribed),
        }
        if segment_id:
            payload["segments"] = [{"id": segment_id}]

        res = await self._request("POST", "/contacts", json_body=payload, max_retries=1)
        if not res.ok and res.status_code in {409, 422}:
            # Update existing global contact by email
            encoded = quote(email.strip().lower(), safe="")
            patch_payload = {
                "first_name": first_name.strip()[:60],
                "last_name": last_name.strip()[:60],
                "unsubscribed": bool(unsubscribed),
            }
            res = await self._request("PATCH", f"/contacts/{encoded}", json_body=patch_payload, max_retries=1)
            if res.ok and segment_id:
                await self._request("POST", f"/contacts/{encoded}/segments/{segment_id}", json_body={})
        elif not res.ok and segment_id:
            # Fallback to legacy audience contact endpoint if account requires audience_id
            legacy_payload = {
                "email": email.strip().lower(),
                "first_name": first_name.strip()[:60],
                "last_name": last_name.strip()[:60],
                "unsubscribed": bool(unsubscribed),
            }
            res = await self._request("POST", f"/audiences/{segment_id}/contacts", json_body=legacy_payload, max_retries=1)
        return res

    async def update_contact_unsubscribed(self, *, email: str, unsubscribed: bool) -> ResendResult:
        encoded = quote(email.strip().lower(), safe="")
        res = await self._request(
            "PATCH",
            f"/contacts/{encoded}",
            json_body={"unsubscribed": bool(unsubscribed)},
            max_retries=1,
        )
        return res

    async def create_broadcast(
        self,
        *,
        name: str,
        from_address: str,
        segment_id: str,
        subject: str,
        html_body: str,
        text_body: str = "",
        reply_to: str | None = None,
    ) -> ResendResult:
        payload: dict[str, Any] = {
            "name": name[:120],
            "from": from_address,
            "segment_id": segment_id,
            "subject": subject[:180],
            "html": html_body,
        }
        if text_body:
            payload["text"] = text_body
        if reply_to:
            payload["reply_to"] = reply_to
        res = await self._request("POST", "/broadcasts", json_body=payload, max_retries=1)
        if not res.ok and res.status_code == 422 and "segment_id" in (res.error or "").lower():
            # Legacy field name fallback
            payload.pop("segment_id", None)
            payload["audience_id"] = segment_id
            res = await self._request("POST", "/broadcasts", json_body=payload, max_retries=1)
        return res

    async def send_broadcast(self, broadcast_id: str, *, scheduled_at_iso: str | None = None) -> ResendResult:
        body: dict[str, Any] = {}
        if scheduled_at_iso:
            body["scheduled_at"] = scheduled_at_iso
        return await self._request("POST", f"/broadcasts/{broadcast_id}/send", json_body=body, max_retries=1)

    async def get_broadcast(self, broadcast_id: str) -> ResendResult:
        return await self._request("GET", f"/broadcasts/{broadcast_id}", max_retries=1)
