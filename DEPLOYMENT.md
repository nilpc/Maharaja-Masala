# Deployment Guide (\$0/month Cloudflare Free Stack + Optional NestJS/Docker Stack)

Maharaja Masala v2 supports **two interchangeable API backends** behind the same static/edge Next.js 16 storefront (`apps/web`):

1. **Recommended — 100% Cloudflare Free (`apps/cf-api`):** Workers + **D1** (SQLite) + **R2** (Object Storage + byte-range MP4 streaming) + **5-min Cron Trigger** + free internal **Service Binding** (`env.API`). Zero Docker host, zero Neon account, zero cold starts, pure-TS `%PDF-1.4` invoices/reports, and 8-sheet `.xlsx` exports.
2. **Optional — NestJS 12 Docker (`apps/api`):** Full NestJS 12 container with Swagger (`/api/docs`), PDFKit, ExcelJS, and Neon Postgres Free.

## 100% Cloudflare Free Architecture (`apps/web` + `apps/cf-api`)

| Layer | Service | Free Tier Limits | Role |
| --- | --- | --- | --- |
| Frontend (`apps/web`) | **Next.js 16 on Cloudflare Workers Free** (`@opennextjs/cloudflare`) | 100k Worker req/day, 3 MiB gzipped Worker, **unlimited static assets** | Static/SSG storefront, Tailwind v4, edge cache, Service Binding proxy (`env.API`) |
| Backend (`apps/cf-api`) | **Cloudflare Workers Free** (`maharaja-masala-api`) | 100k Worker req/day, zero cold starts | `/api/*`, OTP/Google auth, quotes, orders, COD, partner portal, seller admin, PDF/XLSX, Cron |
| Database | **Cloudflare D1 Free** (`maharaja-masala-db`) | 5 GB SQLite storage, 5M reads/day, 100k writes/day | Users, sessions, OTP codes, orders, updates, enquiries, catalog, settings, audit, rate limits |
| Media & Video | **Cloudflare R2 Free** (`maharaja-masala-media`) | 10 GB storage, \$0 egress | Product photo uploads (`/api/image/:id`) + hero MP4 byte-range `206` streaming (`/api/media/:name`) |
| Scheduler | **Cloudflare Cron Trigger** (`*/5 * * * *`) | Built into `apps/cf-api` | Quote-expiry reminders, pending Resend retries, `shop_limits` bucket cleanup |
| Transactional Email | **Resend Free** (optional) | 3,000 emails/mo, 100/day | Login OTP, 2FA settlement/refund codes, order notifications |

## Free-Tier Efficiency Optimizations Built Into `apps/web`

1. **Pure Static / SSG Storefront Routes (0 SSR DB/API Hits):**
   - `RootLayout`, `/`, `/our-story`, all **14** `/products/[id]` SKU pages, all **12** `/recipes/[id]` pages, `/contact`, `/bulk`, `/guide`, `/quality`, `/faq`, `/shipping`, `/privacy`, `/terms`, and portal shells prerender at build time using `@maharaja/shared` `SEED_PRODUCTS`.
2. **OpenNext Static-Assets Incremental Cache (`apps/web/open-next.config.ts`):**
   - Uses `staticAssetsIncrementalCache` + `enableCacheInterception: true` so prerendered HTML/RSC payloads serve straight out of Cloudflare's free `ASSETS` binding (< 2 ms CPU, zero KV or R2 reads).
3. **Zero-Worker-Hit Static Assets (`apps/web/public/_headers`):**
   - `/_next/static/*` and `/fonts/*` serve immutable (`max-age=31536000`). `/images/*` cache for 7 days + 30-day stale-while-revalidate.
4. **CDN HTML Caching + Trimmed Prefetching:**
   - Public pages emit `Cache-Control: public, max-age=0, s-maxage=3600, stale-while-revalidate=86400`; private portals and `/api/*` are never publicly cached. `prefetch={false}` trims unnecessary RSC prefetches.
5. **Internal Service Binding Proxy (`apps/web/src/lib/proxy.ts`):**
   - When `env.API` is bound (`apps/web/wrangler.jsonc`), `/api/*`, `/health`, and `/sitemap.xml` call `maharaja-masala-api` directly inside Cloudflare's network (zero public round-trip, streaming body, preserved `Content-Length`/`Content-Range` for `206` video seeks).
   - Edge-caches clean cookie-free `GET /api/catalog` responses (`s-maxage=120, stale-while-revalidate=600`).
   - Falls back to `API_INTERNAL_URL` (for Node/NestJS local or Docker deployments) or standalone seed mode if neither is configured.

## 1. Deploy 100% Cloudflare Free (`apps/cf-api` → `apps/web`)

### One-Time Cloudflare Prerequisites
1. Enable **R2** once in the Cloudflare Dashboard (*Storage & Databases → R2*).
2. Ensure your `CLOUDFLARE_API_TOKEN` has:
   - `Account → Workers Scripts → Edit`
   - `Account → D1 → Edit`
   - `Account → Workers R2 Storage → Edit`

### Provision D1, R2, Secrets & Deploy `maharaja-masala-api`

Deploy **`maharaja-masala-api` FIRST** so the Service Binding target exists when `apps/web` deploys:

```bash
# 1. Create D1 database and paste the returned database_id into apps/cf-api/wrangler.jsonc
npx wrangler d1 create maharaja-masala-db

# 2. Apply SQLite schema migration
npm -w @maharaja/cf-api run migrate:remote

# 3. Create R2 bucket and upload fast-start hero films (enables HTTP 206 seeking)
npx wrangler r2 bucket create maharaja-masala-media
npx wrangler r2 object put maharaja-masala-media/media/spices-film.mp4 --file public/images/spices-film.mp4 --content-type video/mp4 --remote
npx wrangler r2 object put maharaja-masala-media/media/spices-mobile.mp4 --file public/images/spices-mobile.mp4 --content-type video/mp4 --remote

# 4. Set production secrets (never commit these!)
cd apps/cf-api
npx wrangler secret put AUTH_SECRET          # random 32+ chars
npx wrangler secret put CRON_SECRET          # separate random 32+ chars
# Optional: real OTP/order emails & Google Sign-In
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put EMAIL_FROM
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put SELLER_GOOGLE_SUB
cd ../..

# 5. Deploy API Worker + 5-min Cron Trigger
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
- `GET https://<web-domain>/health` → `{ "ok": true, "db": true, "r2": true, ... }`
- `GET https://<web-domain>/api/catalog` → 14 active SKUs
- `GET https://<web-domain>/api/media/spices-film.mp4` with `Range: bytes=0-1023` → `206 Partial Content`

## 2. Local Testing (D1 + R2 + Dual Workers)

```bash
# Apply local D1 migration and seed local R2 with the hero MP4
npm -w @maharaja/cf-api run migrate:local
npx --prefix apps/cf-api wrangler r2 object put maharaja-masala-media/media/spices-film.mp4 --file public/images/spices-film.mp4 --content-type video/mp4 --local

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
