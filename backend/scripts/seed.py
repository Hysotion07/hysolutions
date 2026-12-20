"""
Idempotent bootstrap script for HY Solution 2.0.

Usage:
    python scripts/seed.py                         # Ensure roles, indexes, default config keys (+ admin from env vars)
    python scripts/seed.py --with-starter-content  # Also populate starter editable HY Solution brand content & catalog
    python scripts/seed.py --reset-admin-password  # Set/reset password_hash & align schema for SEED_ADMIN_EMAIL
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.security import hash_password, utc_now
from app.db.bootstrap import bootstrap_system_defaults
from app.db.indexes import ensure_indexes
from app.db.mongo import close_mongo_connection, connect_to_mongo, get_db


STARTER_SERVICES = [
    {
        "title": "Custom Web Application Engineering",
        "slug": "custom-web-applications",
        "category": "Web Engineering",
        "icon": "web",
        "short_description": "Full-stack React, TypeScript, Next.js, and FastAPI web platforms engineered for speed, security, and maintainability.",
        "full_description": "We build production-grade SaaS platforms, business portals, e-commerce systems, and internal operations consoles with clean architecture, role-based access control, automated testing, and cloud observability.",
        "features": ["Responsive Material 3 & custom design systems", "Versioned REST APIs & real-time updates", "RBAC, audit logs, and enterprise security", "Cloud deployment with CI/CD pipelines"],
        "deliverables": ["Architecture & API specification", "Production frontend & backend codebase", "Automated test suite & docs", "Cloud deployment & handover"],
        "tech_stack": ["React", "TypeScript", "FastAPI", "MongoDB", "PostgreSQL", "Docker"],
        "starting_price": 45000,
        "currency": "INR",
        "timeline_estimate": "4 - 10 weeks",
        "is_featured": True,
        "is_active": True,
        "order": 1,
    },
    {
        "title": "Mobile App Development",
        "slug": "mobile-app-development",
        "category": "Mobile Apps",
        "icon": "smartphone",
        "short_description": "Cross-platform Android and iOS experiences with smooth Material motion, offline resilience, and secure API integration.",
        "full_description": "From customer booking apps to field-operations tools, we craft reliable mobile products with unified backend APIs, push notifications, payment gateways, and store release support.",
        "features": ["Android & iOS builds from shared architecture", "Biometric auth & secure token storage", "Push notifications & offline caching", "Play Store & App Store submission support"],
        "deliverables": ["Interactive UI prototypes", "Signed mobile builds", "Backend integration", "Release checklist & handover"],
        "tech_stack": ["Flutter", "Dart", "React Native", "Firebase", "REST APIs"],
        "starting_price": 65000,
        "currency": "INR",
        "timeline_estimate": "6 - 12 weeks",
        "is_featured": True,
        "is_active": True,
        "order": 2,
    },
    {
        "title": "UI/UX Design Systems",
        "slug": "ui-ux-design-systems",
        "category": "Design",
        "icon": "palette",
        "short_description": "Research-backed user flows, accessible Material 3 interfaces, and reusable component libraries.",
        "full_description": "Clear visual hierarchy reduces friction and speeds up engineering. We create cohesive design systems with light/dark tokens, responsive grids, interactive prototypes, and WCAG-conscious contrast.",
        "features": ["UX discovery & user journey mapping", "Component tokens & typography scales", "Light & dark theme parity", "Accessibility & keyboard flow review"],
        "deliverables": ["Wireframes & high-fidelity screens", "Reusable component specifications", "Design token stylesheet", "Usability review notes"],
        "tech_stack": ["Figma", "Material 3", "CSS Tokens", "WCAG AA"],
        "starting_price": 25000,
        "currency": "INR",
        "timeline_estimate": "2 - 5 weeks",
        "is_featured": True,
        "is_active": True,
        "order": 3,
    },
    {
        "title": "Cloud, APIs & Payment Integration",
        "slug": "cloud-apis-and-payments",
        "category": "Cloud & APIs",
        "icon": "cloud_done",
        "short_description": "Hardened backend services, third-party integrations, Cashfree/Razorpay payment flows, and cloud infrastructure.",
        "full_description": "We modernize legacy APIs, implement webhook-verified payment workflows, configure automated backups, and optimize deployments across MongoDB Atlas, Render, Netlify, and major cloud providers.",
        "features": ["Server-side payment order & webhook verification", "JWT/OAuth authentication & rate limiting", "Automated PDF invoicing & notifications", "Production CORS, TLS & monitoring"],
        "deliverables": ["API OpenAPI documentation", "Webhook verification & retry flow", "Environment & deployment templates", "Operational runbook"],
        "tech_stack": ["FastAPI", "Python", "MongoDB Atlas", "Cashfree", "Netlify", "Render"],
        "starting_price": 30000,
        "currency": "INR",
        "timeline_estimate": "2 - 6 weeks",
        "is_featured": True,
        "is_active": True,
        "order": 4,
    },
    {
        "title": "Business Automation & Portals",
        "slug": "business-automation-portals",
        "category": "Automation",
        "icon": "hub",
        "short_description": "Tailored CRM, client portal, billing, approval, and operations dashboards built around your exact workflow.",
        "full_description": "Replace disconnected spreadsheets with one unified business platform connecting enquiries, quotations, approvals, project milestones, documents, invoices, and support tickets.",
        "features": ["Lead-to-invoice automated workflow", "Role-scoped admin & customer portals", "Document vault with access control", "Real-time reporting & audit trails"],
        "deliverables": ["Process workflow map", "Admin & customer portals", "Role permission matrix", "Staff onboarding guide"],
        "tech_stack": ["React", "FastAPI", "MongoDB", "ReportLab", "SMTP"],
        "starting_price": 55000,
        "currency": "INR",
        "timeline_estimate": "5 - 10 weeks",
        "is_featured": False,
        "is_active": True,
        "order": 5,
    },
    {
        "title": "Maintenance, Security & Scaling",
        "slug": "maintenance-security-scaling",
        "category": "Support",
        "icon": "verified_user",
        "short_description": "Ongoing performance optimization, security audits, dependency updates, and SLA-backed technical support.",
        "full_description": "Stay fast, patched, and resilient after launch. Our team monitors uptime, resolves production issues, hardens access controls, and ships iterative product enhancements.",
        "features": ["Priority ticket-based support", "Security & dependency patching", "Database indexing & query tuning", "Monthly health & performance reports"],
        "deliverables": ["SLA support channel", "Monthly maintenance summary", "Performance benchmarks", "Security hardening backlog"],
        "tech_stack": ["Observability", "Security Audits", "MongoDB", "CI/CD"],
        "starting_price": 15000,
        "currency": "INR",
        "timeline_estimate": "Monthly retainer",
        "is_featured": False,
        "is_active": True,
        "order": 6,
    },
]

STARTER_PACKAGES = [
    {
        "name": "Launch Website",
        "slug": "launch-website",
        "tagline": "Fast, SEO-ready business presence with enquiry capture.",
        "price": 24999,
        "currency": "INR",
        "billing_cycle": "one_time",
        "features": ["Up to 6 custom responsive pages", "Material 3 light & dark theme", "Contact & enquiry management", "Technical SEO, sitemap & structured data", "Netlify & SSL deployment"],
        "delivery_time": "2 - 3 weeks",
        "is_popular": False,
        "is_active": True,
        "order": 1,
    },
    {
        "name": "Business Platform",
        "slug": "business-platform",
        "tagline": "Complete website, admin dashboard, customer portal & payments.",
        "price": 79999,
        "currency": "INR",
        "billing_cycle": "one_time",
        "features": ["Dynamic CMS-managed public site", "Role-based admin dashboard", "Isolated customer portal", "Cashfree payments, webhooks & PDF invoices", "Quotations, projects & support tickets"],
        "delivery_time": "6 - 8 weeks",
        "is_popular": True,
        "is_active": True,
        "order": 2,
    },
    {
        "name": "Enterprise Partner",
        "slug": "enterprise-partner",
        "tagline": "Custom engineering, integrations, SLA support & scaling.",
        "price": 149999,
        "currency": "INR",
        "billing_cycle": "custom",
        "features": ["Dedicated engineering pod", "Custom API & ERP integrations", "Advanced RBAC & security reviews", "Milestone-based billing & QA", "Priority SLA maintenance"],
        "delivery_time": "Custom roadmap",
        "is_popular": False,
        "is_active": True,
        "order": 3,
    },
]

STARTER_HOME_UPDATES = {
    "metrics": [
        {"label": "Core Workflow", "value": "End-to-End"},
        {"label": "Architecture", "value": "API-First"},
        {"label": "Security", "value": "RBAC + JWT"},
        {"label": "Billing", "value": "Cashfree PG"},
    ],
    "why_choose_us": [
        {"icon": "architecture", "title": "Clean Scalable Architecture", "description": "Modular FastAPI and React TypeScript foundations designed for long-term growth instead of throwaway prototypes."},
        {"icon": "security", "title": "Security Built In", "description": "Backend-enforced permissions, customer data isolation, hashed credentials, rate limits, and audit logs across every module."},
        {"icon": "payments", "title": "Transparent Billing & Milestones", "description": "Structured quotations, advance and milestone payments via Cashfree, server-side verification, and instant PDF invoices."},
        {"icon": "support_agent", "title": "Single Unified Partner", "description": "Design, engineering, cloud deployment, and post-launch support coordinated through one shared customer portal."},
    ],
    "process_steps": [
        {"step": "01", "title": "Enquiry & Discovery", "description": "Submit your goals, timeline, and requirements through our contact flow or portal."},
        {"step": "02", "title": "Quotation & Approval", "description": "Receive an itemized scope, tax breakdown, and milestone plan for digital approval."},
        {"step": "03", "title": "Build & Milestone Updates", "description": "Advance payment activates your project with live progress tracking, tasks, and document sharing."},
        {"step": "04", "title": "Final Delivery & Support", "description": "Settle final payment, download tax invoices, launch smoothly, and track ongoing tickets."},
    ],
    "faqs": [
        {"question": "How does payment and project kickoff work?", "answer": "After reviewing your enquiry we issue an itemized quotation. Once you approve it and pay the advance via Cashfree, your project and milestone tracker activate automatically in the Customer Portal."},
        {"question": "Can we track progress and download invoices online?", "answer": "Yes. Every customer gets an isolated portal showing project timelines, milestones, customer-visible tasks, private documents, payment history, and downloadable PDF invoices."},
        {"question": "Do you support custom project pricing and milestones?", "answer": "Yes. Alongside standard packages, we prepare custom quotations with flexible advance percentages, line items, discounts, GST calculation, and milestone schedules."},
        {"question": "Can we request changes or raise support issues after launch?", "answer": "Yes. Use the built-in Support Tickets module in your portal to raise requests, attach context, and track replies and resolution status."},
    ],
}


async def run_seed(with_starter_content: bool, reset_admin_password: bool = False) -> None:
    await connect_to_mongo()
    db = get_db()
    await ensure_indexes(db)
    await bootstrap_system_defaults(db)
    now = utc_now()

    admin_email = os.environ.get("SEED_ADMIN_EMAIL", "").strip().lower()
    admin_password = os.environ.get("SEED_ADMIN_PASSWORD", "").strip()
    admin_name = os.environ.get("SEED_ADMIN_NAME", "HY Solution Super Admin").strip()

    if admin_email and admin_password:
        existing = await db.users.find_one({"email": admin_email})
        if not existing:
            await db.users.insert_one(
                {
                    "full_name": admin_name,
                    "email": admin_email,
                    "password_hash": hash_password(admin_password),
                    "role": "super_admin",
                    "phone": "",
                    "company_name": "HY Solution",
                    "address": "",
                    "gstin": "",
                    "is_active": True,
                    "email_verified": True,
                    "token_version": 0,
                    "created_at": now,
                    "updated_at": now,
                }
            )
            print(f"[seed] Created Super Admin account: {admin_email}")
        elif reset_admin_password or not existing.get("password_hash"):
            updates = {
                "password_hash": hash_password(admin_password),
                "role": "super_admin",
                "full_name": existing.get("full_name") or existing.get("displayName") or admin_name,
                "company_name": existing.get("company_name") or existing.get("company") or "HY Solution",
                "is_active": existing.get("is_active", existing.get("isActive", True)),
                "email_verified": True,
                "token_version": int(existing.get("token_version", 0)) + 1,
                "updated_at": now,
            }
            await db.users.update_one({"_id": existing["_id"]}, {"$set": updates})
            print(f"[seed] Upgraded/updated password_hash & Super Admin fields for: {admin_email}")
        else:
            print(f"[seed] Super Admin already exists with password_hash: {admin_email} (pass --reset-admin-password to change it)")
    else:
        print("[seed] Skipped Super Admin creation (set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD env vars to create).")

    if with_starter_content:
        for svc in STARTER_SERVICES:
            if not await db.services.find_one({"slug": svc["slug"]}):
                await db.services.insert_one({**svc, "created_at": now, "updated_at": now})
        for pkg in STARTER_PACKAGES:
            if not await db.packages.find_one({"slug": pkg["slug"]}):
                await db.packages.insert_one({**pkg, "created_at": now, "updated_at": now})
        home = await db.site_content.find_one({"key": "home_content"})
        if home:
            data = home.get("data", {})
            hero = data.get("hero", {})
            if not hero.get("metrics"):
                hero["metrics"] = STARTER_HOME_UPDATES["metrics"]
            if not data.get("why_choose_us"):
                data["why_choose_us"] = STARTER_HOME_UPDATES["why_choose_us"]
            if not data.get("process_steps"):
                data["process_steps"] = STARTER_HOME_UPDATES["process_steps"]
            if not data.get("faqs"):
                data["faqs"] = STARTER_HOME_UPDATES["faqs"]
            data["hero"] = hero
            await db.site_content.update_one({"key": "home_content"}, {"$set": {"data": data, "updated_at": now}})
        about = await db.site_content.find_one({"key": "about_content"})
        if about:
            adata = about.get("data", {})
            if not adata.get("story"):
                adata["story"] = "HY Solution was built with a straightforward goal: help founders, growing companies, and teams turn ambitious ideas into reliable, scalable digital platforms without fragmented vendors or opaque delivery."
            if not adata.get("values"):
                adata["values"] = [
                    {"icon": "verified", "title": "Reliability First", "description": "Predictable engineering standards, clear documentation, and honest timelines."},
                    {"icon": "visibility", "title": "Total Transparency", "description": "Every milestone, quotation, invoice, and task is tracked inside a shared portal."},
                    {"icon": "trending_up", "title": "Built to Scale", "description": "Clean modular APIs and design systems ready for your next stage of growth."},
                ]
            await db.site_content.update_one({"key": "about_content"}, {"$set": {"data": adata, "updated_at": now}})
        print("[seed] Starter editable catalog & site content initialized (no fake customers/orders inserted).")

    await close_mongo_connection()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Bootstrap HY Solution 2.0 database.")
    parser.add_argument("--with-starter-content", action="store_true", help="Insert starter editable services, packages, and homepage sections.")
    parser.add_argument("--reset-admin-password", action="store_true", help="Set/reset password_hash and normalize fields for SEED_ADMIN_EMAIL.")
    args = parser.parse_args()
    asyncio.run(run_seed(args.with_starter_content, args.reset_admin_password))
