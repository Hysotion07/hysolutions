from __future__ import annotations

import base64
import hashlib
import hmac
import logging
import time
from typing import Any

import httpx
from fastapi import HTTPException, status

from app.core.config import get_settings

logger = logging.getLogger("hy_solution.cashfree")


def verify_cashfree_webhook_signature(
    raw_body: bytes,
    signature_header: str | None,
    timestamp_header: str | None,
) -> bool:
    """
    Verify Cashfree PG webhook signature per official spec:
    base64(HMAC-SHA256(timestamp + raw_body, secret_key)) == x-webhook-signature
    """
    settings = get_settings()
    secret = settings.cashfree_webhook_secret_effective
    if not secret or not signature_header or not timestamp_header:
        return False

    # Replay protection check if timestamp is epoch milliseconds/seconds
    try:
        ts_val = int(timestamp_header)
        ts_seconds = ts_val / 1000.0 if ts_val > 10_000_000_000 else float(ts_val)
        if abs(time.time() - ts_seconds) > settings.cashfree_webhook_tolerance_seconds:
            logger.warning("Rejected Cashfree webhook outside tolerance window.")
            return False
    except (ValueError, TypeError):
        return False

    signed_payload = timestamp_header.encode("utf-8") + raw_body
    digest = hmac.new(secret.encode("utf-8"), signed_payload, hashlib.sha256).digest()
    expected = base64.b64encode(digest).decode("utf-8")
    return hmac.compare_digest(expected, signature_header.strip())


def compute_cashfree_signature(raw_body: bytes, timestamp: str, secret: str) -> str:
    """Helper used by tests and webhook diagnostics."""
    signed_payload = timestamp.encode("utf-8") + raw_body
    digest = hmac.new(secret.encode("utf-8"), signed_payload, hashlib.sha256).digest()
    return base64.b64encode(digest).decode("utf-8")


class CashfreeClient:
    def __init__(self) -> None:
        self.settings = get_settings()

    def _headers(self) -> dict[str, str]:
        return {
            "Content-Type": "application/json",
            "x-api-version": self.settings.cashfree_api_version,
            "x-client-id": self.settings.cashfree_app_id,
            "x-client-secret": self.settings.cashfree_secret_key,
        }

    def ensure_configured(self) -> None:
        if not self.settings.cashfree_configured:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Cashfree payment gateway is not configured on the server. Set CASHFREE_APP_ID and CASHFREE_SECRET_KEY.",
            )

    async def create_order(
        self,
        *,
        order_id: str,
        order_amount: float,
        order_currency: str,
        customer_id: str,
        customer_name: str,
        customer_email: str,
        customer_phone: str,
        return_url: str,
        notify_url: str,
        order_note: str = "",
    ) -> dict[str, Any]:
        self.ensure_configured()
        phone_digits = "".join(ch for ch in (customer_phone or "") if ch.isdigit())
        if len(phone_digits) < 10:
            phone_digits = "9999999999"
        order_meta: dict[str, str] = {}
        # Cashfree PG API rejects non-HTTPS / localhost URLs in order_meta
        if return_url and return_url.startswith("https://"):
            order_meta["return_url"] = return_url
        if notify_url and notify_url.startswith("https://"):
            order_meta["notify_url"] = notify_url

        payload: dict[str, Any] = {
            "order_id": order_id,
            "order_amount": round(float(order_amount), 2),
            "order_currency": order_currency.upper(),
            "customer_details": {
                "customer_id": customer_id[:45],
                "customer_name": (customer_name or "Customer")[:100],
                "customer_email": customer_email,
                "customer_phone": phone_digits[-10:],
            },
            "order_note": order_note[:200],
        }
        if order_meta:
            payload["order_meta"] = order_meta
        url = f"{self.settings.cashfree_base_url}/orders"
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.post(url, headers=self._headers(), json=payload)
        if resp.status_code >= 400:
            logger.error("Cashfree create_order error %s: %s", resp.status_code, resp.text[:500])
            cf_msg = ""
            try:
                cf_msg = str(resp.json().get("message", "")).strip()
            except Exception:
                pass
            detail = (
                f"Cashfree rejected order creation: {cf_msg}"
                if cf_msg
                else "Unable to initiate payment order with Cashfree. Please check gateway credentials or try again."
            )
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=detail,
            )
        return resp.json()

    async def get_order(self, order_id: str) -> dict[str, Any]:
        self.ensure_configured()
        url = f"{self.settings.cashfree_base_url}/orders/{order_id}"
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.get(url, headers=self._headers())
        if resp.status_code >= 400:
            logger.error("Cashfree get_order error %s: %s", resp.status_code, resp.text[:500])
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Unable to verify order status with Cashfree.",
            )
        return resp.json()

    async def get_order_payments(self, order_id: str) -> list[dict[str, Any]]:
        self.ensure_configured()
        url = f"{self.settings.cashfree_base_url}/orders/{order_id}/payments"
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.get(url, headers=self._headers())
        if resp.status_code >= 400:
            logger.warning("Cashfree get_order_payments error %s: %s", resp.status_code, resp.text[:500])
            return []
        data = resp.json()
        return data if isinstance(data, list) else []

    async def create_refund(
        self,
        *,
        order_id: str,
        refund_id: str,
        refund_amount: float,
        refund_note: str = "",
    ) -> dict[str, Any]:
        self.ensure_configured()
        payload = {
            "refund_amount": round(float(refund_amount), 2),
            "refund_id": refund_id,
            "refund_note": refund_note[:100] or "Customer refund",
        }
        url = f"{self.settings.cashfree_base_url}/orders/{order_id}/refunds"
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.post(url, headers=self._headers(), json=payload)
        if resp.status_code >= 400:
            logger.error("Cashfree create_refund error %s: %s", resp.status_code, resp.text[:500])
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Unable to initiate refund with Cashfree.",
            )
        return resp.json()
