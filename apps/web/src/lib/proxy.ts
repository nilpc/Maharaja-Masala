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

export async function proxyToApi(
  req: Request,
  upstreamPath: string,
): Promise<Response> {
  const base = (
    process.env.API_INTERNAL_URL || "http://127.0.0.1:4000"
  ).replace(/\/+$/, "");
  const search = new URL(req.url).search;
  const headers = new Headers();

  req.headers.forEach((value, key) => {
    if (!SKIP_REQ_HEADERS.has(key.toLowerCase())) {
      headers.set(key, value);
    }
  });
  headers.set("accept-encoding", "identity");

  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const upstream = await fetch(`${base}${upstreamPath}${search}`, {
    method: req.method,
    headers,
    body: hasBody ? await req.arrayBuffer() : undefined,
    redirect: "manual",
  });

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

  return new Response(
    req.method === "HEAD" ? null : await upstream.arrayBuffer(),
    {
      status: upstream.status,
      headers: outHeaders,
    },
  );
}
