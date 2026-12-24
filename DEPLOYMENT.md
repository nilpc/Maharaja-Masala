# Deployment Guide (Option A — \$0/month Max-Efficiency Free-Tier Stack)

Maharaja Masala v2 splits the storefront (`apps/web`) and API (`apps/api`) so each tier stays comfortably inside free limits while preserving server-side PDF invoices (PDFKit), 8-sheet Excel reports (ExcelJS), and background email/quote-expiry workers.

## Architecture Overview

| Layer | Service | Free Tier Limits | Path / Role |
| --- | --- | --- | --- |
| Frontend (`apps/web`) | **Next.js 16 on Cloudflare Workers Free** (`@opennextjs/cloudflare`) | 100k Worker req/day, 10 ms CPU/req, 3 MiB gzipped Worker, **unlimited static asset requests & bandwidth** | Static/SSG storefront, Tailwind CSS v4, edge CDN caching, buyer/seller/partner UI |
| Backend (`apps/api`) | **NestJS 12 Docker container** (Render Free / Koyeb Free / Cloud Run Free) | Free container hours + HTTPS | `/api/*`, Swagger (`/api/docs`), PDFKit, ExcelJS, auth, cron |
| Shared (`packages/shared`) | `@maharaja/shared` | Bundled at build time | Types, constants, INR/IST formatters, 14-SKU seed catalog |
| Database | **Neon Postgres Free** | 1 GB storage, 100 CU-hrs/mo | Existing `schema.sql`, `operations.sql`, `cod.sql` (migrations v1–v4) |
| Media & Uploads | **Cloudflare R2 Free** | 10 GB storage, \$0 egress | Optional off-DB catalog photo storage (DB bytea fallback built in) |
| Transactional Email | **Resend Free** | 3,000 emails/mo, 100/day | Login OTP, 2FA settlement/refund codes, order notifications |
| Scheduler | **Cloudflare Cron Trigger** | Free on Workers Free | Pings `POST /api/internal/cron` every 5 min (also keeps API warm) |

## Free-Tier Efficiency Optimizations Built Into `apps/web`

1. **Pure Static / SSG Storefront Routes (0 SSR DB/API Hits):**
   - `RootLayout`, `/`, `/our-story`, all **14** `/products/[id]` SKU pages, all **12** `/recipes/[id]` pages, `/contact`, `/bulk`, `/guide`, `/quality`, `/faq`, `/shipping`, `/privacy`, `/terms`, and portal shells prerender at build time using `@maharaja/shared` `SEED_PRODUCTS`.
   - `StoreContext` refreshes `/api/catalog` on client mount without blocking first paint, and unknown custom SKUs fall back seamlessly to `getServerCatalog()`.
2. **OpenNext Static-Assets Incremental Cache (`apps/web/open-next.config.ts`):**
   - Uses `staticAssetsIncrementalCache` + `enableCacheInterception: true` so prerendered HTML/RSC payloads serve straight out of Cloudflare's free `ASSETS` binding (< 2 ms CPU, zero KV or R2 reads).
3. **Zero-Worker-Hit Static Assets (`apps/web/public/_headers`):**
   - `/_next/static/*` and `/fonts/*` serve with `Cache-Control: public, max-age=31536000, immutable`.
   - `/images/*` (WebP packs + fast-start hero MP4s) serve with `Cache-Control: public, max-age=604800, stale-while-revalidate=2592000`.
   - Cloudflare Static Assets serves all images, hero videos, fonts, CSS, and JS **without counting against the 100k/day Worker request quota**.
4. **CDN HTML Caching + Trimmed Prefetching:**
   - Public storefront pages emit `Cache-Control: public, max-age=0, s-maxage=3600, stale-while-revalidate=86400`; private portals (`/account`, `/admin`, `/cart`, `/wishlist`, `/deliveries`, `/delivery-team`) and `/api/*` are never publicly cached.
   - `prefetch={false}` on secondary footer, mega-menu, card, and homepage scroll links eliminates RSC prefetch bursts against the daily Worker quota.
5. **Streaming Edge Proxy + Graceful Standalone Fallback (`apps/web/src/lib/proxy.ts`):**
   - Streams `upstream.body` instead of buffering into Worker RAM, applies a 20 s upstream timeout, and edge-caches clean cookie-free `GET /api/catalog` responses (`s-maxage=120, stale-while-revalidate=600`).
   - When `API_INTERNAL_URL` is blank (standalone storefront-only mode before attaching NestJS) or during a backend cold start, `GET /api/catalog`, `/robots.txt`, `/sitemap.xml`, and `/health` respond cleanly at the edge with zero 500s.
6. **Lean Asset Bundle:**
   - Unused legacy images (`mix`, `dry-chilli`, `teja-green`, `teja-yellow`) are pruned from `apps/web/public/images/` (kept in root `public/images/` for legacy `check.cjs`).

> **Rough Free-Tier Capacity:** Because images/videos/fonts/JS/CSS bypass the Worker and public HTML/RSC hits Cloudflare's CDN/Assets cache, a typical storefront session burns only **1–2 Worker requests** (`/api/session` + `/api/catalog` edge miss). That stretches 100k Worker requests/day to roughly **50,000+ daily visits** for \$0/month.

## 1. Deploy Next.js 16 to Cloudflare Workers Free (`apps/web`)

1. Set `vars.API_INTERNAL_URL` in [`apps/web/wrangler.jsonc`](file:///home/antigravity/nilpc/Maharaja-Masala/apps/web/wrangler.jsonc) to your NestJS API origin (for example `https://maharaja-api.onrender.com`), **or leave it `""` to launch the standalone storefront immediately** (browse catalog, recipes, spice guide, bag, and hero film all work at 100% speed while auth/quotes show a clean 503 until the API is linked).
2. Build and deploy from the repo root:

```bash
npm ci
npm run build:shared
npm -w @maharaja/web run cf:build
npm -w @maharaja/web run cf:deploy
```

Check your exact Worker bundle size anytime with:

```bash
npx --prefix apps/web wrangler deploy --dry-run -c apps/web/wrangler.jsonc
```

## 2. Provision Neon Postgres & Resend (For Full Ordering / Admin / COD)

1. Create a free Neon Postgres project and copy the pooled connection string (`DATABASE_URL`).
2. Create a Resend account, verify your sender domain, and create an API key (`RESEND_API_KEY`).
3. Note your Google OAuth Web Client ID (`GOOGLE_CLIENT_ID`) and authorized origin (`https://your-domain.com`), plus your seller account's Google `sub` (`SELLER_GOOGLE_SUB`).

## 3. Deploy the NestJS 12 API (`apps/api`)

Deploy [`apps/api/Dockerfile`](file:///home/antigravity/nilpc/Maharaja-Masala/apps/api/Dockerfile) to Render Web Service (Free), Koyeb Free, or Google Cloud Run Free.

Required environment variables on the API host:

```env
NODE_ENV=production
HOST=0.0.0.0
PORT=4000
SERVE_LEGACY_PUBLIC=false
ENABLE_SWAGGER=false
TRUST_PROXY_HOPS=1
APP_ORIGIN=https://your-domain.com
DATABASE_URL=postgres://...
AUTH_SECRET=<random-32+-char-secret>
CRON_SECRET=<separate-random-32+-char-secret>
GOOGLE_CLIENT_ID=<your-google-oauth-client-id>
SELLER_GOOGLE_SUB=<your-seller-google-sub>
RESEND_API_KEY=re_...
EMAIL_FROM=orders@your-domain.com
```

Optional Cloudflare R2 Free storage variables (when omitted, uploaded product photos stay safely stored in Postgres):

```env
R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
R2_BUCKET=maharaja-masala-media
R2_ACCESS_KEY_ID=<r2-access-key>
R2_SECRET_ACCESS_KEY=<r2-secret-key>
R2_PUBLIC_URL=https://media.your-domain.com
```

Verify the deployed API responds `200 OK` on `GET https://<api-host>/health`, then set `API_INTERNAL_URL` in `apps/web/wrangler.jsonc` (or as a Worker variable in the Cloudflare Dashboard) and redeploy `apps/web`.

> **Pro tip (0 Worker CPU on `/api/*`):** Once on a custom domain in Cloudflare DNS, add a **Route / Origin Rule** routing `https://your-domain.com/api/*` directly to your NestJS container origin so API calls bypass the frontend Worker completely while staying single-origin for `HttpOnly; Secure; SameSite=Lax; Path=/api` cookies and CSRF.

## 4. Cloudflare Cron Trigger (Every 5 Minutes)

Create a tiny separate Worker with a cron trigger (`*/5 * * * *`) and a secret `CRON_SECRET` matching the API:

```ts
export default {
  async scheduled(_event: ScheduledEvent, env: { API_URL: string; CRON_SECRET: string }) {
    await fetch(`${env.API_URL}/api/internal/cron`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Cron-Secret": env.CRON_SECRET },
      body: "{}",
    });
  },
};
```

This triggers quote-expiry reminders, retries pending Resend order emails, cleans expired `shop_limits` buckets, and keeps free-tier API containers warm.

## 5. Backups & Local Development

- **Local Cloudflare `workerd` preview:** `npm -w @maharaja/web run cf:build && cd apps/web && npx wrangler dev --port 8787`
- **Encrypted DB backup/restore** (uses compiled NestJS migrations via `backup.cjs`):
  `BACKUP_KEY=<base64-32-bytes> DATABASE_URL=... npm run backup ./snapshot.enc`
- **Local dual-server mode:**
  - Terminal 1: `npm run build:shared && npm run build:api && PORT=4000 SERVE_LEGACY_PUBLIC=false node apps/api/dist/main.js`
  - Terminal 2: `API_INTERNAL_URL=http://127.0.0.1:4000 npm run dev:web`
- **Legacy single-server compatibility mode** (serves `public/` via `server.cjs` shim): `npm start`
