# Maharaja Masala

NestJS storefront for Star Food Udyog. Customers can browse anonymously. At checkout they verify an email address with a one-time code or use Google. No separate password is needed. Submitting a quote creates a request with status Received. It does not charge a card or confirm a sale.

## Run locally

Use Node.js 22 or newer. Run `npm ci`, `npm test`, then `npm start`. Visit http://localhost:3000/#account. Without configuration the catalogue remains available but customer checkout is disabled. The tests use an isolated PGlite database and fake identity and mail providers. They never use production credentials.

Copy .env.example to .env for local testing. Supply production secrets through your host and keep .env out of Git and the Docker build context. Docker Compose reads .env at runtime.

## Configure Neon

1. In the [Neon console](https://console.neon.tech/) select your project, development branch and database. Click Connect and copy the pooled PostgreSQL URL with its SSL settings into DATABASE_URL. Use a separate branch for live orders.
2. The application applies the additive schema.sql at startup. The database role needs access to create the tables and indexes on first use. Existing mm_quotes and browser-only sample data are not imported.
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

Contact, distributor and wholesale forms save enquiries and return a reference without requiring sign-in. The authenticated seller can read them under Enquiries and reply using the email link.

## Order workflow

The customer history and seller dashboard check for changes every six seconds while visible. Returning to the tab also requests an update. An unsaved seller form keeps its draft if a buyer requests cancellation concurrently. Review the new version before saving.

Buyers can request cancellation once before dispatch. Sellers approve or decline on the order page. Approval ends the order. A decline preserves its previous stage. A priced, non-cancelled order has a downloadable pro forma PDF for its customer and the authenticated seller. The store does not charge payments or issue tax invoices.

Each customer-facing change records a notification in shop_updates in the same SQL statement. Sent means Resend accepted it. Check delivery in the Resend dashboard. Retry failed or pending notifications from the order detail page. Set a verified EMAIL_FROM, RESEND_API_KEY and canonical APP_ORIGIN on the server. Test-mode Resend delivery is limited to the account owner. Private note edits do not generate emails.

Seller analytics use order creation date for the selected period. Delivered value includes closed orders previously marked Delivered. Open quotes cover priced, confirmed and dispatched requests. Product rankings count delivered packs. The figures include any test orders in the same database.
