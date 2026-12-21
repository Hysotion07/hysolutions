r"""
Idempotently create (or update) and publish the 6 reusable HY Solutions templates
via the Resend Templates API, and print their actual published Template IDs.

Usage:
    .\.venv\Scripts\python.exe scripts\publish_resend_templates.py
    .\.venv\Scripts\python.exe scripts\publish_resend_templates.py --write-env
"""
from __future__ import annotations

import argparse
import asyncio
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import httpx
from dotenv import load_dotenv

load_dotenv(ROOT / ".env")

from app.core.config import get_settings
from app.services.email_templates import (
    EMAIL_TEMPLATES,
    build_resend_template_html,
    build_resend_variable_schema,
)

ENV_KEY_MAP = {
    "hy-welcome-verified": "RESEND_TEMPLATE_HY_WELCOME_VERIFIED",
    "hy-followup-01": "RESEND_TEMPLATE_HY_FOLLOWUP_01",
    "hy-followup-02": "RESEND_TEMPLATE_HY_FOLLOWUP_02",
    "hy-promotion": "RESEND_TEMPLATE_HY_PROMOTION",
    "hy-service-announcement": "RESEND_TEMPLATE_HY_SERVICE_ANNOUNCEMENT",
    "hy-password-changed": "RESEND_TEMPLATE_HY_PASSWORD_CHANGED",
}


def _upsert_env_vars(env_path: Path, updates: dict[str, str]) -> None:
    content = env_path.read_text(encoding="utf-8") if env_path.exists() else ""
    lines = content.splitlines()
    seen: set[str] = set()
    new_lines: list[str] = []
    for line in lines:
        m = re.match(r"^\s*([A-Za-z0-9_]+)\s*=", line)
        if m and m.group(1) in updates:
            key = m.group(1)
            new_lines.append(f"{key}={updates[key]}")
            seen.add(key)
        else:
            new_lines.append(line)
    for key, val in updates.items():
        if key not in seen:
            new_lines.append(f"{key}={val}")
    env_path.write_text("\n".join(new_lines) + "\n", encoding="utf-8")


async def publish_all(*, write_env: bool = False) -> dict[str, str]:
    settings = get_settings()
    if not settings.resend_api_key:
        raise RuntimeError("RESEND_API_KEY is not set in environment / backend/.env.")

    headers = {
        "Authorization": f"Bearer {settings.resend_api_key}",
        "Content-Type": "application/json",
    }
    base_url = "https://api.resend.com"
    published_ids: dict[str, str] = {}

    async with httpx.AsyncClient(timeout=20.0) as client:
        # Fetch existing templates to keep this idempotent
        list_resp = await client.get(f"{base_url}/templates", headers=headers)
        list_resp.raise_for_status()
        existing_by_name: dict[str, dict] = {}
        for row in list_resp.json().get("data", []) or []:
            if row.get("name"):
                existing_by_name[str(row["name"])] = row

        for name, spec in EMAIL_TEMPLATES.items():
            html_content = build_resend_template_html(spec)
            variables = build_resend_variable_schema(spec)
            payload = {
                "name": spec.name,
                "subject": spec.default_subject,
                "html": html_content,
                "variables": variables,
            }

            existing = existing_by_name.get(name)
            if existing and existing.get("id"):
                tid = str(existing["id"])
                upd_resp = await client.patch(
                    f"{base_url}/templates/{tid}",
                    headers=headers,
                    json=payload,
                )
                if upd_resp.status_code >= 300:
                    raise RuntimeError(f"Failed updating template '{name}' ({upd_resp.status_code}): {upd_resp.text}")
                action = "updated"
            else:
                create_resp = await client.post(
                    f"{base_url}/templates",
                    headers=headers,
                    json=payload,
                )
                if create_resp.status_code >= 300:
                    raise RuntimeError(f"Failed creating template '{name}' ({create_resp.status_code}): {create_resp.text}")
                tid = str(create_resp.json()["id"])
                action = "created"

            pub_resp = await client.post(
                f"{base_url}/templates/{tid}/publish",
                headers=headers,
            )
            if pub_resp.status_code >= 300:
                raise RuntimeError(f"Failed publishing template '{name}' ({pub_resp.status_code}): {pub_resp.text}")

            published_ids[name] = tid
            print(f"[OK] {name}: {action} & published -> id={tid}")

    if write_env:
        env_updates = {ENV_KEY_MAP[k]: v for k, v in published_ids.items()}
        _upsert_env_vars(ROOT / ".env", env_updates)
        print(f"Updated {ROOT / '.env'} with published Resend Template IDs.")

    return published_ids


def main() -> None:
    parser = argparse.ArgumentParser(description="Create/update and publish HY Solutions Resend templates.")
    parser.add_argument("--write-env", action="store_true", help="Write returned Template IDs to backend/.env")
    args = parser.parse_args()
    ids = asyncio.run(publish_all(write_env=args.write_env))
    print(json.dumps(ids, indent=2))


if __name__ == "__main__":
    main()
