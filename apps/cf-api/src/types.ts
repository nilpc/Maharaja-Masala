export interface Env {
  DB: D1Database;
  TURNSTILE_SECRET_KEY?: string;
  TURNSTILE_SITE_KEY?: string;
  MEDIA_BUCKET?: R2Bucket;
  AUTH_SECRET?: string;
  CRON_SECRET?: string;
  APP_ORIGIN?: string;
  RESEND_API_KEY?: string;
  RESEND_TEST_RECIPIENT?: string;
  EMAIL_FROM?: string;
  GOOGLE_CLIENT_ID?: string;
  SELLER_GOOGLE_SUB?: string;
  /** Strictly for local Miniflare automated tests; never set in production. */
  ALLOW_DEV_OTP?: string;
  /** Strictly for local Miniflare automated tests; never set in production. */
  ALLOW_DEV_GOOGLE?: string;
}

export interface ShopUserRow {
  id: string;
  email: string;
  google_sub: string | null;
  profile: Record<string, any>;
  preferences: Record<string, any>;
  via_google?: boolean;
  seen?: string;
  started?: string;
  session_digest?: string;
}

export interface ReqCtx {
  req: Request;
  url: URL;
  env: Env;
  ctx: ExecutionContext;
  cookies: Record<string, string>;
  shopUser?: ShopUserRow | null;
}

export interface OrderRecord {
  id: string;
  customer: string;
  request_id: string;
  contact: Record<string, any>;
  lines: Array<{ id: string; name: string; size: string; qty: number }>;
  status: string;
  price: number | null;
  created: string;
  updated: string;
  tracking: string;
  internal_note: string;
  revision: number;
  activity: Array<Record<string, any>>;
  cancellation: string;
  mock_shipment: Record<string, any> | null;
  manual_workflow: boolean;
  quote_window: Record<string, any> | null;
  manual_shipment: Record<string, any> | null;
  delivery_partner: string | null;
  payments: Array<Record<string, any>>;
  challenge: string | null;
  valid_until: string | null;
  tries: number;
  quotes: Array<Record<string, any>>;
  discussion: Array<Record<string, any>>;
  reminded: boolean;
  reschedule: Record<string, any> | null;
}
