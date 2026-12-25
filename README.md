# HY Solutions 2.1 — Developer & Maintenance Guide

**Building Ideas. Creating Digital Solutions.**
Digital solutions and technology partner based in India.

- Production website: https://hysolutions.co.in
- Production API: https://api.hysolutions.co.in/api/v1
- Repository: https://github.com/Hysotion07/hysolutions
- Support: support@hysolutions.co.in
- Development/design previews are read-only unless explicitly configured against staging; never use them for live payments or account testing.

> This guide describes the v2.1 source and tested local build. The private preview is not the production deployment. Read the release checklist below before updating the live domain. Preserve the existing production database, secrets, and payment/email configuration. Do not commit `.env` or service account keys.

## 1. Technology and architecture

| Layer | Technology | Responsibility |
|---|---|---|
| Public website | React 19, TypeScript, Vite, React Router | Marketing, services, pricing, portfolio, blog and enquiry |
| Staff + customer app | React, lazy-loaded routes | Role-based back office and customer workspace |
| API | Python 3.12, FastAPI, Pydantic | Authentication, authorization, project workflow, CMS, payments, email |
| Data | Google Cloud Firestore (primary); optional MongoDB Atlas | Users, projects, quotations, settings, CMS and workflow records |
| Payments | Cashfree | Server-created orders, payment verification, webhook processing |
| Email | Resend, SMTP or console | Verification, password reset, welcome, follow-ups and campaigns |
| Hosting | Netlify (frontend), Render (backend) | HTTPS, static delivery, API service |

```
Visitor / Customer / Staff
        │
        ▼
Netlify  [React/Vite]
  Public pages ──► public marketing snapshot + background CMS request
  /login ────────► FastAPI authentication / session validation
  /portal/* ─────► authenticated customer pages
  /admin/* ──────► validated staff session + module permissions
        │ HTTPS JSON, /api/v1/*
        ▼
Render   [FastAPI]
  Auth + RBAC + validation + workflow + audit
        │
        ├──► Firestore (primary; optional MongoDB)
        ├──► Cashfree (orders, verification and signed webhooks)
        └──► Resend / SMTP (transactional and consent-based email)
```

### Repository map

```
HY_Solutions/
├── frontend/
│   ├── src/App.tsx                     # Public route table and access gates
│   ├── src/routes/AdminRoutes.tsx       # Staff-only lazy-loaded route modules
│   ├── src/routes/PortalRoutes.tsx      # Customer route modules
│   ├── src/pages/public/               # Home, About, Services, Pricing, Portfolio, Blog, Contact, Legal
│   ├── src/pages/auth/                 # Sign-in, registration, email verification, reset
│   ├── src/pages/admin/                # Staff dashboard and management modules
│   ├── src/pages/portal/               # Customer projects, billing, support, account
│   ├── src/context/                    # Auth, Site/CMS, Theme, Toast
│   ├── src/data/publicFallback.ts      # Baked-in public marketing snapshot, never price/payment source
│   ├── src/data/availableIcons.ts      # Names supported by self-hosted icon font subset
│   ├── src/components/                 # Layout, navigation, avatar, reusable UI, SEO
│   ├── src/lib/                        # API client, tokens, formatters, optional Firebase analytics
│   ├── src/styles/                     # Design tokens, layout, component/global CSS
│   ├── public/                         # Original logos, generated assets, license, discovery files
│   ├── optimized-assets.json          # Base64 source + SHA-256 for three generated optimized assets
│   ├── scripts/materialize-static-assets.mjs # Verifies and recreates optimized assets before dev/build
│   ├── scripts/check-public-build.mjs  # Asserts public JS budget and no dashboard preload
│   ├── scripts/refresh-public-fallback.mjs # Safe snapshot regeneration
│   ├── .env.example                    # Frontend variable names (VITE_* are public)
│   └── package.json
├── backend/
│   ├── app/main.py                     # FastAPI startup, CORS, routes and security headers
│   ├── app/core/                       # Config, JWT, RBAC, rate limiting, error handling
│   ├── app/db/                         # Firestore adapter, optional MongoDB, indexes/bootstrap
│   ├── app/routers/                    # Versioned public, auth, staff and customer REST API routes
│   ├── app/schemas/                    # Validated request/data shapes
│   ├── app/services/                   # Payments, email, invoices, uploads, audit, workflow
│   ├── app/templates/emails/           # Transactional and marketing HTML
│   ├── scripts/seed.py                 # Optional development bootstrap and starter content
│   ├── scripts/email_scheduler.py      # Email job processing utilities
│   ├── tests/                          # Mocked DB and integration/regression tests
│   ├── .env.example                    # Backend config keys and placeholders
│   └── requirements*.txt
├── netlify.toml                        # Frontend build, API proxy, SPA rewrites and headers
├── render.yaml                         # Backend Blueprint; review before applying to an existing service
├── firestore.rules / firestore.indexes.json
├── start-dev.ps1                       # Windows launch helper for safe development configuration
├── CHANGED_FILES.txt                   # Release changes relative to supplied v2.0 archive
└── HY_2_1_UPDATE.md                    # v2.1 release details and validation record
```

## 2. Exactly what changed and how it works

| Change | Where | Behavior and reason |
|---|---|---|
| Instant public marketing content | `SiteContext.tsx`, `publicFallback.ts`, `HomePage.tsx`, `AboutPage.tsx`, `ServicesPages.tsx` | Render the bundled published marketing content immediately. Fetch `/api/v1/public/site-bundle` in the background, deduplicate overlapping requests, enforce a 20-second timeout and replace fallback with fresh CMS data. If refresh fails, existing marketing content remains, with a stale-information notice. Prices, payments and live availability are not decided by the fallback. |
| Separate admin/customer bundles | `App.tsx`, `routes/AdminRoutes.tsx`, `routes/PortalRoutes.tsx` | `React.lazy` imports route code only after it is needed. The staff gate checks the authenticated session before rendering the admin module. Dashboard charts and payment code are not preloaded for public visitors. Public page chunks load on navigation; optional Firebase analytics is deferred. |
| Hide and protect administrative routes | `App.tsx`, `NotFoundPage.tsx`, `States.tsx`, `SeoHead.tsx`, `netlify.toml`, `robots.txt` | Anonymous visitors and non-staff who visit `/admin/*` receive a generic not-found screen. Staff sign in through `/login`, then the server's role and permission checks continue per API/module. No admin menu instructions in public copy; private paths aren't advertised in crawler files. Netlify config adds `X-Robots-Tag: noindex, nofollow, noarchive` and `Cache-Control: no-store` for private/account paths. |
| UI improvements | `layouts.css`, `global.css`, `PublicLayout.tsx`, public page components | Clearer homepage hierarchy, polished workflow card, responsive spacing, updated service descriptions and client-facing empty states. Retains the brand, existing light/dark theme, mobile navigation and genuine business content. |
| Smaller assets and font scope | `public/*.webp`, `data/availableIcons.ts`, `Icon.tsx`, `public/fonts/` | Header and footer use optimized responsive WebP assets; original PNGs remain for social previews. A local ~22 KB subset of Material Symbols Rounded replaces the external icon stylesheet. An unknown icon name displays a generic apps icon instead of overlapping text. Inter uses system fallbacks. The three optimized files are reproducibly generated by the pre-build script from `optimized-assets.json`; SHA-256 checks prevent accidental changes. |
| Faster public API aggregation | `backend/app/routers/catalog.py` | Six independent reads (CMS, services, packages, portfolio, testimonials and blogs) run concurrently via `asyncio.gather`. Existing active/published filters stay in place; unknown CMS keys are excluded. No schema change is required. |
| Reduced development setup friction | `start-dev.ps1`, `scripts/refresh-public-fallback.mjs`, this README | Windows startup works relative to the current checkout rather than a hard-coded folder. Local startup checks sandbox/console settings; the snapshot script uses only the public endpoint and excludes pricing and private records. |

**Measured and tested:** The live v2.0 frontend initially transferred about 1.05 MB of decoded JavaScript across its entry/preloaded chunks. The local v2.1 production build starts at 331,416 decoded bytes across two initial JS chunks (about 68% less). This is a bundle-size measurement, not a claim that the live website loads 68% faster. A warmed public-bundle request took 1.46–2.60 seconds in three cloud checks. Mobile network and production Core Web Vitals remain to be measured after release.

### The public-page loading sequence

1. Netlify sends the application HTML, stylesheet and public JS entry. The home route and marketing snapshot are immediately available in React.
2. The layout, hero, service previews, navigation and footer render without waiting for the API.
3. `SiteProvider` asynchronously requests the live public bundle while the visitor can navigate and read.
4. FastAPI concurrently reads allowed CMS sections and published catalog collections from Firestore (or configured MongoDB).
5. A valid response replaces the snapshot. Prices and mutable catalog values are authoritative only after the live result. If the API cannot be reached, the site displays last available marketing information and a notice; the live catalogue, sign-in, or other transactional features can still require the backend.

### Authentication and admin access sequence

1. Staff and customers use the same normal sign-in screen (`/login`). The backend validates credentials and issues access/refresh tokens with an associated user record and role permissions.
2. `AuthContext` verifies an existing session via `/api/v1/auth/me` and the API client refreshes tokens when applicable. Session claims are not accepted as proof of staff access without a server-validated user.
3. An authenticated staff user can load `/admin/*`; the detailed admin route module is not mounted for anonymous visitors or customers. Staff-only subroutes then check individual module permissions.
4. The **FastAPI backend remains the real security boundary**, using `get_current_user`, `require_staff`, `require_permission` and customer ownership checks. A browser route, hidden menu, noindex tag or JS chunk is not an authorization control. A determined user may see publicly distributed asset paths. If a separate network-private admin is required, add an authenticated gateway/private host; do not simply rename a route.
5. Preserve `noindex` metadata and no-store/header rules for private paths. An SPA can return HTTP 200 for a client-rendered 404 screen; test real headers and database/API denial in staging.

### Business operations sequence

`Customer enquiry → Staff review → Itemized quotation → Customer approval → Cashfree advance payment → verified payment/webhook → project and milestones → tasks/documents → final payment → PDF invoices → delivery/support`.

- Cashfree orders are created and verified by the server. Webhooks use timestamp + raw payload HMAC verification, plus idempotency handling. Never trust a client-side amount or success message alone.
- Resend/SMTP handles transactional email and consent-based campaigns. The registration path intentionally sends verification first; the welcome is designed to send only after successful email verification. The current welcome service can schedule a consented day-1/day-2 follow-up sequence automatically (see `services/email_automation.py`, `schedule_followups`). The intended business rule for admin-on-demand marketing is separate: do not send promotions merely because an account is created. If follow-ups must be administrator-triggered only, explicitly revise and test that scheduling behavior before release; v2.1 has not changed email scheduling. Do not increase worker count until scheduling has a single-run or distributed-lock design.
- Firestore uses backend service credentials. Do not expose a service account JSON or modify security rules casually. Changes to schema, indexes or permissions require isolated tests and a release plan.

## 3. Start the project locally (Windows / Antigravity)

Prerequisites: Node.js 22 (frontend `.nvmrc`), Python 3.12 (backend `runtime.txt`), Git, and a **separate development database**. Open the checkout folder in Antigravity. Start in a new branch, never overwrite an existing worktree or production configuration.

### A. Backend setup (PowerShell)

From the repository root:

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Edit `backend/.env` locally (never share it). For development use `APP_ENV=development`, `CASHFREE_ENV=sandbox`, `EMAIL_PROVIDER=console`, `ENABLE_API_DOCS=true`, `ENABLE_EMAIL_SCHEDULER_LOOP=false`, and a new development-only JWT key. Set `PUBLIC_SITE_URL=http://localhost:5173`, `BACKEND_PUBLIC_URL=http://127.0.0.1:8000`, and local CORS origins. Choose either:

- `DATABASE_BACKEND=firestore`: use a separate development Firebase project and its own authorized service credentials. Do not use the production Firebase project or production service-account file for local tests. Set the dev project ID and storage bucket, and credential location via `FIREBASE_CREDENTIALS_PATH` (or secret-managed JSON).
- `DATABASE_BACKEND=mongodb`: use an isolated local MongoDB or separate staging database and a unique database name.

To create starter content for a new **empty development database** only, set a unique test admin email/password via local environment variables and run `python scripts/seed.py --with-starter-content` using the venv. Never run that against production unless deliberately performing an approved bootstrap. No default production password is provided here.

Start the API:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Check `http://127.0.0.1:8000/api/v1/health`. Docs: `http://127.0.0.1:8000/api/v1/docs` only when `ENABLE_API_DOCS=true`.

### B. Frontend setup (second terminal)

From the project root:

```powershell
cd frontend
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm.cmd ci
npm.cmd run dev
```

Use a blank `VITE_API_BASE_URL` in local development (the Vite proxy forwards `/api` to local port 8000), and `VITE_SITE_URL=http://localhost:5173`. Open **http://localhost:5173**. All `VITE_*` values ship to the browser: never put a secret in them.

Once both environments are configured, `./start-dev.ps1` starts both in separate PowerShell windows from any project location. It refuses the common unsafe local production settings but cannot guarantee a database is non-production; verify the connection separately. The preview link above is a read-only visual reference, not a substitute for the local backend.

## 4. How to make future changes

### Find the right file first

| Want to change… | Change this… | What to verify |
|---|---|---|
| Hero, service CTA, landing sections | `frontend/src/pages/public/HomePage.tsx`, live CMS Home Content | Desktop/mobile, actual CTA destination, live CMS refresh and fallback |
| Brand palette, light/dark mode, typography | `frontend/src/styles/tokens.css`, `global.css`, `layouts.css` | Readability, dark theme, keyboard focus, 390px mobile width |
| Header/footer/navigation | `frontend/src/components/layout/PublicLayout.tsx` | Public links, drawer, authorized-only account menus, no admin links to visitors |
| Service cards, pricing display | `ServicesPages.tsx`, `PricingPage.tsx`, CMS Services/Packages | No stale authoritative pricing; quotation totals verified server-side |
| Portfolio and blog | corresponding `frontend/src/pages/public/` modules and published CMS records | Only publish real work/approved content, no fake testimonials or case studies |
| Staff dashboard / new admin page | `frontend/src/pages/admin/`, `routes/AdminRoutes.tsx` | Add staff gate, permission, route, navigation and matching backend enforcement |
| Customer account and dashboard | `frontend/src/pages/portal/`, `routes/PortalRoutes.tsx` | Session validation, per-customer ownership and staff permissions where applicable |
| API endpoint / data schema | `backend/app/routers/`, `app/schemas/`, `app/services/` | Add Pydantic validation, tests, permission/ownership checks, compatible database change |
| Email template | `backend/app/templates/emails/` and `services/email_templates.py` | Console/sandbox first; render in email clients, prevent duplicate delivery, preserve consent/unsubscribe |
| Cashfree workflow | `backend/app/routers/payments.py`, `app/services/cashfree.py` | Sandbox, signature verification, idempotency, server-side amount, refund permission |
| SEO & route discovery | `SeoHead.tsx`, `public/sitemap.xml`, `backend/app/routers/health.py`, `netlify.toml` | Public canonicals, noindex for private screens, no private sitemap entries |
| New icon | `Icon.tsx`, `data/availableIcons.ts`, `public/fonts/` | Existing subset names render; new names need a regenerated Google Material Symbols Rounded subset and included license. Update the Base64 + SHA-256 entry in `optimized-assets.json`. |

### When CMS content changes

Live edits from approved staff normally appear when `SiteProvider` refreshes the public bundle; no frontend source change is required. For new releases, update the static fallback so slow/offline first visits reflect the latest approved public marketing information:

```powershell
cd frontend
node scripts/refresh-public-fallback.mjs --check
node scripts/refresh-public-fallback.mjs
npm.cmd run build
node scripts/check-public-build.mjs
```

The script defaults to the public production API. Use `--api-base http://127.0.0.1:8000` to use a local backend; `--input <public-bundle.json>` checks an offline public response. Review the generated `src/data/publicFallback.ts` diff. Never copy financial settings, payment information, customer records or unpublished content into the fallback. Avoid copying dynamic prices there.

### Updating optimized static assets

Keep the original brand PNGs and font license. When replacing the responsive WebP logos or the Material Symbols font subset, regenerate the matching entries in `frontend/optimized-assets.json` from the approved binary files (Base64 of the exact bytes and lowercase SHA-256). For example, use Node `Buffer.from(bytes).toString('base64')` and `createHash('sha256').update(bytes).digest('hex')`; never encode secrets. `npm run dev` and `npm run build` then verify and recreate the three assets automatically. Generated binary files are ignored by Git.

### Adding a staff-only feature

1. Define the REST operation, input validation and least privilege permission in FastAPI. Protect both read and write endpoints; verify customer ownership if applicable. Define or reuse a permission key in `app/core/permissions.py`.
2. Add a frontend page under `pages/admin/`, mount it under `AdminRoutes.tsx`, and wrap the route with `ProtectedRoute requireStaff permission="module:read"` (or `:write`). Update navigation with the same permission.
3. Do not import the page into the public entry, add a public admin URL or put sensitive data in static assets. Keep the entire route group lazy-loaded.
4. Add tests for anonymous, customer, wrong staff role and authorized staff. Confirm backend rejects unauthorized direct API calls even if someone bypasses the UI.

### Recommended Git workflow for Antigravity

```powershell
git switch main
git pull --ff-only
git switch -c feature/describe-change
# edit and test locally; inspect and stage only intended files
git status --short
git diff
# after checking no secrets or unrelated modifications:
git add <reviewed-file-paths>
git commit -m "Describe verified change"
git push -u origin feature/describe-change
```

Open a pull request; review diff, frontend preview and backend staging tests. Merge only after approval. Never force-push shared `main`, change DNS unexpectedly, or commit `.env`, tokens, Firebase service accounts, `node_modules`, venvs or private uploads. Keep a previous successful deployment and Git SHA for rollback.

## 5. Test and release checklist

### Required automated checks

Frontend from `frontend/`: `npm.cmd ci`, `npm.cmd run typecheck`, `npm.cmd run build`, `node scripts/check-public-build.mjs`. The latter fails if the initial JS exceeds 400 KB decoded or private/dashboard assets are preloaded. Keep new modules lazy to preserve the budget.

Backend from `backend/`: `.\.venv\Scripts\python.exe -m pytest -q` after installing requirements-dev. Unit/integration fixtures use a mocked database, sandbox payment settings and console email. The v2.1 local release passed **15 backend tests**, TypeScript/build, and five browser smoke checks (including homepage before a deliberately delayed API, anonymous/customer admin denial, mocked staff access and no 390px overflow). Real account and payment/email integrations were not tested against production.

### Stage 1 — private visual review

Review desktop and mobile layouts, use the navigation, open nested routes directly, and simulate a delayed public API. The private design preview deliberately disables live sign-in, submissions and payments. Record any requested revisions before production work.

### Stage 2 — manual integrated staging checks (not run against live services)

- Home, About, Services, Pricing, Portfolio, Blog and Contact load on slow mobile and desktop; test API returning slowly, errors, and normal content refresh.
- Login, register, email verification and password reset using a dedicated staging inbox: sign up → verification email → successful verification → exactly one welcome email. Retrying/repeating verification must not duplicate welcome delivery. Use the Resend log and controlled inbox. Separately test a permitted staff-triggered follow-up/promotion with opt-in/out, and verify whether automatic follow-ups match the desired admin-only policy. These live-provider checks were not run in the read-only preview.
- Check anonymous, customer and staff behavior on direct `/admin/*` URLs and API denial for unauthorized users; the generic UI 404 is not a backend authorization test.
- Enquiry → quote → sandbox advance payment → project → milestone → invoice → support; verify no duplicate webhook/job handling.
- Verify SEO metadata, sitemap and noindex headers (`curl -I https://<staging-domain>/admin/users`), with real Netlify deployment (local config alone does not prove live header behavior).
- Measure mobile Largest Contentful Paint (LCP ≤ 2.5 s), Interaction to Next Paint (INP ≤ 200 ms), Cumulative Layout Shift (CLS ≤ 0.1) using PageSpeed Insights and field data when available. Compare with the previous deployment; do not equate reduced JavaScript bytes with a measured load-time gain.

### Deploy to existing services

Use the existing repository and hosting configuration; avoid creating duplicate infrastructure. Maintain separate staging credentials and database. A branch deployment/PR is for approval before production merge if hosts auto-deploy `main`.

**Render (API):** root `backend`, build `pip install -r requirements.txt`, start `uvicorn app.main:app --host 0.0.0.0 --port $PORT`, health `/api/v1/health`. Preserve existing secret values and IDs (do not regenerate JWT or cron secret accidentally), confirm `APP_ENV=production`, `ENABLE_API_DOCS=false`, exact CORS origins, Firebase credentials, payment/email configuration. Render ephemeral disks are not durable; use configured persistent storage for production private uploads and PDF invoices.

**Netlify (frontend):** `netlify.toml` uses `frontend` base, `npm run build`, `dist` publish, versioned asset caching and SPA redirects. Set `VITE_API_BASE_URL=https://api.hysolutions.co.in` and `VITE_SITE_URL=https://hysolutions.co.in`. Ensure the Netlify site and Render API track the intended branch. Browser route fallbacks are not a substitute for real RBAC.

**Rollout order:** only proceed after the owner approves production publication. Record the current known-good frontend deployment ID, API deployment and Git SHA, plus current auto-deployment behavior. Preview build and staging backend first; ensure compatibility with current API and data; then deploy backend and frontend in the normal controlled release sequence. After publishing, check `/api/v1/health`, the public bundle, all public routes, actual private headers, login/role checks, and production logs. If a build fails before publishing, keep the existing live deploy. If a published release fails, revert the offending commit and let CI redeploy the known-good code. A frontend or API rollback does not restore database state; plan and back up data changes separately. Do not run seed or migrations against production merely as part of a UI update.

## 6. Configuration reference (no secret values)

| Backend variable | Purpose |
|---|---|
| `APP_ENV`, `ENABLE_API_DOCS` | Environment and OpenAPI access (disabled in production) |
| `JWT_SECRET_KEY`, `ACCESS_TOKEN_EXPIRE_MINUTES`, `REFRESH_TOKEN_EXPIRE_DAYS` | Session configuration; keep JWT secret stable and private |
| `PUBLIC_SITE_URL`, `BACKEND_PUBLIC_URL`, `CORS_ORIGINS` | Public URLs, webhook redirects and approved frontend origins |
| `DATABASE_BACKEND` | `firestore` or `mongodb` |
| `FIREBASE_PROJECT_ID`, `FIREBASE_DATABASE_ID`, `FIREBASE_STORAGE_BUCKET` | Firestore project and file storage |
| `FIREBASE_CREDENTIALS_PATH` / `FIREBASE_CREDENTIALS_JSON` | Authorized service credential; **server only** |
| `MONGODB_URI`, `MONGODB_DB_NAME` | Optional MongoDB deployment |
| `PRIVATE_UPLOAD_DIR`, `PUBLIC_UPLOAD_DIR`, `MAX_UPLOAD_SIZE_MB` | Upload storage and size limit |
| `CASHFREE_ENV`, `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_WEBHOOK_SECRET` | Payment settings (sandbox in development, server-side keys only) |
| `EMAIL_PROVIDER`, `EMAIL_FROM`, `WELCOME_EMAIL_FROM`, `EMAIL_MARKETING_FROM`, `SMTP_*` / `RESEND_API_KEY` | Choose console, SMTP or Resend; configure sender and secrets |
| `RESEND_WEBHOOK_SECRET`, `RESEND_AUDIENCE_ID`, `RESEND_TEMPLATE_*` | Webhook and template settings; preserve IDs and verify provider configuration |
| `EMAIL_CRON_SECRET`, `ENABLE_EMAIL_SCHEDULER_LOOP`, `EMAIL_SCHEDULER_INTERVAL_SECONDS` | Protected email job execution; avoid duplicate worker schedulers |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME` | Bootstrap only; create unique test accounts in development |

Frontend: `VITE_API_BASE_URL`, `VITE_SITE_URL`, optional `VITE_FIREBASE_*` analytics/web app configuration. Public values only; never put private credentials in `VITE_*`. The complete templates are `backend/.env.example` and `frontend/.env.example`.

Cashfree production webhook endpoint: `https://api.hysolutions.co.in/api/v1/webhooks/cashfree`. Configure the verified webhook secret in the provider and backend, then test using sandbox. Resend events route: `https://api.hysolutions.co.in/api/v1/webhooks/resend`; enable relevant events and use the correct webhook signing secret. Do not change the production webhook destination or secret during a frontend-only update.

## 7. Troubleshooting

| Symptom | Where to inspect | Next step |
|---|---|---|
| Main page shows loading / stale notice | Browser Network tab: bundle request + API health | Check Render logs, database access and response status; fallback is not the live API |
| Slow first load | Netlify deployed assets, JS check script, API latency | Ensure dashboard chunks are not preloaded. Compare after idle with warm request; confirm hosting plan before upgrading |
| Admin URL shows 404 | Sign in first via `/login`, confirm staff role and `auth/me` | Do not bypass guards or add a public admin menu; verify role and backend tokens |
| Customer API returns 403 | RBAC/ownership rules in backend | Check exact account and permission; never remove backend checks to make UI work |
| Local frontend cannot reach API | Vite proxy + local health endpoint | Start API before opening protected app features; leave local `VITE_API_BASE_URL` blank |
| Welcome email missing | Provider logs, verification status, sender and mailbox settings | Check the Resend message event and Zoho mailbox verification/MX separately; don't change live DNS without a current verified plan |
| Build fails | TypeScript output / lockfile / Node version | Use Node 22 and `npm ci`; fix first compiler error before deployment |
| Upload missing after redeploy | Render storage configuration | Confirm persistent/storage backend rather than ephemeral local filesystem |

## 8. Operational safety and source control

Environment files and Firebase service-account credentials must stay outside source control. If any active credential is exposed, rotate it at its provider and update only the appropriate server secret settings. Do not put actual keys or customer data in Git, README, AI prompts, preview builds or screenshots. Keep production deployments and test/staging environments separate.

Review `CHANGED_FILES.txt` and `HY_2_1_UPDATE.md` for release history. Update this README, the relevant tests and change manifest alongside future features so Antigravity or another developer can understand both what changed and why.
