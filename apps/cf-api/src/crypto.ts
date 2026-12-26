const enc = new TextEncoder();

export function toHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export function randomTokenHex(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(value));
  return toHex(new Uint8Array(digest));
}

export async function hmacSha256Bytes(
  secret: string,
  data: string,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return new Uint8Array(sig);
}

export async function hmacSha256Hex(
  secret: string,
  data: string,
): Promise<string> {
  return toHex(await hmacSha256Bytes(secret, data));
}

export function safeEqual(a: unknown, b: unknown): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  if (ba.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ba.length; i++) {
    diff |= ba[i] ^ bb[i];
  }
  return diff === 0;
}

export function randomOtp6(): string {
  const arr = new Uint32Array(1);
  // Rejection sampling avoids modulo bias
  const limit = Math.floor(0x100000000 / 900000) * 900000;
  let n = 0;
  do {
    crypto.getRandomValues(arr);
    n = arr[0];
  } while (n >= limit);
  return String(100000 + (n % 900000));
}

export function authSecretOf(envSecret?: string, allowDevFallback = false): string {
  if (envSecret && envSecret.length >= 32) return envSecret;
  if (allowDevFallback) return "local-dev-only-insecure-secret-000";
  throw new Error("AUTH_SECRET is not configured.");
}

export function codeHash(
  secret: string,
  scope: string,
  code: string,
): Promise<string> {
  return hmacSha256Hex(secret, `${scope}|${code}`);
}

export async function deliveryCode(
  secret: string,
  orderId: string,
  challenge: string,
): Promise<string> {
  const bytes = await hmacSha256Bytes(
    secret,
    `delivery:${orderId}:${challenge}`,
  );
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return String(100000 + (view.getUint32(0, false) % 900000));
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function b64UrlToBytes(input: string): Uint8Array {
  const norm = input.replaceAll("-", "+").replaceAll("_", "/");
  const pad = norm.length % 4 === 0 ? "" : "=".repeat(4 - (norm.length % 4));
  return base64ToBytes(norm + pad);
}

function b64UrlJson<T>(segment: string): T {
  const text = new TextDecoder().decode(b64UrlToBytes(segment));
  return JSON.parse(text) as T;
}

export interface GooglePayload {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  nonce?: string;
  aud?: string;
  iss?: string;
  exp?: number;
  nbf?: number;
  hd?: string;
}

interface JwkKey extends JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

let cachedJwks: { expiresAt: number; keys: JwkKey[] } | null = null;

async function fetchGoogleJwks(force = false): Promise<JwkKey[]> {
  if (!force && cachedJwks && cachedJwks.expiresAt > Date.now()) {
    return cachedJwks.keys;
  }
  const res = await fetch("https://www.googleapis.com/oauth2/v3/certs", {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error("Failed to load Google signing keys");
  const cc = res.headers.get("cache-control") || "";
  const maxAgeMatch = /max-age=(\d+)/i.exec(cc);
  const ttlSec = maxAgeMatch ? Math.min(3600, Math.max(60, Number(maxAgeMatch[1]))) : 300;
  const body = (await res.json()) as { keys?: JwkKey[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  cachedJwks = { expiresAt: Date.now() + ttlSec * 1000, keys };
  return keys;
}

export async function verifyGoogleIdToken(
  idToken: string,
  expectedClientId: string,
): Promise<GooglePayload | null> {
  const parts = idToken.split(".");
  if (parts.length !== 3) return null;
  let header: { alg?: string; kid?: string };
  let payload: GooglePayload;
  try {
    header = b64UrlJson(parts[0]);
    payload = b64UrlJson(parts[1]);
  } catch {
    return null;
  }
  if (header.alg !== "RS256" || !header.kid) return null;
  if (
    payload.iss !== "https://accounts.google.com" &&
    payload.iss !== "accounts.google.com"
  ) {
    return null;
  }
  if (payload.aud !== expectedClientId) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) return null;
  if (typeof payload.nbf === "number" && payload.nbf > nowSec + 60) return null;
  if (payload.email_verified !== true || !payload.sub || !payload.email) {
    return null;
  }

  let keys = await fetchGoogleJwks(false);
  let jwk = keys.find((k) => k.kid === header.kid && (!k.use || k.use === "sig"));
  if (!jwk) {
    keys = await fetchGoogleJwks(true);
    jwk = keys.find((k) => k.kid === header.kid && (!k.use || k.use === "sig"));
  }
  if (!jwk) return null;

  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const sig = b64UrlToBytes(parts[2]);
  const data = enc.encode(`${parts[0]}.${parts[1]}`);
  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    sig,
    data,
  );
  return ok ? payload : null;
}
