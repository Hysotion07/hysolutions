from __future__ import annotations

from typing import Final

# Canonical permission registry across the entire HY Solution 2.0 platform
ALL_PERMISSIONS: Final[list[dict[str, str]]] = [
    {"key": "dashboard:read", "module": "Dashboard", "label": "View dashboard analytics"},
    {"key": "users:read", "module": "Users", "label": "View users and staff"},
    {"key": "users:write", "module": "Users", "label": "Create, update, and delete users and staff"},
    {"key": "roles:read", "module": "Roles", "label": "View roles and permissions"},
    {"key": "roles:write", "module": "Roles", "label": "Manage roles and permissions"},
    {"key": "services:write", "module": "Services", "label": "Manage services catalog"},
    {"key": "packages:write", "module": "Packages", "label": "Manage pricing packages"},
    {"key": "enquiries:read", "module": "Enquiries", "label": "View customer enquiries"},
    {"key": "enquiries:write", "module": "Enquiries", "label": "Manage and convert enquiries"},
    {"key": "quotations:read", "module": "Quotations", "label": "View quotations"},
    {"key": "quotations:write", "module": "Quotations", "label": "Create, send, and manage quotations"},
    {"key": "projects:read", "module": "Projects", "label": "View projects"},
    {"key": "projects:write", "module": "Projects", "label": "Create and manage projects"},
    {"key": "milestones:write", "module": "Milestones", "label": "Manage project milestones"},
    {"key": "tasks:write", "module": "Tasks", "label": "Create and assign tasks"},
    {"key": "documents:read", "module": "Documents", "label": "View and download documents"},
    {"key": "documents:write", "module": "Documents", "label": "Upload and delete documents"},
    {"key": "payments:read", "module": "Payments", "label": "View payments and transactions"},
    {"key": "payments:write", "module": "Payments", "label": "Reconcile and manage payments"},
    {"key": "payments:refund", "module": "Refunds", "label": "Initiate and manage refunds"},
    {"key": "invoices:read", "module": "Invoices", "label": "View and download invoices"},
    {"key": "invoices:write", "module": "Invoices", "label": "Generate and manage invoices"},
    {"key": "tickets:read", "module": "Support Tickets", "label": "View support tickets"},
    {"key": "tickets:write", "module": "Support Tickets", "label": "Reply to and update tickets"},
    {"key": "portfolio:write", "module": "Portfolio", "label": "Manage portfolio case studies"},
    {"key": "blogs:write", "module": "Blog", "label": "Manage blog articles"},
    {"key": "testimonials:write", "module": "Testimonials", "label": "Manage testimonials"},
    {"key": "notifications:write", "module": "Notifications", "label": "Send notifications and broadcasts"},
    {"key": "emails:read", "module": "Email Automation", "label": "View email campaigns, templates, logs, and queue"},
    {"key": "emails:write", "module": "Email Automation", "label": "Manage, test, schedule, and send email campaigns"},
    {"key": "content:write", "module": "Website Content", "label": "Manage homepage and page content"},
    {"key": "seo:write", "module": "SEO", "label": "Manage SEO metadata and settings"},
    {"key": "settings:write", "module": "Settings", "label": "Manage business and gateway settings"},
    {"key": "audit:read", "module": "Audit Logs", "label": "View security and audit logs"},
]

PERMISSION_KEYS: Final[set[str]] = {item["key"] for item in ALL_PERMISSIONS}

ADMIN_ROLES: Final[set[str]] = {
    "super_admin",
    "manager",
    "finance_admin",
    "project_manager",
    "support_staff",
}

DEFAULT_ROLE_DEFINITIONS: Final[list[dict[str, object]]] = [
    {
        "slug": "super_admin",
        "name": "Super Admin",
        "description": "Unrestricted administrative access across all modules, users, finance, and settings.",
        "is_system": True,
        "is_staff": True,
        "permissions": ["*"],
    },
    {
        "slug": "manager",
        "name": "Manager",
        "description": "Oversees operations, enquiries, quotations, projects, content, portfolio, blogs, and support.",
        "is_system": True,
        "is_staff": True,
        "permissions": [
            "dashboard:read",
            "users:read",
            "services:write",
            "packages:write",
            "enquiries:read",
            "enquiries:write",
            "quotations:read",
            "quotations:write",
            "projects:read",
            "projects:write",
            "milestones:write",
            "tasks:write",
            "documents:read",
            "documents:write",
            "payments:read",
            "invoices:read",
            "tickets:read",
            "tickets:write",
            "portfolio:write",
            "blogs:write",
            "testimonials:write",
            "notifications:write",
            "emails:read",
            "emails:write",
            "content:write",
            "seo:write",
        ],
    },
    {
        "slug": "finance_admin",
        "name": "Finance Admin",
        "description": "Manages payments, refunds, invoices, tax details, and financial reconciliation.",
        "is_system": True,
        "is_staff": True,
        "permissions": [
            "dashboard:read",
            "enquiries:read",
            "quotations:read",
            "projects:read",
            "payments:read",
            "payments:write",
            "payments:refund",
            "invoices:read",
            "invoices:write",
            "documents:read",
            "notifications:write",
        ],
    },
    {
        "slug": "project_manager",
        "name": "Project Manager",
        "description": "Drives project delivery, milestones, tasks, and customer project documents.",
        "is_system": True,
        "is_staff": True,
        "permissions": [
            "dashboard:read",
            "users:read",
            "enquiries:read",
            "quotations:read",
            "projects:read",
            "projects:write",
            "milestones:write",
            "tasks:write",
            "documents:read",
            "documents:write",
            "tickets:read",
            "tickets:write",
            "notifications:write",
        ],
    },
    {
        "slug": "support_staff",
        "name": "Support Staff",
        "description": "Handles customer support tickets, enquiry intake, and basic project lookups.",
        "is_system": True,
        "is_staff": True,
        "permissions": [
            "dashboard:read",
            "enquiries:read",
            "projects:read",
            "documents:read",
            "tickets:read",
            "tickets:write",
            "notifications:write",
        ],
    },
    {
        "slug": "customer",
        "name": "Customer",
        "description": "Portal customer strictly scoped to their own projects, quotations, payments, invoices, documents, and tickets.",
        "is_system": True,
        "is_staff": False,
        "permissions": [],
    },
]


def role_has_permission(permissions: list[str], required: str) -> bool:
    if "*" in permissions:
        return True
    if required in permissions:
        return True
    # Allow write permission to imply read on the same module
    if required.endswith(":read"):
        module = required.split(":", 1)[0]
        if f"{module}:write" in permissions:
            return True
    return False
