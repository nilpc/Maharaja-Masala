import { getConfiguredApiBase, proxyToApi } from "@/lib/proxy";

export const dynamic = "force-dynamic";

function localHealth(): Response {
  return Response.json(
    {
      ok: true,
      service: "maharaja-masala-web",
      runtime: "cloudflare-workers",
      apiConnected: false,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}

export const GET = (req: Request) =>
  getConfiguredApiBase() ? proxyToApi(req, "/health") : localHealth();

export const HEAD = (req: Request) =>
  getConfiguredApiBase()
    ? proxyToApi(req, "/health")
    : new Response(null, {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      });
