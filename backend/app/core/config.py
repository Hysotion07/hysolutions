from __future__ import annotations

import os
import secrets
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(BASE_DIR / ".env", BASE_DIR.parent / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # Application
    app_name: str = "HY Solution 2.1 API"
    app_version: str = "2.1.0"
    app_env: Literal["development", "staging", "production", "test"] = "development"
    api_prefix: str = "/api/v1"
    enable_api_docs: bool = False
    public_bundle_cache_ttl_seconds: int = 300
    public_site_url: str = "https://hysolutions.co.in"
    backend_public_url: str = "http://localhost:8000"

    # Security / JWT
    jwt_secret_key: str = Field(default_factory=lambda: os.environ.get("JWT_SECRET_KEY", ""))
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 30
    refresh_token_expire_days: int = 7
    password_reset_expire_minutes: int = 30
    email_verification_expire_hours: int = 24
    email_verification_cooldown_seconds: int = 60

    # CORS
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,https://hysolutions.co.in,https://www.hysolutions.co.in"

    # Database backend: firestore (default) | mongodb
    database_backend: Literal["firestore", "mongodb"] = "firestore"
    firebase_project_id: str = "hysolutions07-a9b17"
    firebase_database_id: str = "(default)"
    firebase_storage_bucket: str = "hysolutions07-a9b17.firebasestorage.app"
    firebase_credentials_path: str = ""
    firebase_credentials_json: str = ""

    # Legacy/optional MongoDB Atlas URI (used when DATABASE_BACKEND=mongodb)
    mongodb_uri: str = "mongodb://localhost:27017"
    mongodb_db_name: str = "hy_solution"

    # File storage
    private_upload_dir: str = str(BASE_DIR / "private_uploads")
    public_upload_dir: str = str(BASE_DIR / "public_uploads")
    max_upload_size_mb: int = 15

    # Cashfree Payment Gateway (NEVER expose secrets to frontend)
    cashfree_env: Literal["sandbox", "production"] = "sandbox"
    cashfree_app_id: str = ""
    cashfree_secret_key: str = ""
    cashfree_webhook_secret: str = ""
    cashfree_api_version: str = "2023-08-01"
    cashfree_webhook_tolerance_seconds: int = 600

    # Email / Notifications
    email_provider: Literal["console", "smtp", "resend"] = "console"
    email_from: str = "support@hysolutions.co.in"
    email_from_name: str = "HY Solution"
    welcome_email_from: str = "welcome@hysolutions.co.in"
    welcome_email_from_name: str = "HY Solutions"
    email_marketing_from: str = "updates@hysolutions.co.in"
    email_marketing_from_name: str = "HY Solutions"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_use_tls: bool = True
    resend_api_key: str = ""
    resend_webhook_secret: str = ""
    resend_audience_id: str = ""
    resend_template_hy_welcome_verified: str = ""
    resend_template_hy_followup_01: str = ""
    resend_template_hy_followup_02: str = ""
    resend_template_hy_promotion: str = ""
    resend_template_hy_service_announcement: str = ""
    resend_template_hy_password_changed: str = ""

    # Email Automation, Scheduler & Campaign Safeguards
    email_cron_secret: str = ""
    enable_email_scheduler_loop: bool = False
    email_scheduler_interval_seconds: int = 60
    email_followup_day1_delay_hours: int = 72
    email_followup_day2_delay_hours: int = 168
    email_campaign_daily_limit: int = 500
    email_campaign_max_recipients: int = 250
    email_campaign_batch_size: int = 25
    email_campaign_rate_per_minute: int = 60
    email_campaign_rate_limit_requests: int = 10
    email_campaign_rate_limit_window_seconds: int = 60
    email_test_rate_limit_requests: int = 10
    email_test_rate_limit_window_seconds: int = 300
    email_webhook_tolerance_seconds: int = 300

    # Business defaults
    default_currency: str = "INR"
    default_tax_rate_percent: float = 18.0
    company_name: str = "HY Solution"
    company_tagline: str = "Building Ideas. Creating Digital Solutions."
    company_email: str = "support@hysolutions.co.in"
    company_phone: str = ""
    company_address: str = "India"
    company_gstin: str = ""

    # Rate limits (requests per window)
    auth_rate_limit_requests: int = 15
    auth_rate_limit_window_seconds: int = 60
    enquiry_rate_limit_requests: int = 10
    enquiry_rate_limit_window_seconds: int = 300
    payment_rate_limit_requests: int = 20
    payment_rate_limit_window_seconds: int = 60

    @field_validator("public_site_url", "backend_public_url")
    @classmethod
    def strip_trailing_slash(cls, v: str) -> str:
        return v.rstrip("/")

    @property
    def cors_origin_list(self) -> list[str]:
        return [item.strip() for item in self.cors_origins.split(",") if item.strip()]

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_size_mb * 1024 * 1024

    @property
    def cashfree_base_url(self) -> str:
        if self.cashfree_env == "production":
            return "https://api.cashfree.com/pg"
        return "https://sandbox.cashfree.com/pg"

    @property
    def cashfree_configured(self) -> bool:
        return bool(self.cashfree_app_id and self.cashfree_secret_key)

    @property
    def cashfree_webhook_secret_effective(self) -> str:
        # Cashfree signs webhooks with the client secret key unless a dedicated webhook secret is set
        return self.cashfree_webhook_secret or self.cashfree_secret_key

    def resolve_jwt_secret(self) -> str:
        if self.jwt_secret_key and len(self.jwt_secret_key) >= 32:
            return self.jwt_secret_key
        if self.app_env == "production":
            raise RuntimeError(
                "JWT_SECRET_KEY must be set to a strong secret (>= 32 characters) in production."
            )
        if not self.jwt_secret_key:
            object.__setattr__(self, "jwt_secret_key", secrets.token_urlsafe(48))
        return self.jwt_secret_key


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    settings.resolve_jwt_secret()
    Path(settings.private_upload_dir).mkdir(parents=True, exist_ok=True)
    Path(settings.public_upload_dir).mkdir(parents=True, exist_ok=True)
    return settings
