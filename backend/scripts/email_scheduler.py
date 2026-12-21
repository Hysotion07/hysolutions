r"""
Standalone Firestore-backed email automation scheduler worker.

Runs due Day 3 / Day 7 follow-up jobs and scheduled campaigns idempotently.

Usage:
    .\.venv\Scripts\python.exe scripts\email_scheduler.py --once
    .\.venv\Scripts\python.exe scripts\email_scheduler.py --interval 60
"""
from __future__ import annotations

import argparse
import asyncio
import json
import logging
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from dotenv import load_dotenv

load_dotenv(ROOT / ".env")

from app.core.config import get_settings
from app.db.mongo import close_mongo_connection, connect_to_mongo, get_db
from app.services.email_automation import run_due_email_jobs

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s - %(message)s",
)
logger = logging.getLogger("hy_solution.email_scheduler")


async def _run_once(max_jobs: int) -> dict:
    db = get_db()
    result = await run_due_email_jobs(db, max_jobs=max_jobs)
    logger.info("Email scheduler cycle finished: %s", json.dumps(result, default=str))
    return result


async def main_async(once: bool, interval: int, max_jobs: int) -> None:
    await connect_to_mongo()
    try:
        if once:
            await _run_once(max_jobs)
            return
        safe_interval = max(15, interval)
        logger.info("Starting HY Solutions email scheduler loop (interval=%ss).", safe_interval)
        while True:
            try:
                await _run_once(max_jobs)
            except Exception as exc:
                logger.exception("Scheduler cycle error: %s", exc)
            await asyncio.sleep(safe_interval)
    finally:
        await close_mongo_connection()


def main() -> None:
    settings = get_settings()
    parser = argparse.ArgumentParser(description="Run HY Solutions scheduled email automation jobs.")
    parser.add_argument("--once", action="store_true", help="Run a single cycle and exit (ideal for Render Cron Jobs).")
    parser.add_argument("--interval", type=int, default=settings.email_scheduler_interval_seconds, help="Polling interval in seconds.")
    parser.add_argument("--max-jobs", type=int, default=50, help="Maximum due jobs per cycle.")
    args = parser.parse_args()
    asyncio.run(main_async(args.once, args.interval, args.max_jobs))


if __name__ == "__main__":
    main()
