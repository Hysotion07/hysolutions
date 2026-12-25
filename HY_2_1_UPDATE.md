# HY Solutions 2.1 — performance and private workspace update

This is an updated copy of the supplied HY_Solutions.zip project, not a deployed change. It keeps the existing React/Vite, FastAPI/Firebase, payment, email, customer and administrative workflows. It does not migrate your database or alter production credentials.

## What changed
- The home and about pages render from a small published marketing snapshot immediately, with live CMS data fetched in the background. Service introductions also remain usable while loading; real-time pricing stays authoritative through the live catalog. No payment amount is sourced from the snapshot.
- Public pages, customer portal and staff tools are separated into lazy-loaded route modules. Dashboard charts and payment SDKs no longer appear in the public entry preload. Optional Firebase analytics starts after the initial rendering path.
- `/admin/*` renders a generic not-found page for anonymous visitors and customers. Staff sign in through the existing `/login` and enter the existing administrative workspace. Per-module permissions and API RBAC remain in place. Browser routes and static assets are not a security barrier; the server still controls sensitive data. A true network-private admin would require a separately authenticated host or gateway.
- Netlify headers add `noindex` and `no-store` for private/account paths; private path names are not advertised in robots.txt or sitemap.xml. A SPA may still return an HTTP 200 shell for a client-rendered not-found route. Production OpenAPI documentation is disabled in the proposed Render configuration; it can be enabled in a controlled development environment.
- Customer-facing content no longer refers to internal admin menus and empty CMS setup. The homepage has updated typography, lighting, responsive spacing and workflow cards. Logos are served in smaller WebP versions; originals remain for sharing and touch icons. A small local Material Symbols Rounded font subset avoids dependence on the icon font CDN. Unknown future CMS icon names fall back to a generic apps icon; refresh the subset and `availableIcons.ts` when adding new icon names.
- Six independent public catalog reads run concurrently in the FastAPI endpoint, while preserving existing published content visibility filters and excluding unrelated CMS keys.

## Measured baseline and local build
- Live public bundle: three requests completed in 2.57 s, 1.46 s and 2.60 s (single cloud location, already-warm backend; not a cold-start or Core Web Vitals measurement).
- Existing live initial JavaScript: approximately 1.05 MB decoded, including a 407 KB charts chunk. Updated local initial JS: about 330 KB decoded; approximately 68% smaller, not a measured 68% speed increase.
- Header and footer logo assets: about 129 KB total original PNG versus 26 KB total responsive WebP.
- The live homepage previously withheld its main content until the API returned. The updated version displays the marketing hero while the API is delayed; public data is subsequently refreshed.

## Open in Antigravity
1. Save this archive, extract it to a **new** folder and open the extracted HY_Solutions project in Antigravity. Do not overwrite an existing working folder blindly.
2. If your existing local checkout has further changes, review `CHANGED_FILES.txt` and merge only those files into a new Git branch (e.g. `hy-v2.1-performance`). Preserve your own latest uncommitted work.
3. Configure the existing environment variables in your local secret files or the hosting dashboard. This archive deliberately excludes `.env` files, Firebase service-account JSON, private uploads, dependency folders, and build artifacts. Keep secrets out of source control and never paste them into an AI code prompt. Use `.env.example` files for variable names only.
4. In the frontend: `npm ci`, then `npm run build`, then `node scripts/check-public-build.mjs`.
5. In the backend with a virtual environment: `pip install -r requirements-dev.txt`, then `pytest -q`. The test fixture uses a mock database, sandbox payment settings, and console email. Use a staging database and sandbox payment credentials when doing real integration tests.
6. Launch `npm run dev` and the FastAPI server (`uvicorn app.main:app --reload --port 8000`) locally with safe development configuration. Verify the homepage, all customer routes, the staff login, payment sandbox, enquiry flow, email verification, and role isolation in staging.
7. Deploy to a Netlify preview and Render staging service first. Set production secrets through each host; do not regenerate existing JWT/cron secrets accidentally. After checking the preview, merge the branch and deploy via your usual production release process. Use an existing release as a rollback point.

## Security and validation notes
Exclude all environment secrets, Firebase service-account JSON and private upload data from source archives and Git. If any active credential is ever exposed, rotate it through the provider and update hosting secrets. The local source update does not change production configuration.

After deployment, audit mobile performance with PageSpeed Insights and verify the actual Netlify response headers (`X-Robots-Tag`, `Cache-Control`) for `/admin/*` and account paths. The source defines those headers; this local build does not prove live header behavior. Check that API requests for roles, users, finances and projects fail for unauthorized accounts. Avoid adding a second API worker before confirming that the in-process email scheduler has safe single-run coordination.

Material Symbols Rounded font: Google Material Symbols, Apache License 2.0. The license file is included in `frontend/public/fonts/`; the font is a fixed-weight, FILL-variable subset of the icons used in the project. Source guide: https://developers.google.com/fonts/docs/material_symbols

## Validation completed for this archive
- TypeScript and optimized Vite production build: PASS.
- Public JS build budget/no admin-or-charts preload: PASS (2 initial JS chunks; 331,416 decoded bytes in local build).
- Backend test suite: 15 passed, including public-data visibility and role isolation (mock database).
- Local Chromium browser smoke tests with mocked API: homepage appeared before a deliberately delayed public response; anonymous and customer admin probes showed generic not-found without fetching admin chunks; a mock verified staff session loaded the protected users page; the 390px homepage had no horizontal overflow. The desktop and mobile preview screenshots are from this same locally built version.
- Real production staff login, production payment/email integrations, CDN headers, and real-user page-speed measurements still need staging/deployment verification.

## Developer maintenance additions
- The main `README.md` now includes architecture, exact v2.1 behavior, safe Windows/Antigravity setup, a feature-to-file map, future CMS snapshot refresh steps, security boundaries, staging/testing instructions and production rollout/rollback checks.
- `frontend/scripts/refresh-public-fallback.mjs` refreshes only approved marketing fields and active service introduction data through the unauthenticated public site bundle. Use `--check` to validate without changing files. It never includes prices, payments, account records or unpublished case studies.
- `start-dev.ps1` uses the current checkout folder and checks local development/console email/sandbox payment configuration before opening the two dev servers.

- The optimized logos and icon subset are checksum-verified and materialized from `frontend/optimized-assets.json` before every development or production build. This preserves their exact tested binary bytes while making source release transport reproducible.
