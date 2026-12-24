import { SEED_PRODUCTS } from "@maharaja/shared";
import { getCloudflareContext } from "@opennextjs/cloudflare";

export type ApiServiceBinding = {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
};

const SKIP_REQ_HEADERS = new Set([
  "host",
  "connection",
  "content-length",
  "accept-encoding",
]);

const SKIP_RES_HEADERS = new Set([
  "set-cookie",
  "content-encoding",
  "content-length",
  "transfer-encoding",
  "connection",
  "keep-alive",
]);

export function getConfiguredApiBase(): string | null {
  const raw = process.env.API_INTERNAL_URL?.trim();
  if (!raw) return null;
  if (/^https?:\/\/[^/]*example\.com(?:\/|$)/i.test(raw)) return null;
  return raw.replace(/\/+$/, "");
}

export async function getApiServiceBinding(): Promise<ApiServiceBinding | null> {
  try {
    const ctx = await getCloudflareContext({ async: true });
    const env = ctx?.env as (CloudflareEnv & { API?: ApiServiceBinding }) | undefined;
    if (env?.API && typeof env.API.fetch === "function") {
      return env.API;
    }
  } catch {
    // Running outside OpenNext Cloudflare Workers (e.g. next build / next start / e2e)
  }
  return null;
}

export async function hasApiBackend(): Promise<boolean> {
  if (getConfiguredApiBase()) return true;
  return (await getApiServiceBinding()) !== null;
}

function unconfiguredResponse(req: Request, upstreamPath: string): Response {
  if (req.method === "GET" && upstreamPath === "/api/catalog") {
    return Response.json(SEED_PRODUCTS, {
      headers: {
        "Cache-Control":
          "public, max-age=60, s-maxage=300, stale-while-revalidate=3600",
        "X-Catalog-Fallback": "seed",
      },
    });
  }
  if (req.method === "GET" && upstreamPath === "/api/session") {
    return Response.json(
      { user: null, dbReady: false, mode: "storefront-only" },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  return Response.json(
    {
      error:
        "Live ordering API is not connected yet. Bind the Cloudflare API Worker (API) or configure API_INTERNAL_URL to enable quotes, sign-in, and checkout.",
    },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}

export async function proxyToApi(
  req: Request,
  upstreamPath: string,
): Promise<Response> {
  const base = getConfiguredApiBase();
  const apiBinding = base ? null : await getApiServiceBinding();
  if (!apiBinding && !base) {
    return unconfiguredResponse(req, upstreamPath);
  }

  const incomingUrl = new URL(req.url);
  const search = incomingUrl.search;
  const headers = new Headers();

  req.headers.forEach((value, key) => {
    if (!SKIP_REQ_HEADERS.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  });
  headers.set("accept-encoding", "identity");

  if (!headers.has("x-forwarded-proto")) {
    headers.set("x-forwarded-proto", incomingUrl.protocol.replace(":", ""));
  }
  if (!headers.has("x-forwarded-host")) {
    headers.set("x-forwarded-host", req.headers.get("host") || incomingUrl.host);
  }

  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const targetUrl = apiBinding
    ? `https://api.internal${upstreamPath}${search}`
    : `${base}${upstreamPath}${search}`;
  const reqInit = {
    method: req.method,
    headers,
    body: hasBody ? req.body : undefined,
    redirect: "manual",
    ...(apiBinding ? {} : { signal: AbortSignal.timeout(20000) }),
    ...(hasBody ? { duplex: "half" as const } : {}),
  } as RequestInit;

  let upstream: Response;
  try {
    upstream = apiBinding
      ? await apiBinding.fetch(new Request(targetUrl, reqInit))
      : await fetch(targetUrl, reqInit);
  } catch {
    if (req.method === "GET" && upstreamPath === "/api/catalog") {
      return Response.json(SEED_PRODUCTS, {
        headers: {
          "Cache-Control": "public, max-age=15",
          "X-Catalog-Fallback": "seed",
        },
      });
    }
    return Response.json(
      {
        error:
          "Upstream API temporarily unavailable. Please retry in a few seconds.",
      },
      {
        status: 502,
        headers: { "Cache-Control": "no-store", "Retry-After": "5" },
      },
    );
  }

  const outHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    if (!SKIP_RES_HEADERS.has(key.toLowerCase())) {
      outHeaders.set(key, value);
    }
  });

  // Preserve exact byte length for R2 media streams and byte-range responses
  const contentType = upstream.headers.get("content-type") || "";
  const contentEncoding = upstream.headers.get("content-encoding") || "";
  if (
    (!contentEncoding || contentEncoding.toLowerCase() === "identity") &&
    (upstream.status === 206 || contentType.toLowerCase().startsWith("video/"))
  ) {
    const contentLength = upstream.headers.get("content-length");
    if (contentLength) outHeaders.set("content-length", contentLength);
  }

  const setCookies =
    typeof upstream.headers.getSetCookie === "function"
      ? upstream.headers.getSetCookie()
      : [];
  for (const cookie of setCookies) {
    outHeaders.append("set-cookie", cookie);
  }

  // Edge-cache public GET /api/catalog briefly when response is clean & cookie-free
  if (
    req.method === "GET" &&
    upstreamPath === "/api/catalog" &&
    upstream.status === 200 &&
    setCookies.length === 0
  ) {
    const upstreamCC = outHeaders.get("cache-control") || "";
    if (!/(no-store|private)/i.test(upstreamCC)) {
      outHeaders.set(
        "Cache-Control",
        "public, max-age=30, s-maxage=120, stale-while-revalidate=600",
      );
    }
  }

  return new Response(req.method === "HEAD" ? null : upstream.body, {
    status: upstream.status,
    headers: outHeaders,
  });
}
