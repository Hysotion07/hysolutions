# HY Solution 2.0 — Complete Business Platform

> **Positioning:** Digital Solutions and Technology Partner  
> **Tagline:** *Building Ideas. Creating Digital Solutions.*  
> **Website:** https://hysolutions.co.in  
> **Support Email:** support@hysolutions.co.in

A full-stack, production-ready digital services business platform built with **React 19 + TypeScript + Vite** (Google Material 3 design system with Indigo, Violet, and Blue tonal palettes, Roboto typography, Material Symbols Rounded, and light/dark themes), **FastAPI** (versioned `/api/v1/` modular REST API), and **Google Cloud Firestore** (with optional MongoDB Atlas mode).

---

## Architecture Overview

```
c:\HY_Solutions\
├── backend/
│   ├── app/
│   │   ├── core/          # Settings, JWT/bcrypt security, RBAC permissions, rate limiting, error handlers
│   │   ├── db/            # Motor async MongoDB connection, indexes, safe ObjectId utils, defaults bootstrap
│   │   ├── schemas/       # Pydantic v2 validation schemas
│   │   ├── services/      # Cashfree PG client, HMAC webhook verifier, ReportLab PDF invoices, storage, audit, email
│   │   ├── routers/       # Modular /api/v1/ routers (auth, users/rbac, catalog/cms, enquiries, quotations, projects, docs, payments/invoices, support/notifications, analytics/audit)
│   │   └── main.py        # FastAPI app factory, lifespan, CORS, security headers
│   ├── scripts/seed.py    # Idempotent bootstrap (Super Admin from env vars + optional starter editable content)
│   ├── tests/             # End-to-end pytest suite covering RBAC, isolation, Cashfree webhooks, PDFs, files
│   ├── requirements.txt
│   ├── requirements-dev.txt
│   ├── runtime.txt
│   └── .env.example
├── frontend/
│   ├── public/            # _redirects, robots.txt, baseline sitemap.xml
│   ├── src/
│   │   ├── styles/        # Material 3 design tokens (light/dark), global, components, layouts
│   │   ├── context/       # Theme, Toast, Auth (auto token refresh), Site CMS bundle
│   │   ├── lib/           # Typed API client, protected file downloads, formatters
│   │   ├── components/    # Icon, SeoHead, Modal, States, PublicLayout, DashboardLayout, NotificationsView
│   │   └── pages/         # Public site, Auth, Admin Dashboard (23 modules), Customer Portal
│   ├── package.json
│   ├── vite.config.ts
│   └── .env.example
├── netlify.toml
├── render.yaml
└── README.md
```

---

## End-to-End Business Workflow

`Customer Enquiry → Admin Review → Itemized Quotation → Customer Approval → Cashfree Advance Payment (server-side order + HMAC-verified webhook) → Auto-Created Project & Milestones → Task Assignment → Progress & Private Documents → Final Payment → Auto-Generated PDF Invoice → Delivery & Support Tickets`

---

## Role-Based Access Control (RBAC)

All permissions are **backend-enforced** via JWT + MongoDB role lookup:
- `super_admin` — Full wildcard (`*`) access across all 23 modules
- `manager` — Operations, enquiries, quotations, projects, tasks, CMS, portfolio, blog, testimonials, support
- `finance_admin` — Payments, Cashfree refunds, invoices, financial reconciliation
- `project_manager` — Projects, milestones, tasks, documents, tickets
- `support_staff` — Support tickets, enquiries intake, project lookups
- `customer` — Strictly isolated to their own enquiries, quotations, projects, documents, payments, invoices, tickets, and notifications

---

## Local Development Setup

### 1. Backend (FastAPI + MongoDB)

```powershell
cd c:\HY_Solutions\backend
copy .env.example .env
# Edit .env with your MONGODB_URI and strong JWT_SECRET_KEY (>= 32 chars)
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
# Optional bootstrap (creates Super Admin from env vars + editable starter services/packages/content):
$env:SEED_ADMIN_EMAIL="support@hysolutions.co.in"
$env:SEED_ADMIN_PASSWORD="ChangeMeStrong123!"
.\.venv\Scripts\python.exe scripts\seed.py --with-starter-content
# Run dev server:
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```

Interactive OpenAPI docs: `http://localhost:8000/api/v1/docs`  
Health check: `http://localhost:8000/api/v1/health`

### 2. Frontend (React + Vite)

```powershell
cd c:\HY_Solutions\frontend
copy .env.example .env
npm.cmd install
npm.cmd run dev
```

Vite automatically proxies `/api`, `/sitemap.xml`, and `/robots.txt` to `http://127.0.0.1:8000` during local development.

---

## Running Automated Tests

### Backend Tests (pytest + mongomock-motor)
```powershell
cd c:\HY_Solutions\backend
.\.venv\Scripts\pytest.exe -v
```

### Frontend Typecheck & Production Build
```powershell
cd c:\HY_Solutions\frontend
npm.cmd run build
```

---

## Cashfree Payment Gateway Configuration

1. Obtain your **App ID** and **Secret Key** from the Cashfree Merchant Dashboard (Sandbox first, then Production).
2. Set in **backend environment variables only** (never in frontend):
   - `CASHFREE_ENV=sandbox` (or `production`)
   - `CASHFREE_APP_ID=...`
   - `CASHFREE_SECRET_KEY=...`
   - `CASHFREE_WEBHOOK_SECRET=...` (optional; falls back to `CASHFREE_SECRET_KEY` per Cashfree signing spec)
3. Configure the Webhook URL in Cashfree Dashboard:
   `https://<your-render-backend>.onrender.com/api/v1/webhooks/cashfree`
   Enable events: `PAYMENT_SUCCESS_WEBHOOK`, `PAYMENT_FAILED_WEBHOOK`, `PAYMENT_USER_DROPPED_WEBHOOK`, `REFUND_STATUS_WEBHOOK`.
4. All orders are created server-side, payments are verified directly against Cashfree PG APIs (`POST /api/v1/payments/{id}/verify`), and webhooks verify `base64(HMAC-SHA256(timestamp + raw_body, secret))` with idempotency tracking in `webhook_events`.

---

## Production Deployment

### Backend → Render
- Deploy using `render.yaml` (or create a Web Service with Root Directory `backend`, Build `pip install -r requirements.txt`, Start `uvicorn app.main:app --host 0.0.0.0 --port $PORT`).
- Supply secrets (`MONGODB_URI`, `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `SMTP_*` or `RESEND_API_KEY`, `BACKEND_PUBLIC_URL`).
- Note on persistent file storage: Render ephemeral disks reset on redeploy; configure external object storage (e.g., S3/R2) or a Render Persistent Disk mounted to `PRIVATE_UPLOAD_DIR` and `PUBLIC_UPLOAD_DIR` for production uploads.

### Frontend → Netlify
- Connect your GitHub repo — `netlify.toml` sets `base = "frontend"`, `command = "npm run build"`, `publish = "dist"`, security headers, and SPA redirects.
- Set Netlify env vars:
  - `VITE_API_BASE_URL=https://<your-render-backend>.onrender.com`
  - `VITE_SITE_URL=https://hysolutions.co.in`

### Database → MongoDB Atlas
- Create a cluster and Atlas user with read/write access to `hy_solution`.
- Copy the `mongodb+srv://...` connection string into Render's `MONGODB_URI`.
- Indexes and default RBAC roles/configuration initialize idempotently on API startup.

---

## Environment Variables Reference

### Backend (`backend/.env.example`)
| Variable | Purpose |
| --- | --- |
| `APP_ENV` | `development` / `staging` / `production` / `test` |
| `JWT_SECRET_KEY` | Strong secret (>= 32 chars; required in production) |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins |
| `MONGODB_URI` | MongoDB Atlas connection URI |
| `MONGODB_DB_NAME` | Database name (default `hy_solution`) |
| `PUBLIC_SITE_URL` | Frontend canonical URL (e.g., `https://hysolutions.co.in`) |
| `BACKEND_PUBLIC_URL` | Public backend URL for Cashfree webhook `notify_url` |
| `CASHFREE_ENV` | `sandbox` or `production` |
| `CASHFREE_APP_ID` | Cashfree Client/App ID |
| `CASHFREE_SECRET_KEY` | Cashfree Secret Key (server-side only!) |
| `CASHFREE_WEBHOOK_SECRET` | Optional override secret for HMAC webhook verification |
| `EMAIL_PROVIDER` | `console`, `smtp`, or `resend` |
| `SMTP_*` / `RESEND_API_KEY` | Credentials for chosen email provider |
| `PRIVATE_UPLOAD_DIR` / `PUBLIC_UPLOAD_DIR` | Upload storage paths |

### Frontend (`frontend/.env.example`)
| Variable | Purpose |
| --- | --- |
| `VITE_API_BASE_URL` | Render backend URL (blank in local dev to use Vite proxy) |
| `VITE_SITE_URL` | Canonical public URL (`https://hysolutions.co.in`) |
# hysolutions
