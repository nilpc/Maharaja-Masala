import { proxyToApi } from "@/lib/proxy";

export const dynamic = "force-dynamic";

export const GET = (req: Request) => proxyToApi(req, "/robots.txt");
