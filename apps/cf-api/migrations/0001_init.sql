-- Maharaja Masala Cloudflare D1 (SQLite) initial schema
-- Mirrors Postgres schema.sql, operations.sql, and cod.sql with canonical ISO-8601 UTC timestamps.

CREATE TABLE IF NOT EXISTS shop_customers (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  google_sub TEXT UNIQUE,
  profile TEXT NOT NULL DEFAULT '{}',
  preferences TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS shop_sessions (
  digest TEXT PRIMARY KEY,
  google_login INTEGER NOT NULL DEFAULT 0,
  customer TEXT NOT NULL REFERENCES shop_customers(id) ON DELETE CASCADE,
  expires TEXT NOT NULL,
  seen TEXT NOT NULL,
  started TEXT NOT NULL,
  device_id TEXT NOT NULL,
  device TEXT NOT NULL DEFAULT 'Previous session',
  approval TEXT,
  approval_until TEXT,
  approval_tries INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS shop_session_expiry ON shop_sessions(expires);
CREATE INDEX IF NOT EXISTS shop_devices ON shop_sessions(customer, device_id);

CREATE TABLE IF NOT EXISTS shop_codes (
  email TEXT PRIMARY KEY,
  digest TEXT NOT NULL,
  issued TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  consumed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS shop_delivery_partners (
  customer_id TEXT PRIMARY KEY REFERENCES shop_customers(id),
  name TEXT NOT NULL,
  business_phone TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  available INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS shop_orders (
  id TEXT PRIMARY KEY,
  customer TEXT NOT NULL REFERENCES shop_customers(id),
  request_id TEXT NOT NULL,
  contact TEXT NOT NULL,
  lines TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Received',
  price INTEGER,
  created TEXT NOT NULL,
  updated TEXT NOT NULL,
  tracking TEXT NOT NULL DEFAULT '',
  internal_note TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 0,
  activity TEXT NOT NULL DEFAULT '[]',
  cancellation TEXT NOT NULL DEFAULT '',
  mock_shipment TEXT,
  manual_workflow INTEGER NOT NULL DEFAULT 1,
  quote_window TEXT,
  manual_shipment TEXT,
  delivery_partner TEXT REFERENCES shop_delivery_partners(customer_id),
  payments TEXT NOT NULL DEFAULT '[]',
  challenge TEXT,
  valid_until TEXT,
  tries INTEGER NOT NULL DEFAULT 0,
  quotes TEXT NOT NULL DEFAULT '[]',
  discussion TEXT NOT NULL DEFAULT '[]',
  reminded INTEGER NOT NULL DEFAULT 0,
  reschedule TEXT,
  UNIQUE(customer, request_id)
);
CREATE INDEX IF NOT EXISTS shop_order_history ON shop_orders(customer, created DESC);
CREATE INDEX IF NOT EXISTS shop_recent ON shop_orders(created DESC, id);
CREATE INDEX IF NOT EXISTS shop_partner_orders ON shop_orders(delivery_partner, updated DESC) WHERE delivery_partner IS NOT NULL;
CREATE INDEX IF NOT EXISTS shop_quote_reminders ON shop_orders(status) WHERE status = 'Priced' AND reminded = 0;

CREATE TABLE IF NOT EXISTS shop_updates (
  order_id TEXT NOT NULL REFERENCES shop_orders(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  event TEXT NOT NULL,
  price INTEGER,
  tracking TEXT NOT NULL DEFAULT '',
  delivery TEXT NOT NULL DEFAULT 'Pending',
  delivery_details TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  due TEXT NOT NULL,
  created TEXT NOT NULL,
  PRIMARY KEY(order_id, revision)
);
CREATE INDEX IF NOT EXISTS shop_pending ON shop_updates(due) WHERE delivery <> 'Sent';

CREATE TABLE IF NOT EXISTS shop_enquiries (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL CHECK (source IN ('Contact', 'Distributor', 'Wholesale')),
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  email TEXT NOT NULL,
  message TEXT NOT NULL,
  created TEXT NOT NULL,
  stage TEXT NOT NULL DEFAULT 'New',
  memo TEXT NOT NULL DEFAULT '',
  followup TEXT
);
CREATE INDEX IF NOT EXISTS shop_enquiries_recent ON shop_enquiries(created DESC, id DESC);

CREATE TABLE IF NOT EXISTS shop_catalog (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  r2_key TEXT,
  photo_b64 TEXT,
  mime TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS shop_catalog_pos ON shop_catalog(position ASC);

CREATE TABLE IF NOT EXISTS shop_settings (
  id INTEGER PRIMARY KEY,
  pins TEXT NOT NULL DEFAULT ''
);
INSERT OR IGNORE INTO shop_settings(id, pins) VALUES (1, '');

CREATE TABLE IF NOT EXISTS shop_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT,
  action TEXT,
  target TEXT,
  created TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shop_limits (
  bucket TEXT PRIMARY KEY,
  hits INTEGER NOT NULL DEFAULT 0,
  until_at TEXT NOT NULL
);
