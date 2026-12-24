import { hasApiBackend, proxyToApi } from "@/lib/proxy";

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

export async function GET(req: Request): Promise<Response> {
  return (await hasApiBackend()) ? proxyToApi(req, "/health") : localHealth();
}

export async function HEAD(req: Request): Promise<Response> {
  return (await hasApiBackend())
    ? proxyToApi(req, "/health")
    : new Response(null, {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      });
}
