import { proxyToApi } from "@/lib/proxy";

export const dynamic = "force-dynamic";

export const GET = (req: Request) => proxyToApi(req, "/health");
export const HEAD = (req: Request) => proxyToApi(req, "/health");
