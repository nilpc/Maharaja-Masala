// The Assets binding can omit Content-Length on streams. CI checks these
// lengths against the bundled files so playback can start without buffering.
export const filmSizes = new Map([
  ["/images/spices-mobile.mp4", 2332184],
  ["/images/spices-film.mp4", 4604841],
]);

// Static Assets can ignore Range. Preserve native partial responses when available.
export async function filmResponse(request, asset) {
  if (asset.status !== 200 || request.method !== "GET") return asset;
  const range = /^bytes=(\d*)-(\d*)$/i.exec(request.headers.get("Range") ?? "");
  const size = Number(asset.headers.get("Content-Length")) || filmSizes.get(new URL(request.url).pathname);
  const validator = request.headers.get("If-Range");
  if (!range || !(range[1] || range[2]) || !size || !["identity", null].includes(asset.headers.get("Content-Encoding")) ||
      (validator && validator !== asset.headers.get("ETag") && validator !== asset.headers.get("Last-Modified"))) {
    return asset;
  }

  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start > end) {
    await asset.body?.cancel();
    return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + size } });
  }
  const headers = new Headers(asset.headers);
  headers.set("Accept-Ranges", "bytes");
  headers.set("Content-Range", "bytes " + start + "-" + end + "/" + size);
  headers.set("Content-Length", String(end - start + 1));
  // Stream normal playback. Only seeks into these two small static films need slicing.
  const body = start === 0 && end === size - 1
    ? asset.body
    : new Uint8Array(await asset.arrayBuffer(), start, end - start + 1);
  return new Response(body, { status: 206, headers });
}
