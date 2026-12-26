import { proxyToApi } from "@/lib/proxy";

export const dynamic = "force-dynamic";

const handler = (req: Request) => proxyToApi(req, new URL(req.url).pathname);

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
export const OPTIONS = handler;
export const HEAD = handler;
