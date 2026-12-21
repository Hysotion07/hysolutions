from __future__ import annotations

import logging
from typing import Any

from pymongo import ASCENDING, DESCENDING

logger = logging.getLogger("hy_solution.db.indexes")


async def ensure_indexes(db: Any) -> None:
    """Create indexes across all HY Solution 2.0 collections safely (idempotent)."""
    specs: dict[str, list[tuple[list[tuple[str, int]], dict[str, Any]]]] = {
        "users": [
            ([("email", ASCENDING)], {"unique": True, "name": "uniq_user_email"}),
            ([("role", ASCENDING), ("is_active", ASCENDING)], {"name": "idx_user_role_active"}),
            ([("created_at", DESCENDING)], {"name": "idx_user_created"}),
        ],
        "roles": [
            ([("slug", ASCENDING)], {"unique": True, "name": "uniq_role_slug"}),
        ],
        "refresh_tokens": [
            ([("token_hash", ASCENDING)], {"unique": True, "name": "uniq_refresh_token_hash"}),
            ([("user_id", ASCENDING)], {"name": "idx_refresh_user"}),
            ([("expires_at", ASCENDING)], {"expireAfterSeconds": 0, "name": "ttl_refresh_expires"}),
        ],
        "password_reset_tokens": [
            ([("token_hash", ASCENDING)], {"unique": True, "name": "uniq_reset_token_hash"}),
            ([("expires_at", ASCENDING)], {"expireAfterSeconds": 0, "name": "ttl_reset_expires"}),
        ],
        "services": [
            ([("slug", ASCENDING)], {"unique": True, "name": "uniq_service_slug"}),
            ([("is_active", ASCENDING), ("order", ASCENDING)], {"name": "idx_service_active_order"}),
            ([("category", ASCENDING)], {"name": "idx_service_category"}),
        ],
        "packages": [
            ([("slug", ASCENDING)], {"unique": True, "name": "uniq_package_slug"}),
            ([("is_active", ASCENDING), ("order", ASCENDING)], {"name": "idx_package_active_order"}),
        ],
        "portfolio": [
            ([("slug", ASCENDING)], {"unique": True, "name": "uniq_portfolio_slug"}),
            ([("is_published", ASCENDING), ("featured", DESCENDING), ("order", ASCENDING)], {"name": "idx_portfolio_pub"}),
        ],
        "blogs": [
            ([("slug", ASCENDING)], {"unique": True, "name": "uniq_blog_slug"}),
            ([("status", ASCENDING), ("published_at", DESCENDING)], {"name": "idx_blog_status_pub"}),
        ],
        "testimonials": [
            ([("is_published", ASCENDING), ("order", ASCENDING)], {"name": "idx_testimonial_pub"}),
        ],
        "site_content": [
            ([("key", ASCENDING)], {"unique": True, "name": "uniq_site_content_key"}),
        ],
        "enquiries": [
            ([("reference_no", ASCENDING)], {"unique": True, "name": "uniq_enquiry_ref"}),
            ([("customer_id", ASCENDING), ("created_at", DESCENDING)], {"name": "idx_enquiry_customer"}),
            ([("status", ASCENDING), ("created_at", DESCENDING)], {"name": "idx_enquiry_status"}),
        ],
        "quotations": [
            ([("quote_number", ASCENDING)], {"unique": True, "name": "uniq_quote_number"}),
            ([("customer_id", ASCENDING), ("created_at", DESCENDING)], {"name": "idx_quote_customer"}),
            ([("status", ASCENDING), ("created_at", DESCENDING)], {"name": "idx_quote_status"}),
            ([("enquiry_id", ASCENDING)], {"name": "idx_quote_enquiry"}),
        ],
        "projects": [
            ([("project_code", ASCENDING)], {"unique": True, "name": "uniq_project_code"}),
            ([("customer_id", ASCENDING), ("created_at", DESCENDING)], {"name": "idx_project_customer"}),
            ([("status", ASCENDING), ("created_at", DESCENDING)], {"name": "idx_project_status"}),
            ([("quotation_id", ASCENDING)], {"name": "idx_project_quotation"}),
        ],
        "milestones": [
            ([("project_id", ASCENDING), ("order", ASCENDING)], {"name": "idx_milestone_project"}),
            ([("customer_id", ASCENDING)], {"name": "idx_milestone_customer"}),
        ],
        "tasks": [
            ([("project_id", ASCENDING), ("status", ASCENDING)], {"name": "idx_task_project_status"}),
            ([("customer_id", ASCENDING)], {"name": "idx_task_customer"}),
            ([("assignee_id", ASCENDING)], {"name": "idx_task_assignee"}),
        ],
        "documents": [
            ([("customer_id", ASCENDING), ("created_at", DESCENDING)], {"name": "idx_doc_customer"}),
            ([("project_id", ASCENDING)], {"name": "idx_doc_project"}),
            ([("visibility", ASCENDING)], {"name": "idx_doc_visibility"}),
        ],
        "payments": [
            ([("payment_number", ASCENDING)], {"unique": True, "name": "uniq_payment_number"}),
            ([("cf_order_id_local", ASCENDING)], {"unique": True, "sparse": True, "name": "uniq_cf_order_local"}),
            ([("customer_id", ASCENDING), ("created_at", DESCENDING)], {"name": "idx_payment_customer"}),
            ([("quotation_id", ASCENDING)], {"name": "idx_payment_quotation"}),
            ([("project_id", ASCENDING)], {"name": "idx_payment_project"}),
            ([("status", ASCENDING)], {"name": "idx_payment_status"}),
        ],
        "refunds": [
            ([("refund_id_local", ASCENDING)], {"unique": True, "name": "uniq_refund_local"}),
            ([("payment_id", ASCENDING)], {"name": "idx_refund_payment"}),
            ([("customer_id", ASCENDING)], {"name": "idx_refund_customer"}),
        ],
        "invoices": [
            ([("invoice_number", ASCENDING)], {"unique": True, "name": "uniq_invoice_number"}),
            ([("customer_id", ASCENDING), ("created_at", DESCENDING)], {"name": "idx_invoice_customer"}),
            ([("project_id", ASCENDING)], {"name": "idx_invoice_project"}),
            ([("status", ASCENDING)], {"name": "idx_invoice_status"}),
        ],
        "support_tickets": [
            ([("ticket_number", ASCENDING)], {"unique": True, "name": "uniq_ticket_number"}),
            ([("customer_id", ASCENDING), ("created_at", DESCENDING)], {"name": "idx_ticket_customer"}),
            ([("status", ASCENDING), ("priority", ASCENDING)], {"name": "idx_ticket_status_prio"}),
        ],
        "notifications": [
            ([("user_id", ASCENDING), ("is_read", ASCENDING), ("created_at", DESCENDING)], {"name": "idx_notif_user_read"}),
        ],
        "webhook_events": [
            ([("event_key", ASCENDING)], {"unique": True, "name": "uniq_webhook_event_key"}),
            ([("received_at", DESCENDING)], {"name": "idx_webhook_received"}),
        ],
        "audit_logs": [
            ([("created_at", DESCENDING)], {"name": "idx_audit_created"}),
            ([("actor_id", ASCENDING)], {"name": "idx_audit_actor"}),
            ([("resource_type", ASCENDING), ("resource_id", ASCENDING)], {"name": "idx_audit_resource"}),
        ],
        "email_logs": [
            ([("resend_email_id", ASCENDING)], {"name": "idx_email_log_resend_id"}),
            ([("campaign_id", ASCENDING), ("created_at", DESCENDING)], {"name": "idx_email_log_campaign"}),
            ([("user_id", ASCENDING), ("created_at", DESCENDING)], {"name": "idx_email_log_user"}),
            ([("status", ASCENDING), ("delivery_status", ASCENDING)], {"name": "idx_email_log_status"}),
            ([("template_name", ASCENDING), ("created_at", DESCENDING)], {"name": "idx_email_log_template"}),
        ],
        "email_campaigns": [
            ([("status", ASCENDING), ("created_at", DESCENDING)], {"name": "idx_email_campaign_status"}),
            ([("scheduled_at", ASCENDING)], {"name": "idx_email_campaign_scheduled"}),
        ],
        "email_jobs": [
            ([("status", ASCENDING), ("scheduled_for", ASCENDING)], {"name": "idx_email_job_status_due"}),
            ([("user_id", ASCENDING), ("status", ASCENDING)], {"name": "idx_email_job_user_status"}),
            ([("campaign_id", ASCENDING)], {"name": "idx_email_job_campaign"}),
        ],
        "email_suppression_list": [
            ([("email", ASCENDING)], {"unique": True, "name": "uniq_email_suppression_email"}),
        ],
        "email_webhook_events": [
            ([("svix_id", ASCENDING)], {"name": "idx_email_webhook_svix"}),
            ([("received_at", DESCENDING)], {"name": "idx_email_webhook_received"}),
        ],
    }

    for collection_name, index_list in specs.items():
        collection = db[collection_name]
        for keys, options in index_list:
            try:
                await collection.create_index(keys, **options)
            except Exception as exc:
                logger.warning("Index warning on %s (%s): %s", collection_name, options.get("name"), exc)
