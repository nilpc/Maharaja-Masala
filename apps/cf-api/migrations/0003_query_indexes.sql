CREATE INDEX IF NOT EXISTS shop_request_lookup ON shop_orders(request_id);
CREATE INDEX IF NOT EXISTS shop_limit_expiry ON shop_limits(until_at);
CREATE INDEX IF NOT EXISTS shop_code_age ON shop_codes(issued);
CREATE INDEX IF NOT EXISTS shop_quote_due ON shop_orders(json_extract(quote_window, '$.expiry'), id)
  WHERE status = 'Priced' AND reminded = 0;
