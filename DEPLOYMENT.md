# Deployment Guide (\$0/month Cloudflare Free Stack + Optional NestJS/Docker Stack)

Maharaja Masala v2 supports **two interchangeable API backends** behind the same static/edge Next.js 16 storefront (`apps/web`):

1. **Recommended — 100% Cloudflare Free, D1-only (`apps/cf-api`):** Workers + **D1** (SQLite) + **5-min Cron Trigger** + free internal **Service Binding** (`env.API`). **Zero credit card**, zero Docker host, zero Neon account, zero cold starts, pure-TS `%PDF-1.4` invoices/reports, and 8-sheet `.xlsx` exports. Uploaded product photos (< 1 MB) store cleanly in D1 (`photo_b64`, skipped from `GET /api/catalog` list payloads and served individually by `/api/image/:id`). Optional Cloudflare R2 can be re-enabled later without schema or route changes.
2. **Optional — NestJS 12 Docker (`apps/api`):** Full NestJS 12 container with Swagger (`/api/docs`), PDFKit, ExcelJS, and Neon Postgres Free.

## 100% Cloudflare Free Architecture (`apps/web` + `apps/cf-api`)

| Layer | Service | Free Tier Limits | Role |
| --- | --- | --- | --- |
| Frontend (`apps/web`) | **Next.js 16 on Cloudflare Workers Free** (`@opennextjs/cloudflare`) | 100k Worker req/day, 3 MiB gzipped Worker, **unlimited static assets** | Static/SSG storefront, Tailwind v4, edge cache, hero MP4s, Service Binding proxy (`env.API`) |
| Backend (`apps/cf-api`) | **Cloudflare Workers Free** (`maharaja-masala-api`) | 100k Worker req/day, zero cold starts | `/api/*`, OTP/Google auth, quotes, orders, COD, partner portal, seller admin, PDF/XLSX, Cron |
| Database | **Cloudflare D1 Free** (`maharaja-masala`) | 500 MB/DB (5 GB total), 5M reads/day, 100k writes/day, 7-day Time Travel | Users, sessions, OTP codes, orders, updates, enquiries, catalog + uploaded photos (`photo_b64`), settings, audit, rate limits |
| Scheduler | **Cloudflare Cron Trigger** (`*/5 * * * *`) | Built into `apps/cf-api` | Quote-expiry reminders, pending Resend retries, `shop_limits` bucket cleanup |
| Transactional Email | **Resend Free** (optional) | 3,000 emails/mo, 100/day | Login OTP, 2FA settlement/refund codes, order notifications |
| Object Storage | **Cloudflare R2 Free** (optional upgrade) | 10 GB storage, \$0 egress | Uncomment `r2_buckets` later for off-DB uploads & HTTP `206` MP4 byte-range seeking (`/api/media/:name`) |

## Free-Tier Efficiency Optimizations Built Into `apps/web` & `apps/cf-api`

1. **Pure Static / SSG Storefront Routes (0 SSR DB/API Hits):**
   - `RootLayout`, `/`, `/our-story`, all **14** `/products/[id]` SKU pages, all **12** `/recipes/[id]` pages, `/contact`, `/bulk`, `/guide`, `/quality`, `/faq`, `/shipping`, `/privacy`, `/terms`, and portal shells prerender at build time using `@maharaja/shared` `SEED_PRODUCTS`.
2. **OpenNext Static-Assets Incremental Cache (`apps/web/open-next.config.ts`):**
   - Uses `staticAssetsIncrementalCache` + `enableCacheInterception: true` so prerendered HTML/RSC payloads serve straight out of Cloudflare's free `ASSETS` binding (< 2 ms CPU, zero KV or R2 reads).
3. **Zero-Worker-Hit Static Assets (`apps/web/public/_headers`):**
   - `/_next/static/*` and `/fonts/*` serve immutable (`max-age=31536000`). `/images/*` cache for 7 days + 30-day stale-while-revalidate.
4. **CDN HTML Caching + Lean D1 Catalog Query:**
   - Public pages emit `Cache-Control: public, max-age=0, s-maxage=3600, stale-while-revalidate=86400`; private portals and `/api/*` are never publicly cached. `prefetch={false}` trims unnecessary RSC prefetches.
   - `listCatalog()` selects `(r2_key IS NOT NULL OR photo_b64 IS NOT NULL) AS has_photo` instead of transferring base64 photo blobs during `GET /api/catalog`, keeping D1 row payloads tiny.
5. **Internal Service Binding Proxy (`apps/web/src/lib/proxy.ts`):**
   - When `env.API` is bound (`apps/web/wrangler.jsonc`) and `API_INTERNAL_URL` is blank, `/api/*`, `/health`, and `/sitemap.xml` call `maharaja-masala-api` directly inside Cloudflare's network (zero public round-trip, streaming body, edge-caches clean cookie-free `GET /api/catalog` for `s-maxage=120`).
   - Explicit `API_INTERNAL_URL` takes precedence for Node/NestJS local or Docker deployments, and standalone seed mode works when neither is configured.

## Automatic releases from GitHub

The **CI** workflow deploys production on pushes to **main** after the lint, build, backend, scheduled email, browser and Docker checks pass. Pull requests and manual Docker publishes do not deploy to Cloudflare.

1. Create a Cloudflare API token for the target account with Workers Scripts Edit and Account Settings Read. Limit access to the API and web Workers when available.
2. In GitHub, open **Settings → Secrets and variables → Actions**. Add repository secrets **CLOUDFLARE_ACCOUNT_ID** and **CLOUDFLARE_API_TOKEN**. Keep application credentials in the API Worker.
3. Apply any required backward-compatible D1 migrations separately before merging changes that need them. The release job does not change the database schema.
4. Push or merge into main. Check **Actions → CI → Deploy to Cloudflare**. The workflow builds OpenNext, checks the current branch tip, deploys the API and its schedule, checks D1 health, then deploys the storefront and verifies its build ID and database connection.

If credentials expire, replace the GitHub secret and re-run the failed job on the current main push. A newer main commit supersedes older queued releases. Releases are sequential, so an API update can be live even if storefront deployment fails. Check both Workers under **Workers & Pages → Deployments** using the main commit SHA. For a rollback, restore the last compatible versions there and revert the faulty commit on main.

## 1. Deploy 100% Cloudflare Free — D1-Only (`apps/cf-api` → `apps/web`)

### One-Time Cloudflare Custom API Token (No Credit Card Required)
Create a **Custom Token** at `https://dash.cloudflare.com/profile/api-tokens` *(do NOT use the "Edit Cloudflare Workers" template — it omits D1)*:
- `Account` → `Workers Scripts` → `Edit`
- `Account` → `D1` → `Edit`
- `Account` → `Account Settings` → `Read`
- `User` → `User Details` → `Read` *(optional)*

Set **Account Resources** to `Include` → your account.

### Provision D1, Secrets & Deploy `maharaja-masala-api`

Deploy **`maharaja-masala-api` FIRST** so the Service Binding target exists when `apps/web` deploys:

```bash
# 1. Create D1 database and paste the returned database_id into apps/cf-api/wrangler.jsonc
npx wrangler d1 create maharaja-masala

# 2. Apply SQLite schema migration
npm -w @maharaja/cf-api run migrate:remote

# 3. Set production secrets (never commit these!)
cd apps/cf-api
npx wrangler secret put AUTH_SECRET          # random 32+ chars
npx wrangler secret put CRON_SECRET          # separate random 32+ chars
# Optional: real OTP/order emails & Google Sign-In
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put EMAIL_FROM
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put SELLER_GOOGLE_SUB
cd ../..

# 4. Deploy API Worker + 5-min Cron Trigger
npm -w @maharaja/cf-api run deploy
```

### Build & Deploy `maharaja-masala-web`

```bash
npm ci
npm run build:shared
npm -w @maharaja/web run cf:build
npm -w @maharaja/web run cf:deploy
```

Verify live endpoints:
- `GET https://<web-domain>/health` → `{ "ok": true, "runtime": "cloudflare-d1", "db": true, "r2": false }`
- `GET https://<web-domain>/api/catalog` → 14 active SKUs

### Optional R2 Upgrade Later
If you later enable R2 in the Cloudflare Dashboard (*Storage & Databases → R2*, requires a payment method even for the free tier) and add `Account → Workers R2 Storage → Edit` to your API token:
1. Run `npx wrangler r2 bucket create maharaja-masala-media`.
2. Uncomment `"r2_buckets"` in [`apps/cf-api/wrangler.jsonc`](file:///home/antigravity/nilpc/Maharaja-Masala/apps/cf-api/wrangler.jsonc).
3. Upload `spices-film.mp4` and `spices-mobile.mp4` to `media/` with `--content-type video/mp4 --remote` for HTTP `206` byte-range seeking on `/api/media/:name`, then redeploy `apps/cf-api`.

## 2. Local Testing (D1 + Dual Workers)

```bash
# Apply local D1 migration
npm -w @maharaja/cf-api run migrate:local

# Run cf-api integration tests against local Wrangler dev (with local-only .dev.vars)
npm -w @maharaja/cf-api run test

# Dual-Worker local preview (apps/web + apps/cf-api via Service Binding)
npm -w @maharaja/web run cf:build
npm -w @maharaja/web exec -- opennextjs-cloudflare populateCache local
npx wrangler dev -c apps/web/wrangler.jsonc -c apps/cf-api/wrangler.jsonc --persist-to apps/cf-api/.wrangler/state --port 8787 --ip 127.0.0.1
```

## 3. Optional NestJS 12 Docker + Neon Postgres Stack (`apps/api`)

Deploy [`apps/api/Dockerfile`](file:///home/antigravity/nilpc/Maharaja-Masala/apps/api/Dockerfile) to Render/Koyeb/Cloud Run Free with `DATABASE_URL`, `AUTH_SECRET`, `CRON_SECRET`, `APP_ORIGIN`, `GOOGLE_CLIENT_ID`, `SELLER_GOOGLE_SUB`, `RESEND_API_KEY`, `EMAIL_FROM`, and optional `R2_*` S3 variables.

Then remove the `services` binding from [`apps/web/wrangler.jsonc`](file:///home/antigravity/nilpc/Maharaja-Masala/apps/web/wrangler.jsonc) and set `vars.API_INTERNAL_URL` to your NestJS origin.

For local NestJS development:
- Terminal 1: `npm run build:shared && npm run build:api && PORT=4000 SERVE_LEGACY_PUBLIC=false node apps/api/dist/main.js`
- Terminal 2: `API_INTERNAL_URL=http://127.0.0.1:4000 npm run dev:web`
- Legacy single-server compatibility mode: `npm start`

### Temporary Resend testing on Cloudflare

Set the API Worker secret `RESEND_TEST_RECIPIENT` to the single Resend account inbox. Keep `RESEND_API_KEY` configured. The Worker uses the Resend test sender while this secret is present. Other addresses use Google sign-in and in-app tracking. Skipped notifications are never replayed. Admin email approval requires the authorized Google seller to use the same inbox. Never enable development OTP or Google flags on Cloudflare.

To switch to public email, verify a domain in Resend, configure `EMAIL_FROM` with that verified sender, then remove `RESEND_TEST_RECIPIENT`. Check sign-in and a new order notification with a separate controlled account. Removing the restriction without a verified sender configured leaves email unavailable.

### D1 release checks for phases 1–3

- Before rollout, verify the database target and record a recovery point. Keep exports outside source control. Restore a copy to an isolated database and check row counts, integrity and foreign keys before relying on it.
- Apply the pending D1 migration `0003_query_indexes.sql` through the API Worker migration process. It adds indexes for order and reporting queries. Check paginated results against a known date range.
- To enable Turnstile for guest checkout and enquiries, register the storefront hostname and set both `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` on the API Worker. Match `APP_ORIGIN` to the storefront. Only the site key is public. Leaving both unset disables verification. A partial setup blocks submissions.
- Run the local Worker tests and browser suite before rollout. Verify a fresh guest request, quote acceptance, partner assignment, failed delivery, retry and settlement in staging. Verify email and Google separately with controlled accounts.
