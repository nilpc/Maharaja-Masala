# Maharaja Masala

NestJS storefront for Star Food Udyog. Customers can browse anonymously. At checkout they verify an email address with a one-time code or use Google. No separate password is needed. Submitting a quote creates a request with status Received. It does not charge a card or confirm a sale.

## Run locally

Use Node.js 22 or newer. Run `npm ci`, `npm test`, then `npm start`. Visit http://localhost:3000/#account. Without configuration the catalogue remains available but customer checkout is disabled. The tests use an isolated PGlite database and fake identity and mail providers. They never use production credentials.

Copy .env.example to .env for local testing. Supply production secrets through your host and keep .env out of Git and the Docker build context. Docker Compose reads .env at runtime.

## Configure Neon

1. In the [Neon console](https://console.neon.tech/) select your project, development branch and database. Click Connect and copy the pooled PostgreSQL URL with its SSL settings into DATABASE_URL. Use a separate branch for live orders.
2. The application applies versioned schema.sql, operations.sql and cod.sql migrations at startup. The database role needs access to create the tables and indexes on first use. Existing mm_quotes and browser-only sample data are not imported.
3. Set APP_ORIGIN to the exact public origin without a trailing slash. Use http://localhost:3000 locally. Use HTTPS for production. Set AUTH_SECRET to a private random value, e.g. generate one locally with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`.

## Configure Sign in with Google

1. Choose a project in [Google Auth Platform](https://console.cloud.google.com/auth/clients). Configure Branding, Audience and test users as needed.
2. Create an OAuth client of type **Web application**. Add http://localhost and http://localhost:3000 under Authorized JavaScript origins. Add the production HTTPS origin for the live client. Do not add a path or hash.
3. Set GOOGLE_CLIENT_ID to the Web client ID and restart the app. The Google Identity Services button uses a JavaScript callback with server-side ID token verification. This flow needs no client secret or redirect endpoint. See [Google setup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) and [token verification](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token).
4. Test with the same verified Gmail or Workspace address used in guest checkout. The server links the matching email and checks the Google subject on subsequent Google logins. Other addresses use the emailed code. Email aliases are treated as distinct addresses.

## Configure passwordless guests

Set RESEND_API_KEY and EMAIL_FROM to a [Resend](https://resend.com/docs/api-reference/emails/send-email) sending key and sender on your verified domain. Codes expire in ten minutes, allow five verification attempts and are single use. Sessions last fourteen days unless signed out. Buyer profiles and order snapshots are stored separately so later address edits leave previous requests unchanged.

## Seller access

Sign in with the operator's Google account, then use the Neon SQL editor to look up its subject with `SELECT google_sub FROM shop_customers WHERE email = 'operator@example.com';` using the actual verified email. Confirm the account is correct before setting SELLER_GOOGLE_SUB and restarting. Only a Google session for that subject can access /#admin order management. The seller can set an estimate and update each request through dispatch or delivery. Buyers can refresh /#account to see changes and add past items again.

Open /#admin to filter by status, search by buyer, phone, reference or item, and open an order. Estimates use whole rupees and include delivery. Tracking details appear in the buyer’s account. Private notes and the activity timeline are available only through the seller API. Closing an order keeps its history. If another tab updated the order, return to All orders, refresh and review the changes before saving again.

Without a database the dashboard shows fictional examples. Changes reset on reload. When upgrading an existing database the startup role needs permission to alter shop_orders, or the owner can apply schema.sql before startup.

## Before launch

Run a test request in staging and verify sign-out, repeat sign-in, seller updates, and the saved address. Production requires HTTPS, database credentials, Google and email configuration. Bind the service behind a trusted HTTPS proxy. Configure TRUST_PROXY_HOPS only when the service is reachable exclusively through a known fixed proxy chain that replaces incoming forwarded client addresses. The default is direct connections. Use shared rate limiting if scaling to multiple instances.

Customer profiles, orders and enquiries are stored in PostgreSQL. The catalogue is file-based. Saved recipes and the bag stay on the device. Product mockups, pack sizes, process illustrations and business policies need review before launch. The Goshala link is a landmark.

## Enquiries

The Contact form (including Distributor partnership) and wholesale form save enquiries and return a reference without requiring sign-in. The authenticated seller can read them under Enquiries and reply using the email link.

## Order workflow

The customer history and seller dashboard check for changes every 30 seconds while visible. Returning to the tab also requests an update. An unsaved seller form keeps its draft if a buyer requests cancellation concurrently. Review the new version before saving.

Buyers can request cancellation once before dispatch. Sellers approve or decline on the order page. Approval ends the order. A decline preserves its previous stage. A priced, non-cancelled order has a downloadable pro forma PDF for its customer and the authenticated seller. The store does not charge payments or issue tax invoices.

Each customer-facing change records a notification in shop_updates in the same SQL statement. Sent means Resend accepted it. Check delivery in the Resend dashboard. Retry failed or pending notifications from the order detail page. Set a verified EMAIL_FROM, RESEND_API_KEY and canonical APP_ORIGIN on the server. Test-mode Resend delivery is limited to the account owner. Private note edits do not generate emails.

The Overview tab reports all orders. The Orders tab summarizes every matching order across pages. Each admin page shows up to 50 rows. Customer and delivery pages show eight expandable records. Seller analytics use order creation date for the selected period. Delivered value includes closed orders previously marked Delivered. Open quotes cover priced, confirmed and dispatched requests. Product rankings count delivered packs. The figures include any test orders in the same database.

## Manual wholesale operations

Catalog management is for presentation only. The initial migration imports nine seed products once. Catalog edits, uploaded photos, visibility, archive and featured flags live in PostgreSQL. A replacement photo can be JPEG, PNG or WebP up to 1 MB. Archive to remove an item from public browsing without changing existing order snapshots. Categories follow the three storefront groups. No inventory, stock levels or reservations are maintained.

Use Settings to list supported six-digit delivery PIN codes. An unlisted PIN goes through manual review. Check availability externally, open an order and choose Priced. Supply whole-rupee unit prices, delivery, tax and discount, a validity date, payment terms and delivery dates. The server recomputes the total. A buyer can accept, request changes or decline. Acceptance confirms the order. Assignment is the seller's manual dispatch approval.

Partners first sign in with Google. The seller approves the exact account under Delivery partners and adds a business number. Assignments can be transferred to a different approved account. Reassignment restarts dispatch and invalidates the previous code. The partner sees assigned jobs and gets the address after accepting. A failed attempt needs a reason and a new date window before another attempt. The buyer's handover code expires after 30 minutes or five attempts. Renewals have a one-minute cooldown. The partner may request an exception after reporting full collection. The seller reviews it with a separate emailed code. Never use a login code for delivery.

Cash on delivery is the only payment method. Record partner settlements and approved cash refunds in the order detail. The site generates pro forma invoices, confirmations and receipts. No tax invoice, online payment processing or automatic refund transfer is included.

## Operations and release checks

Run npm test with test dependencies installed. Restart the Node process after changing backend files. Database migrations run on first startup against a configured database. The health endpoint is /health. Privileged sessions expire after 30 minutes of inactivity or 12 hours total. While signed in, keyboard and pointer interactions refresh privileged sessions at most once every two minutes. Background polling does not extend them. Admin and partner notifications are in-app. Customer email retries run while the server is up, up to six automated attempts in the first 23 hours. Skipped indicates email preferences or an outdated handover code. Order, partner, cash and catalog changes share a database transaction with their audit entries. Customer notifications are dispatched after commit.

Before public use, rotate any previously shared credentials, test backup restoration on a separate branch, confirm production Google origins and seller identity, configure a verified Resend sender, and run an external delivery test. Review the policy text, business credentials, serviceable PINs, pack sizes and invoice requirements with the owner. Local previews send noindex and block crawlers. Production enables public indexing and generates /sitemap.xml from visible products. Check real mobile networks, accessibility and concurrent load before release.

## COD, manual delivery and quote negotiation

Run the updated Node process with all three SQL migrations available. The first launch against a configured database applies cod.sql. Back up existing data before migrating. Historic non-COD records are retained for review. Reconcile any existing advances separately before dispatch. No online transfers or inventory tracking are performed.

- A buyer and seller can exchange quote messages. A change request returns the order to review. Each published price and delivery window has its own dated PDF. The original migration can only snapshot the most recent existing offer. The worker queues one reminder per current quote on the day before expiry or on its last day, using Indian dates.
- Delivery partners can pause new assignments. They have 24 hours to accept a new job. The seller can reassign a rejected or expired job. Changing the partner preserves the order's dispatch stage. Customers can request a new date before a delivery run. The seller approves or declines. A failed attempt can be retried or sent back to the seller, who confirms physical return.
- At handover the partner enters the recipient, full rupee amount and customer code. The resulting receipt is available in the buyer account. No signature or photo is collected. An exception requires the partner's documented request and separate seller approval. A rejection sends a fresh customer code.
- The Partner report shows amounts by current assignment. The seller records full cash settlement against the order. Approve a full refund before recording the actual cash return. Admin approval codes are session, order, revision and action specific. They expire after five minutes or five attempts. Use a verified sender before real use.
- Account holders can review device labels and revoke other sessions. Routine order changes do not require a fresh admin approval code. Admin sign-in still uses Google. Never ask customers for their sign-in code.

## Phase 4–6 operations

The admin sidebar collapses at 900 CSS pixels. Orders and deliveries expand in place. Customer order timelines use buyer-visible events only. A retry after an interrupted order submission keeps its request ID in the same tab through refresh. A successful submission clears that ID. A separate tab or changed order is a new request.

### Business backup and recovery

Run from a trusted maintenance workstation with Node and the project dependencies. Use process environment variables. The CLI does not load .env automatically.

1. Set DATABASE_URL for the source and BACKUP_KEY to a randomly generated 32-byte secret encoded as base64. Keep that key in a secret manager separate from the archive. Protect the output directory and keep it outside public and source control.
2. Run `npm run backup -- /private/path/orders-YYYY-MM-DD.mmbackup` with a unique name. The tool refuses to overwrite a file. The archive contains customers, delivery partners, catalog images, settings, orders, payment and shipment history, updates, enquiries and admin audit entries. It excludes authentication sessions, email sign-in codes and rate-limit buckets.
3. Set RESTORE_DATABASE_URL to a separate empty PostgreSQL database. Use the same application version and backup key. With the application offline for this target, run `npm run restore -- /private/path/orders-YYYY-MM-DD.mmbackup`. Restore authenticates the archive, checks for an empty public schema, applies migrations, verifies row counts and resets sequences in one transaction. Previous sign-ins and handover codes are invalid. Pending emails are marked skipped to avoid duplicate sends.
4. Compare customer, order and cash totals against the source snapshot, verify representative records and reissue necessary delivery codes before switching to a restored database. Never switch the live app to a test restore. No backups, scheduling, branch creation or cutover happen at application startup.

The archive is a manual application-level snapshot held in memory. It excludes database roles, extensions and non-application objects. Use provider recovery alongside it for large datasets and point-in-time recovery. A local round trip is covered by npm test. Production scheduling, retention and a Neon restore drill are still separate operational tasks.

## Phase 7 business reports

Open **Admin → Reports**. This view and both downloads require the seller's Google session. The customer and partner continue to see their own orders, receipts and assigned jobs. The existing order summary CSV and partner overview remain available.

- Filters include both endpoints by order creation date in India. Reports show the current outcome of those orders, including later settlements and refunds. They are not a cash-flow statement by payment date.
- Gross counts delivered orders, including orders closed after delivery. Net sales subtract completed COD refunds. Refund approval alone does not reduce sales. COD due equals cash collected less partner settlements. A refund does not reopen a settled balance.
- Requested packs include all order lines, including cancelled requests. Delivered packs count fulfilled orders. Product and pack size use the order snapshot. Customers are grouped by account. Jobs and failed attempts are grouped by current assigned partner, including attempts before reassignment.
- The outstanding list links each order reference to the admin order search. Excel and PDF include summary, cash summary, monthly sales, status, products, customers, delivery partners and outstanding COD for the selected dates. Exports include customer email addresses and must be kept private. Each download reads current data again.
- Reports run against a single PostgreSQL statement. The web view displays twelve rows per section page. Downloads include every matching row. The server prepares grouped rows and the workbook in memory. Use bounded dates for large exports and load-test against expected production volumes before release.


## Running the client demo

From the project directory, run `npm.cmd run demo` on Windows or `npm run demo` on other platforms. Open the three links on the same computer in one browser. Each link signs in its own fictional account. Reopen the link if the session expires.

- [Customer](http://127.0.0.1:4453/demo) — Riverbend Kitchen
- [Admin](http://127.0.0.1:4451/demo) — orders, enquiries and reports
- [Delivery partner](http://127.0.0.1:4452/demo) — Barak Valley Dispatch
- [Distributor partnership on Contact](http://127.0.0.1:4453/contact?topic=distributor)

Follow the [18-minute presenter guide](docs/Maharaja-Masala-Client-Walkthrough.pdf). Start with five orders and use the ₹3,500 Guntur quotation. Find the handover code in the customer order and the separate settlement approval code in the [local admin inbox](http://127.0.0.1:4451/demo-inbox). After settlement the expected net sales are ₹8,200, with ₹5,500 settled and ₹2,700 outstanding.

Use fictional details only. The demo runs locally with in-memory data and captured email. Keep it off public networks. Stop the demo with Ctrl+C and start it again before a new presentation to reset all changes and refresh the dates. Order references change each time.
