CREATE TABLE IF NOT EXISTS shop_customers (
 id uuid PRIMARY KEY, email text UNIQUE NOT NULL, google_sub text UNIQUE,
 profile jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS shop_sessions (
 digest text PRIMARY KEY, google_login boolean NOT NULL DEFAULT false, customer uuid NOT NULL REFERENCES shop_customers ON DELETE CASCADE,
 expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS shop_codes (
 email text PRIMARY KEY, digest text NOT NULL, issued timestamptz NOT NULL DEFAULT now(),
 attempts integer NOT NULL DEFAULT 0, consumed boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS shop_orders (
 id uuid PRIMARY KEY, customer uuid NOT NULL REFERENCES shop_customers,
 request_id uuid NOT NULL, contact jsonb NOT NULL, lines jsonb NOT NULL,
 status text NOT NULL DEFAULT 'Received', price integer,
 created timestamptz NOT NULL DEFAULT now(), updated timestamptz NOT NULL DEFAULT now(),
 UNIQUE(customer,request_id)
);
CREATE INDEX IF NOT EXISTS shop_order_history ON shop_orders(customer,created DESC);
CREATE INDEX IF NOT EXISTS shop_session_expiry ON shop_sessions(expires);
