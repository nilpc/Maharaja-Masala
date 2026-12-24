# Deployment Guide (Option A — \$0/month Free-Tier Stack)

Maharaja Masala v2 uses a TypeScript monorepo splitting the storefront and backend so each tier fits comfortably inside free limits while preserving server-side PDF invoices (PDFKit), 8-sheet Excel reports (ExcelJS), and background email/quote-expiry workers.

## Architecture Overview

| Layer | Service | Free Tier Limits | Path / Role |
| --- | --- | --- | --- |
| Frontend (`apps/web`) | **Next.js 16 on Cloudflare Workers Free** (`@opennextjs/cloudflare`) | 100k req/day, 10 ms CPU/req, 64 MiB bundle | Storefront SSR, Tailwind CSS v4, buyer/seller/partner UI |
| Backend (`apps/api`) | **NestJS 12 Docker container** (Render Free / Koyeb Free / Cloud Run Free) | Free container hours + HTTPS | `/api/*`, Swagger (`/api/docs`), PDFKit, ExcelJS, auth, cron |
| Shared (`packages/shared`) | `@maharaja/shared` | Bundled at build time | Types, constants, INR/IST formatters, 14-SKU seed catalog |
| Database | **Neon Postgres Free** | 1 GB storage, 100 CU-hrs/mo | Existing `schema.sql`, `operations.sql`, `cod.sql` (migrations v1–v4) |
| Media & Uploads | **Cloudflare R2 Free** | 10 GB storage, \$0 egress | Optional off-DB catalog photo storage (DB bytea fallback built in) |
| Transactional Email | **Resend Free** | 3,000 emails/mo, 100/day | Login OTP, 2FA settlement/refund codes, order notifications |
| Scheduler | **Cloudflare Cron Trigger** | Free on Workers Free | Pings `POST /api/internal/cron` every 5 min (also keeps API warm) |

## 1. Provision Neon Postgres & Resend

1. Create a free Neon Postgres project and copy the pooled connection string (`DATABASE_URL`).
2. Create a Resend account, verify your sender domain, and create an API key (`RESEND_API_KEY`).
3. Note your Google OAuth Web Client ID (`GOOGLE_CLIENT_ID`) and authorized origin (`https://your-domain.com`), plus your seller account's Google `sub` (`SELLER_GOOGLE_SUB`).

## 2. Deploy the NestJS 12 API (`apps/api`)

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

Verify the deployed API responds `200 OK` on `GET https://<api-host>/health`.

> Keep `ENABLE_SWAGGER=false` in production. In development (or if temporarily enabled for debugging), OpenAPI docs are available at `/api/docs` and `/api/docs-json`.

## 3. Deploy Next.js 16 to Cloudflare Workers Free (`apps/web`)

1. Update [`apps/web/wrangler.jsonc`](file:///home/antigravity/nilpc/Maharaja-Masala/apps/web/wrangler.jsonc) `vars.API_INTERNAL_URL` to your deployed API URL (for example `https://maharaja-api.onrender.com`).
2. Build and deploy from the repo root:

```bash
npm ci
npm run build:shared
npm -w @maharaja/web run cf:build
npm -w @maharaja/web run cf:deploy
```

### Single-Origin Routing for Cookies & CSRF

Because the runtime Route Handler at `apps/web/src/app/api/[...path]/route.ts` (along with `/health`, `/robots.txt`, and `/sitemap.xml`) proxies requests to `API_INTERNAL_URL` dynamically, browsers always talk to a single origin (`https://your-domain.com`). That means `HttpOnly; Secure; SameSite=Lax; Path=/api` session cookies and strict `Origin` CSRF validation work without third-party cookie issues or CORS wildcards.

For even lower latency and zero Worker CPU overhead on `/api/*`, attach a **Cloudflare Route / Reverse Proxy rule** sending `https://your-domain.com/api/*` directly to your NestJS container origin.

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

- **Encrypted DB backup/restore** (uses compiled NestJS migrations via `backup.cjs`):
  `BACKUP_KEY=<base64-32-bytes> DATABASE_URL=... npm run backup ./snapshot.enc`
- **Local dual-server mode:**
  - Terminal 1: `npm run build:shared && npm run build:api && PORT=4000 SERVE_LEGACY_PUBLIC=false node apps/api/dist/main.js`
  - Terminal 2: `API_INTERNAL_URL=http://127.0.0.1:4000 npm run dev:web`
- **Legacy single-server compatibility mode** (serves `public/` via `server.cjs` shim): `npm start`
