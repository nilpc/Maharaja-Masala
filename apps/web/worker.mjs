import next from "./.open-next/worker.js";
import { filmResponse, filmSizes } from "./film-range.mjs";
export * from "./.open-next/worker.js";

export default {
  ...next,
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if ((request.method === "GET" || request.method === "HEAD") &&
        filmSizes.has(path)) {
      return filmResponse(request, await env.ASSETS.fetch(request));
    }
    return next.fetch(request, env, ctx);
  },
};
