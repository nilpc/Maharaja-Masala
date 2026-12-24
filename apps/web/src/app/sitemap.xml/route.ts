import { CATEGORY_META, RECIPES, SEED_PRODUCTS } from "@maharaja/shared";
import { getConfiguredApiBase, proxyToApi } from "@/lib/proxy";

export const dynamic = "force-dynamic";

function xmlEscape(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function buildSeedSitemap(origin: string): Response {
  const paths = [
    "/",
    "/products",
    ...CATEGORY_META.map((c) => `/products/${c.slug}`),
    ...SEED_PRODUCTS.map((p) => `/products/${encodeURIComponent(p.id)}`),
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

  const entries = paths
    .map((p) => `  <url><loc>${xmlEscape(`${origin}${p}`)}</loc></url>`)
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;

  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
    },
  });
}

export async function GET(req: Request): Promise<Response> {
  if (getConfiguredApiBase()) {
    const upstream = await proxyToApi(req, "/sitemap.xml");
    if (upstream.status === 200) return upstream;
  }
  return buildSeedSitemap(new URL(req.url).origin);
}
