# Maharaja Masala — Owner & Operator Guide

Wholesale storefront, quotation desk, manual COD delivery workflow, and reporting app for **Star Food Udyog** (Opposite Goshala, Kathal Road, Silchar, Cachar, Assam 788005).

This guide is cross-verified against the codebase on `main` (including the modular backend refactor, security hardening, WCAG 2.2 / mobile UX fixes, and automated test suites).

---

## Where Your Passwords & Secrets Are Stored

**Important:** This app does **not** store any login passwords for customers, the seller/admin, or delivery partners. Everyone signs in with either **Google Sign-In** or a **single-use 6-digit email code (OTP)**. Sensitive seller actions (cash settlement, delivery exceptions, refund completion) use separate **5-minute emailed 2FA codes**, and parcel handovers use separate **30-minute customer delivery codes**.

All technical secrets and credentials live **outside Git** in these locations:

| Secret / Credential | Where it lives on your computer / accounts | Notes |
| --- | --- | --- |
| `DATABASE_URL`, `AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `SELLER_GOOGLE_SUB`, `RESEND_API_KEY`, `EMAIL_FROM`, `APP_ORIGIN`, `TRUST_PROXY_HOPS` | Your local `.env` file inside your project folder (ignored by `.gitignore` and `.dockerignore`) | Auto-loaded by `server.cjs` (`process.loadEnvFile()`) and `docker-compose.yml` (`env_file: .env`). **Never commit `.env` or paste its contents into chat.** |
| `BACKUP_KEY`, `RESTORE_DATABASE_URL` | Your password manager or shell session environment variables | **Not** auto-loaded from `.env` by `backup.cjs`. Store `BACKUP_KEY` separately from `.mmbackup` archive files. |
| `DOCKER_USERNAME`, `DOCKER_PASSWORD` | GitHub → Repository **Settings → Secrets and variables → Actions** | Used only by manual Docker Hub publishing in `.github/workflows/ci.yml` (`<DOCKER_USERNAME>/maharaja-masala:latest`). |
| Neon database password & connection string | [Neon Console](https://console.neon.tech/) → Project → Branch → **Connect** | Use the pooled PostgreSQL URL with SSL settings. Keep dev/staging and live orders on separate branches. |
| Google OAuth Web client ID | [Google Auth Platform](https://console.cloud.google.com/auth/clients) | This app verifies Google ID tokens using **only** `GOOGLE_CLIENT_ID` — no OAuth client secret or redirect endpoint is needed. |
| Resend API key & verified sender | [Resend Dashboard](https://resend.com/api-keys) & **Domains** | Keep keys scoped to sending. Resend sandbox/test mode delivers only to the account owner's email. |
| Live production secrets | Your hosting platform's secret / environment variable manager | Rotate any credentials that were ever shared or copied insecurely before launch. |

> **Remember:** Back up your `.env` values and `BACKUP_KEY` in a password manager (e.g., Bitwarden, 1Password, or Apple/Google Password Manager). If you lose `BACKUP_KEY`, existing `.mmbackup` archives cannot be decrypted.

---

## Project Map

```text
server.cjs          NestJS + Express bootstrap, API routes, rate limits, graceful shutdown
validation.cjs      Input validators, timing-safe safeEqual(), LIKE escaping, Resend OTP sender
auth.cjs            Google ID token verification, email OTP flow, cookie & privileged session TTLs
delivery.cjs        Partner assignment/reassignment, COD handover OTPs, delivery state machine
operations.cjs      PostgreSQL migrations, catalog CRUD/photo uploads, PIN coverage, preferences
cod.cjs             Transactions, quote negotiation messages, reminders, 2FA seller approvals
pages.cjs           SSR metadata, canonical/OG tags, robots.txt, sitemap.xml, redirects, /health
reports.cjs         Single-query business reports, Excel (.xlsx, formula-safe) & PDF exports
order-tools.cjs     Pro forma PDFs, receipts, invoice PDFs, transactional Resend emails
backup.cjs          AES-encrypted manual backup & restore CLI (.mmbackup)
demo.cjs            Self-contained local 3-role client demo (ports 4451, 4452, 4453)
schema.sql          Core tables (customers, sessions, codes, orders, limits, enquiries, updates)
operations.sql      Catalog, settings, audit log, migration tracking
cod.sql             Delivery partners, COD workflow columns, quote history
public/             Storefront SPA, styles, fonts, images, video, routes.js, products.json
docs/               Maharaja-Masala-Client-Walkthrough.pdf (18-minute demo presenter guide)
check.cjs           Asset and product integrity verifier (npm run build)
orders.test.cjs     Integration, security, migration, backup, and report tests (PGlite)
e2e.test.cjs        Zero-dependency headless Chrome CDP browser & mobile WCAG 2.2 E2E suite
```

---

## Quick Start (Run Locally)

Requires **Node.js 22 or newer**. On Windows PowerShell, use `npm.cmd` if script policies block `npm`.

1. Install dependencies:
   ```bash
   npm ci
   ```
2. Create your local `.env` from the template (leave values blank if you only want read-only catalog preview):
   ```bash
   cp .env.example .env
   ```
3. Verify syntax, assets, and tests:
   ```bash
   npm test
   npm run test:e2e
   ```
   Tests use an isolated in-memory **PGlite** database plus stubbed Google/Resend providers — they never touch Neon or send real emails.
4. Start the app:
   ```bash
   npm start
   ```
5. Open `http://localhost:3000` (or `http://localhost:3000/account`).

### Running Without a Database (Preview Mode)
If `DATABASE_URL` is empty:
- `/health` returns `{ "ready": true, "database": false }`.
- `/api/catalog` serves the 9 seed products from `public/products.json` (`image: null`).
- Checkout, sign-in, and PIN coverage checks are disabled (`503` on `/api/coverage`).
- `/admin` displays read-only fictional examples when unconfigured (changes reset on reload).

---

## Environment Variables Reference

| Variable | Required in prod? | Default | Purpose |
| --- | :---: | --- | --- |
| `DATABASE_URL` | **Yes** | *(none)* | Pooled Neon PostgreSQL connection string (SSL enabled). |
| `APP_ORIGIN` | **Yes** | `http://localhost:3000` | Exact public origin with **no trailing slash**. Must start with `https://` in production. |
| `AUTH_SECRET` | **Yes** | *(none)* | Random HMAC secret (`>= 32` characters). Generate with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. |
| `GOOGLE_CLIENT_ID` | **Yes** | *(none)* | Google OAuth Web application client ID (for buyer, seller, and partner Google Sign-In). |
| `SELLER_GOOGLE_SUB` | **Yes** | *(none)* | Immutable Google subject ID (`sub`) of the single owner/admin account allowed into `/admin` and `/delivery-team`. |
| `RESEND_API_KEY` | **Yes** | *(none)* | Resend API key used for login OTPs, order notifications, handover codes, and admin 2FA codes. |
| `EMAIL_FROM` | **Yes** | *(none)* | Verified sender email address in Resend (e.g., `orders@yourdomain.com`). |
| `NODE_ENV` | Prod only | *(unset)* | Set to `production` on live hosts. Enforces HTTPS origin, full credentials, indexing, and disables `demo.cjs`. |
| `PORT` | No | `3000` | HTTP port bound by `server.cjs`. |
| `HOST` | No | `127.0.0.1` | Bind interface (`Dockerfile` sets `0.0.0.0` inside containers). |
| `TRUST_PROXY_HOPS` | No | `0` | Set only when behind a trusted fixed reverse-proxy chain that overwrites forwarded client IP headers. |
| `BACKUP_KEY` | Backup CLI | *(none)* | 32-byte random key encoded as **base64** for `backup.cjs`. Not loaded from `.env`. |
| `RESTORE_DATABASE_URL` | Restore CLI | *(none)* | Separate **empty** PostgreSQL target database URL for `npm run restore`. Not loaded from `.env`. |
| `CHROME_PATH` | E2E optional | Auto-detect | Custom Chrome/Chromium binary path if `e2e.test.cjs` cannot find it automatically. |

`server.cjs` refuses to start with `NODE_ENV=production` unless `DATABASE_URL`, `AUTH_SECRET` (`>= 32` chars), `RESEND_API_KEY`, `EMAIL_FROM`, `GOOGLE_CLIENT_ID`, `SELLER_GOOGLE_SUB`, and an exact `https://` `APP_ORIGIN` are all configured.

---

## First-Time Live Setup

### 1. Neon PostgreSQL
1. In the [Neon Console](https://console.neon.tech/), open your project, select a **development** branch first, and click **Connect**.
2. Copy the **pooled** connection string (with SSL params) into `DATABASE_URL`. Use a separate Neon branch for production orders.
3. Start the server once — it automatically runs versioned migrations from `schema.sql`, `operations.sql`, and `cod.sql`. Ensure the database role can create/alter tables and indexes on first boot.
4. Legacy `mm_quotes` and browser-only sample data are **not** imported automatically.

### 2. Sign in with Google
1. Open [Google Auth Platform](https://console.cloud.google.com/auth/clients), configure Branding/Audience/test users as needed, and create an OAuth client of type **Web application**.
2. Under **Authorized JavaScript origins**, add:
   - `http://localhost`
   - `http://localhost:3000`
   - Your production HTTPS origin (exact origin, no path or trailing slash)
3. Put the Web client ID into `GOOGLE_CLIENT_ID` and restart the server.
4. No client secret or redirect URI is required. Buyers who use the same verified Gmail/Workspace email for guest OTP checkout and Google Sign-In are automatically linked (aliases are treated as distinct emails).

### 3. Resend Email (OTPs & Order Updates)
1. Verify your sending domain in [Resend](https://resend.com/) and create a sending key.
2. Set `RESEND_API_KEY` and `EMAIL_FROM` in `.env` (or host secrets) and restart.
3. Without a verified domain, Resend's test mode only delivers to the Resend account owner's email.

### 4. Grant Seller / Admin Access (`SELLER_GOOGLE_SUB`)
1. Start the app and sign in once at `/account` using the owner's Google account.
2. In the Neon SQL editor, run:
   ```sql
   SELECT google_sub FROM shop_customers WHERE email = 'your-owner-email@gmail.com';
   ```
3. Double-check the email matches the intended owner account, set `SELLER_GOOGLE_SUB` to the returned value, and restart the app.
4. Only a Google-authenticated session matching `SELLER_GOOGLE_SUB` can access `/admin`, `/delivery-team`, reports, catalog writes, and hidden product photos.

---

## How to Use the App (Day-to-Day by Role)

### Customers (Storefront & Account)
Public routes: `/`, `/products`, `/products/ground-spices`, `/products/whole-spices`, `/products/dry-chillies`, `/products/:id`, `/bulk`, `/recipes`, `/recipes/1`–`12`, `/guide`, `/our-story`, `/quality`, `/contact` (`/become-a-distributor` and `/distributor` redirect `308` to `/contact?topic=distributor`), `/faq`, `/shipping`, `/terms`, `/privacy`.

Private routes (`Cache-Control: no-store`): `/cart`, `/wishlist` (redirected from `/saved`), `/account`.

- **Browse & build a mixed quote:** Add any mix of products and pack sizes on `/products`, product detail pages, or the bulk matrix (`/bulk`). Bags and saved recipes stay in the browser (`localStorage`).
- **PIN code check:** Product pages check 6-digit Indian PIN codes via `/api/coverage`. Unlisted PINs can still be submitted for manual seller review.
- **Public enquiries:** The Contact form (including **Distributor partnership**) and Wholesale enquiry form work without sign-in and return an `EN-` reference number.
- **Checkout without a password:** On `/cart`, verify email with a 6-digit OTP (**10-min expiry, 5 attempts, 60-sec resend cooldown**) or Google Sign-In. Submitting creates an order with status `Received` — no card is charged. Repeated retries in the same tab reuse the same request ID through page reload.
- **Track, negotiate & accept quotes (`/account`):** Standard buyer sessions last **14 days**. Customers can message the seller on quotes, download dated pro forma PDFs for each quote version, request changes, decline, or accept a quote (acceptance confirms the order).
- **Reschedule & cancel:** Buyers can request a new delivery date before a delivery run, or request cancellation once before dispatch.
- **Cash-on-delivery handover:** When an order is `Out for delivery`, tap **View delivery code** in `/account`. Codes expire after **30 minutes or 5 attempts** (1-minute renewal cooldown). Share only at parcel handover. Never share a login code.
- **Account tools:** Save up to 10 addresses, toggle routine email updates (quotes and delivery codes still arrive), download payment receipts, reorder past items (unavailable items are safely skipped), view active device labels, and **Sign out everywhere** (syncs across open tabs via `BroadcastChannel`).

### Seller / Admin (`/admin` & `/delivery-team`)
Privileged Google sessions (admin and active delivery partners) expire after **30 minutes of inactivity or 12 hours total**. Active clicks/keypresses refresh the session at most every 2 minutes; background 30-second polling does not keep it alive.

- **Orders (`/admin`):** Filter by status or search by buyer, phone, reference, or item (50 rows per page). Select `Priced` with whole-rupee unit prices, delivery, tax, discount, expiry date, delivery window, and stock-check confirmation — the server recomputes the total. Unsaved edits keep their draft if a buyer requests cancellation concurrently; refresh and review before retrying. Private notes do not send emails.
- **Overview (`/admin?view=overview`):** Status breakdown, attention counters (new enquiries, unassigned confirmed orders, failed attempts, cancellation requests, failed emails), and order summary CSV download.
- **Enquiries (`/admin?view=enquiries`):** Filter, review Contact/Wholesale/Distributor submissions, track follow-up stage (`New`, `Contacted`, `Follow-up`, `Converted`, `Closed`), save follow-up dates and private memos, and reply via the `mailto:` link.
- **Catalog (`/admin?view=catalog`):** `public/products.json` only seeds the 9 initial items **once** during migration (and serves as the DB-less fallback). Once connected to PostgreSQL, all product edits, uploaded photos (JPEG/PNG/WebP `<= 1 MB`, validated by magic bytes), featured flags, hidden flags, and archives live in `shop_catalog`. Hidden/archived product photos at `/api/image/:id` return `404` publicly and to buyers (`200` to seller). No inventory counts or stock reservations are tracked.
- **Settings (`/admin?view=settings`):** Maintain the comma/newline-separated list of serviceable 6-digit delivery PIN codes.
- **Delivery partners (`/delivery-team`):** Partners must sign in once with Google first. Add their exact verified Google email, name, and public business dispatch number to activate access (or disable access anytime).
- **Dispatch & reassignment:** On a `Confirmed` order, assign an approved partner. Reassignment preserves dispatch history and invalidates prior handover codes.
- **2FA cash settlement, exceptions & refunds:** COD is the only payment method. Recording full partner settlement, approving a delivery handover exception, or completing an approved full refund requires a separate **admin approval code** emailed to the seller account (**5-minute expiry, 5 attempts, 1-minute cooldown**, scoped strictly to session + order + revision + action).
- **Business reports (`/admin?view=reports`):** Filter by IST order creation dates (inclusive). Shows Gross, Refunds, Net sales, Collected, Settled, COD due, and 12-row paginated breakdowns across status, monthly sales, products, customers, delivery partners, and outstanding COD. Download `.xlsx` (with spreadsheet formula injection neutralization) or `.pdf` reports — keep exports private because they include customer emails.
- **Email retries:** Customer notifications are recorded in `shop_updates` atomically with order changes and retried automatically up to **6 times over 23 hours** while the server runs. Failed or pending notices can also be retried manually from the order detail view.

### Delivery Partners (`/deliveries`)
- Sign in with the approved Google account. Use the availability toggle to pause new assignments.
- Accept or reject new assignments within **24 hours**. Customer street addresses appear only **after** accepting a job.
- Move jobs through `Dispatched` → `Out for delivery` → `Delivered` by entering the recipient's name, full cash rupee amount, and the customer's 30-minute delivery code.
- If delivery fails, record a reason and either retry with a new window or mark it returned to the seller (who confirms physical return).
- If the customer cannot access their email code after paying full cash, submit an **Exception request** with notes for separate seller 2FA approval (a rejection triggers a fresh customer code).

---

## Running the Local Client Demo

Start the isolated, in-memory 3-role demo (disabled automatically when `NODE_ENV=production`):

```bash
npm run demo       # macOS / Linux
npm.cmd run demo   # Windows
```

Open all links in the **same browser** on the same computer (each port signs in its own fictional account):

- **Customer (Riverbend Kitchen):** `http://127.0.0.1:4453/demo`
- **Admin (orders, enquiries, reports):** `http://127.0.0.1:4451/demo`
- **Delivery Partner (Barak Valley Dispatch):** `http://127.0.0.1:4452/demo`
- **Local Admin 2FA Inbox:** `http://127.0.0.1:4451/demo-inbox`
- **Distributor Partnership Form:** `http://127.0.0.1:4453/contact?topic=distributor`

Presenter script: [`docs/Maharaja-Masala-Client-Walkthrough.pdf`](docs/Maharaja-Masala-Client-Walkthrough.pdf).

- **Starting totals:** `5` orders, `₹4,700` net sales, `₹2,000` settled, `₹2,700` COD due.
- **After settling the ₹3,500 Guntur quotation:** `₹8,200` net sales, `₹5,500` settled, `₹2,700` outstanding.
- Press `Ctrl+C` and rerun `npm run demo` to reset all changes and refresh dates. Never expose the demo ports to public networks.

---

## Encrypted Backups & Restore

`backup.cjs` does **not** load `.env` automatically — pass environment variables directly in your maintenance shell.

```bash
# 1. Generate a 32-byte base64 key once and save it in your password manager:
node -p "require('node:crypto').randomBytes(32).toString('base64')"

# 2. Take an encrypted snapshot (refuses to overwrite existing files; mode 0600):
DATABASE_URL="..." BACKUP_KEY="..." npm run backup -- /private/path/orders-YYYY-MM-DD.mmbackup

# 3. Restore ONLY into a separate empty PostgreSQL database with app offline:
RESTORE_DATABASE_URL="..." BACKUP_KEY="..." npm run restore -- /private/path/orders-YYYY-MM-DD.mmbackup
```

- Archives include customers, delivery partners, catalog images, settings, orders, shipment/payment history, updates, enquiries, and admin audit entries.
- Archives **exclude** `shop_sessions`, `shop_codes`, and `shop_limits` (previous sign-ins and handover codes become invalid, and pending emails are marked `Skipped`).
- Verify row counts, customer totals, and cash balances before any cutover. Never restore over `DATABASE_URL` directly (the CLI blocks matching URLs).

---

## Testing, Docker & CI/CD

| Command | What it runs |
| --- | --- |
| `npm run lint` | `node --check` syntax checks across all backend modules, frontend scripts, and `e2e.test.cjs` |
| `npm run build` | `node check.cjs` — verifies all 73 referenced static assets and 9 seed products |
| `npm test` | Runs `lint`, `build`, and `node --test orders.test.cjs` (13 tests: workflows, reports, pagination, backup/restore, DB-less mode, and security regressions) |
| `npm run test:e2e` | Zero-dependency headless Chrome CDP browser test (storefront, OTP checkout, quote, manual COD handover, 2FA settlement, reports, enquiries, plus 11-route `375×812` mobile WCAG 2.2 / touch-target / input-size checks) |

### Docker
- Build & run locally using `.env` at runtime:
  ```bash
  docker compose up --build
  ```
- Container exposes port `3000`, binds `0.0.0.0`, runs as non-root `node`, excludes `demo.cjs` and `.env`, and checks `GET /health` automatically.
- **CI/CD (`.github/workflows/ci.yml`):** Every push/PR to `main` runs `npm ci`, `npm test`, and `npm run test:e2e`. Publishing `maharaja-masala:latest` to Docker Hub is **manual only** (`workflow_dispatch` on `main`) using repository secrets `DOCKER_USERNAME` and `DOCKER_PASSWORD`.

---

## Pre-Launch Production Checklist

- [ ] Rotate any credentials/keys previously pasted, shared, or stored outside a secret manager.
- [ ] Configure a separate live Neon branch and run a test `backup` → `restore` drill on an empty branch.
- [ ] Confirm `APP_ORIGIN` is exact `https://...` (no trailing slash) and matches Google Authorized JavaScript origins.
- [ ] Verify `SELLER_GOOGLE_SUB` matches the real owner Google account; confirm non-owner accounts get `403`.
- [ ] Verify `EMAIL_FROM` domain in Resend and complete one real end-to-end order (OTP, quote, handover, settlement, report export).
- [ ] Place Node behind a trusted HTTPS reverse proxy and set `TRUST_PROXY_HOPS` only if the proxy chain is fixed and overwrites forwarded IP headers. (Use shared rate limiting if scaling past one instance.)
- [ ] Review storefront copy, pack sizes, product photos, serviceable PIN codes, FSSAI/tax invoice obligations, privacy/shipping/terms text, and the Goshala landmark sketch.
- [ ] Smoke-test on real mobile devices over slower networks and verify `/robots.txt` and `/sitemap.xml` when `NODE_ENV=production`.
