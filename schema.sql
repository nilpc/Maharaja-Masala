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

ALTER TABLE shop_orders
 ADD COLUMN IF NOT EXISTS tracking text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS internal_note text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS activity jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS cancellation text NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS shop_updates (
 order_id uuid REFERENCES shop_orders(id) ON DELETE CASCADE,
 revision integer NOT NULL,
 event text NOT NULL, price integer, tracking text NOT NULL,
 delivery text NOT NULL DEFAULT 'Pending',
 created timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(order_id,revision)
);

CREATE TABLE IF NOT EXISTS shop_enquiries (
 id uuid PRIMARY KEY,
 request_id uuid NOT NULL UNIQUE,
 source text NOT NULL CHECK (source IN ('Contact','Distributor','Wholesale')),
 category text NOT NULL,
 name text NOT NULL,
 city text NOT NULL,
 email text NOT NULL,
 message text NOT NULL,
 created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shop_enquiries_recent ON shop_enquiries(created DESC,id DESC);
