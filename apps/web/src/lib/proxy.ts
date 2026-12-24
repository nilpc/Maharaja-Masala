import { SEED_PRODUCTS } from "@maharaja/shared";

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
        "Live ordering API is not connected yet. Configure API_INTERNAL_URL to enable quotes, sign-in, and checkout.",
    },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}

export async function proxyToApi(
  req: Request,
  upstreamPath: string,
): Promise<Response> {
  const base = getConfiguredApiBase();
  if (!base) {
    return unconfiguredResponse(req, upstreamPath);
  }

  const search = new URL(req.url).search;
  const headers = new Headers();

  req.headers.forEach((value, key) => {
    if (!SKIP_REQ_HEADERS.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  });
  headers.set("accept-encoding", "identity");

  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  let upstream: Response;
  try {
    upstream = await fetch(`${base}${upstreamPath}${search}`, {
      method: req.method,
      headers,
      body: hasBody ? req.body : undefined,
      redirect: "manual",
      signal: AbortSignal.timeout(20000),
      ...(hasBody ? { duplex: "half" as const } : {}),
    } as RequestInit);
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
