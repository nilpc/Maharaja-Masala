import { CATEGORY_META, RECIPES } from "@maharaja/shared";
import { AppError, assertSameOrigin, json, parseCookies } from "./http";
import { runCronTick } from "./mail";
import { handleAuthRoute } from "./routes/auth";
import { handleCatalogRoute, listCatalog } from "./routes/catalog";
import { handleCodRoute } from "./routes/cod";
import { handleDeliveryRoute } from "./routes/delivery";
import { handleEnquiriesRoute } from "./routes/enquiries";
import { handleOrdersRoute } from "./routes/orders";
import { handleReportsRoute } from "./routes/reports";
import type { Env, ReqCtx } from "./types";

function xmlEsc(v: string): string {
  return v
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

async function handleSeoOrHealth(ctx: ReqCtx): Promise<Response | null> {
  const { url, req, env } = ctx;
  const p = url.pathname;
  const m = req.method;

  if ((m === "GET" || m === "HEAD") && p === "/health") {
    let dbOk = false;
    try {
      await env.DB.prepare("SELECT 1 AS ok").first();
      dbOk = true;
    } catch {
      dbOk = false;
    }
    const payload = {
      ok: dbOk,
      service: "maharaja-masala-api",
      runtime: env.MEDIA_BUCKET ? "cloudflare-d1-r2" : "cloudflare-d1",
      db: dbOk,
      r2: Boolean(env.MEDIA_BUCKET),
    };
    if (m === "HEAD") {
      return new Response(null, {
        status: dbOk ? 200 : 503,
        headers: { "Cache-Control": "no-store" },
      });
    }
    return json(payload, { status: dbOk ? 200 : 503 });
  }

  if (m === "GET" && p === "/robots.txt") {
    const origin = (env.APP_ORIGIN || url.origin).replace(/\/+$/, "");
    const body = [
      "User-agent: *",
      "Allow: /",
      "Disallow: /account",
      "Disallow: /admin",
      "Disallow: /cart",
      "Disallow: /deliveries",
      "Disallow: /delivery-team",
      "Disallow: /api/",
      "",
      `Sitemap: ${origin}/sitemap.xml`,
      "",
    ].join("\n");
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=3600, s-maxage=86400",
      },
    });
  }

  if (m === "GET" && p === "/sitemap.xml") {
    const origin = (env.APP_ORIGIN || url.origin).replace(/\/+$/, "");
    const products = await listCatalog(env, false);
    const paths = [
      "/",
      "/products",
      ...CATEGORY_META.map((c) => `/products/${c.slug}`),
      ...products.map((prod) => `/products/${encodeURIComponent(prod.id)}`),
      "/recipes",
      ...RECIPES.map((r) => `/recipes/${r.id + 1}`),
      "/bulk",
      "/guide",
      "/quality",
      "/our-story",
      "/contact",
      "/faq",
      "/shipping",
      "/privacy",
      "/terms",
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((u) => `  <url><loc>${xmlEsc(`${origin}${u}`)}</loc></url>`).join("\n")}\n</urlset>\n`;
    return new Response(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "public, max-age=3600, s-maxage=86400",
      },
    });
  }

  return null;
}

export default {
  async fetch(
    req: Request,
    env: Env,
    executionCtx: ExecutionContext,
  ): Promise<Response> {
    const ctx: ReqCtx = {
      req,
      url: new URL(req.url),
      env,
      ctx: executionCtx,
      cookies: parseCookies(req.headers.get("cookie")),
    };

    let handlersName = "request";
    try {
      assertSameOrigin(ctx);

      const handlers = [
        handleSeoOrHealth,
        handleAuthRoute,
        handleCatalogRoute,
        handleEnquiriesRoute,
        handleOrdersRoute,
        handleDeliveryRoute,
        handleCodRoute,
        handleReportsRoute,
      ];
      for (const h of handlers) {
        handlersName = h.name;
        const res = await h(ctx);
        if (res) return res;
      }

      if (ctx.url.pathname.startsWith("/api/")) {
        const msg = "API route not found.";
        return json({ error: msg, message: msg }, { status: 404 });
      }
      return json({ error: "Not found.", message: "Not found." }, { status: 404 });
    } catch (err) {
      if (err instanceof AppError) {
        return json({ error: err.message, message: err.message }, { status: err.status });
      }
      console.error(
        JSON.stringify({
          event: "cf_api_error",
          requestId: crypto.randomUUID(),
          handler: handlersName,
          type: err instanceof Error ? err.name : "Unknown",
        }),
      );
      const msg = "Something went wrong. Please try again.";
      return json({ error: msg, message: msg }, { status: 500 });
    }
  },

  async scheduled(
    _controller: ScheduledController,
    env: Env,
    executionCtx: ExecutionContext,
  ): Promise<void> {
    executionCtx.waitUntil(runCronTick(env));
  },
} satisfies ExportedHandler<Env>;
