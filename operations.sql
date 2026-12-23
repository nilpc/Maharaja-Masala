CREATE TABLE IF NOT EXISTS shop_catalog (
 id text PRIMARY KEY, data jsonb NOT NULL, photo bytea, mime text, version int DEFAULT 1, position bigserial
);
CREATE TABLE IF NOT EXISTS shop_settings (id int PRIMARY KEY, pins text DEFAULT '');
INSERT INTO shop_settings(id) VALUES(1) ON CONFLICT DO NOTHING;
ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS payments jsonb NOT NULL DEFAULT '[]',
 ADD COLUMN IF NOT EXISTS challenge uuid, ADD COLUMN IF NOT EXISTS valid_until timestamptz,
 ADD COLUMN IF NOT EXISTS tries int DEFAULT 0;
ALTER TABLE shop_customers ADD COLUMN IF NOT EXISTS preferences jsonb NOT NULL DEFAULT '{}';
ALTER TABLE shop_sessions ADD COLUMN IF NOT EXISTS seen timestamptz DEFAULT now(), ADD COLUMN IF NOT EXISTS started timestamptz DEFAULT now();
ALTER TABLE shop_enquiries ADD COLUMN IF NOT EXISTS stage text DEFAULT 'New', ADD COLUMN IF NOT EXISTS memo text DEFAULT '', ADD COLUMN IF NOT EXISTS followup date;
ALTER TABLE shop_updates ADD COLUMN IF NOT EXISTS attempts int DEFAULT 0, ADD COLUMN IF NOT EXISTS due timestamptz DEFAULT now();
CREATE INDEX IF NOT EXISTS shop_pending ON shop_updates(due) WHERE delivery <> 'Sent';
CREATE INDEX IF NOT EXISTS shop_recent ON shop_orders(created DESC,id);
CREATE TABLE IF NOT EXISTS shop_audit(id bigserial PRIMARY KEY, actor uuid, action text, target text, created timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS shop_limits(bucket text PRIMARY KEY, hits int, until_at timestamptz);
