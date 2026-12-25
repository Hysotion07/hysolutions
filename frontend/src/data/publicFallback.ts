import type { SiteBundle } from '../types';

// Published marketing snapshot from 2026-12-25; refresh from the CMS in future releases.
// Deliberately excludes prices, financial configuration and revocable case studies.
export const publicFallback = {
  "site_content": {
    "business_settings": {
      "social_links": {
        "instagram": "",
        "linkedin": "",
        "github": "",
        "twitter": ""
      },
      "phone": "",
      "support_hours": "Mon - Sat, 9:30 AM - 6:30 PM IST",
      "company_name": "HY Solution",
      "tagline": "Building Ideas. Creating Digital Solutions.",
      "positioning": "Digital Solutions and Technology Partner",
      "email": "support@hysolutions.co.in",
      "address": "India"
    },
    "seo_settings": {
      "robots_allow_indexing": true,
      "canonical_base_url": "https://hysolutions.co.in",
      "title_template": "%s | HY Solution",
      "site_title": "HY Solution — Digital Solutions & Technology Partner",
      "structured_data_org_name": "HY Solution",
      "og_image_url": "",
      "meta_description": "HY Solution builds modern web platforms, mobile apps, cloud backends, and enterprise digital solutions. Building Ideas. Creating Digital Solutions."
    },
    "home_content": {
      "process_steps": [
        {
          "description": "Submit your goals, timeline, and requirements through our contact flow or portal.",
          "title": "Enquiry & Discovery",
          "step": "01"
        },
        {
          "description": "Receive an itemized scope, tax breakdown, and milestone plan for digital approval.",
          "title": "Quotation & Approval",
          "step": "02"
        },
        {
          "description": "Advance payment activates your project with live progress tracking, tasks, and document sharing.",
          "step": "03",
          "title": "Build & Milestone Updates"
        },
        {
          "step": "04",
          "title": "Final Delivery & Support",
          "description": "Settle final payment, download tax invoices, launch smoothly, and track ongoing tickets."
        }
      ],
      "cta_band": {
        "button_label": "Request a Quotation",
        "subtitle": "Share your requirements and our engineering team will prepare a clear scope, timeline, and quotation.",
        "title": "Ready to turn your next idea into production software?",
        "button_href": "/contact"
      },
      "why_choose_us": [
        {
          "description": "Modular FastAPI and React TypeScript foundations designed for long-term growth instead of throwaway prototypes.",
          "title": "Clean Scalable Architecture",
          "icon": "architecture"
        },
        {
          "icon": "security",
          "title": "Security Built In",
          "description": "Backend-enforced permissions, customer data isolation, hashed credentials, rate limits, and audit logs across every module."
        },
        {
          "title": "Transparent Billing & Milestones",
          "description": "Structured quotations, advance and milestone payments via Cashfree, server-side verification, and instant PDF invoices.",
          "icon": "payments"
        },
        {
          "description": "Design, engineering, cloud deployment, and post-launch support coordinated through one shared customer portal.",
          "title": "Single Unified Partner",
          "icon": "support_agent"
        }
      ],
      "hero": {
        "eyebrow": "Digital Solutions & Technology Partner",
        "title": "Building Ideas. Creating Digital Solutions.",
        "primary_cta_label": "Start a Project",
        "secondary_cta_label": "Explore Services",
        "primary_cta_href": "/contact",
        "subtitle": "We design, engineer, and scale web platforms, mobile applications, cloud architectures, and custom business software tailored to ambitious teams.",
        "metrics": [
          {
            "value": "End-to-End",
            "label": "Core Workflow"
          },
          {
            "label": "Architecture",
            "value": "API-First"
          },
          {
            "value": "RBAC + JWT",
            "label": "Security"
          },
          {
            "label": "Billing",
            "value": "Cashfree PG"
          }
        ],
        "secondary_cta_href": "/services"
      },
      "faqs": [
        {
          "answer": "After reviewing your enquiry we issue an itemized quotation. Once you approve it and pay the advance via Cashfree, your project and milestone tracker activate automatically in the Customer Portal.",
          "question": "How does payment and project kickoff work?"
        },
        {
          "question": "Can we track progress and download invoices online?",
          "answer": "Yes. Every customer gets an isolated portal showing project timelines, milestones, customer-visible tasks, private documents, payment history, and downloadable PDF invoices."
        },
        {
          "answer": "Yes. Alongside standard packages, we prepare custom quotations with flexible advance percentages, line items, discounts, GST calculation, and milestone schedules.",
          "question": "Do you support custom project pricing and milestones?"
        },
        {
          "question": "Can we request changes or raise support issues after launch?",
          "answer": "Yes. Use the built-in Support Tickets module in your portal to raise requests, attach context, and track replies and resolution status."
        }
      ]
    },
    "about_content": {
      "headline": "Engineering dependable digital products for growing businesses.",
      "mission": "Partner closely with founders and teams to transform business ideas into scalable, maintainable, and measurable digital solutions.",
      "story": "HY Solution was built with a straightforward goal: help founders, growing companies, and teams turn ambitious ideas into reliable, scalable digital platforms without fragmented vendors or opaque delivery.",
      "vision": "To be the trusted long-term technology partner behind high-impact products across India and globally.",
      "values": [
        {
          "title": "Reliability First",
          "description": "Predictable engineering standards, clear documentation, and honest timelines.",
          "icon": "verified"
        },
        {
          "icon": "visibility",
          "title": "Total Transparency",
          "description": "Every milestone, quotation, invoice, and task is tracked inside a shared portal."
        },
        {
          "title": "Built to Scale",
          "icon": "trending_up",
          "description": "Clean modular APIs and design systems ready for your next stage of growth."
        }
      ],
      "leadership": []
    },
    "footer_content": {
      "quick_links": [
        {
          "label": "About Us",
          "href": "/about"
        },
        {
          "label": "Services",
          "href": "/services"
        },
        {
          "label": "Portfolio",
          "href": "/portfolio"
        },
        {
          "href": "/pricing",
          "label": "Pricing"
        },
        {
          "label": "Blog",
          "href": "/blog"
        },
        {
          "label": "Contact",
          "href": "/contact"
        }
      ],
      "copyright_text": "HY Solution. All rights reserved.",
      "summary": "Digital Solutions and Technology Partner helping businesses plan, build, launch, and operate modern software."
    }
  },
  "services": [
    {
      "id": "6b27792b7618787dac7d0ffe",
      "slug": "custom-web-applications",
      "title": "Custom Web Application Engineering",
      "category": "Web Engineering",
      "short_description": "Full-stack React, TypeScript, Next.js, and FastAPI web platforms engineered for speed, security, and maintainability.",
      "icon": "web",
      "currency": "INR",
      "is_active": true,
      "is_featured": true,
      "order": 1,
      "full_description": "",
      "features": [],
      "deliverables": [],
      "tech_stack": [],
      "timeline_estimate": "",
      "cover_image_url": ""
    },
    {
      "id": "6b27792b7618787dac7d0fff",
      "slug": "ui-ux-design-systems",
      "title": "UI/UX Design Systems",
      "category": "Design",
      "short_description": "Research-backed user flows, accessible Material 3 interfaces, and reusable component libraries.",
      "icon": "palette",
      "currency": "INR",
      "is_active": true,
      "is_featured": true,
      "order": 3,
      "full_description": "",
      "features": [],
      "deliverables": [],
      "tech_stack": [],
      "timeline_estimate": "",
      "cover_image_url": ""
    },
    {
      "id": "6b27792b7618787dac7d1000",
      "slug": "cloud-apis-and-payments",
      "title": "Cloud, APIs & Payment Integration",
      "category": "Cloud & APIs",
      "short_description": "Hardened backend services, third-party integrations, Cashfree/Razorpay payment flows, and cloud infrastructure.",
      "icon": "cloud_done",
      "currency": "INR",
      "is_active": true,
      "is_featured": true,
      "order": 4,
      "full_description": "",
      "features": [],
      "deliverables": [],
      "tech_stack": [],
      "timeline_estimate": "",
      "cover_image_url": ""
    },
    {
      "id": "6b27792c7618787dac7d1001",
      "slug": "business-automation-portals",
      "title": "Business Automation & Portals",
      "category": "Automation",
      "short_description": "Tailored CRM, client portal, billing, approval, and operations dashboards built around your exact workflow.",
      "icon": "hub",
      "currency": "INR",
      "is_active": true,
      "is_featured": false,
      "order": 5,
      "full_description": "",
      "features": [],
      "deliverables": [],
      "tech_stack": [],
      "timeline_estimate": "",
      "cover_image_url": ""
    },
    {
      "id": "6b27792c7618787dac7d1002",
      "slug": "maintenance-security-scaling",
      "title": "Maintenance, Security & Scaling",
      "category": "Support",
      "short_description": "Ongoing performance optimization, security audits, dependency updates, and SLA-backed technical support.",
      "icon": "verified_user",
      "currency": "INR",
      "is_active": true,
      "is_featured": false,
      "order": 6,
      "full_description": "",
      "features": [],
      "deliverables": [],
      "tech_stack": [],
      "timeline_estimate": "",
      "cover_image_url": ""
    }
  ],
  "packages": [],
  "portfolio": [],
  "testimonials": [],
  "blogs": []
} satisfies SiteBundle;
