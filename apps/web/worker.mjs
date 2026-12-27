import next from "./.open-next/worker.js";
import { filmResponse } from "./film-range.mjs";
export * from "./.open-next/worker.js";

export default {
  ...next,
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if ((request.method === "GET" || request.method === "HEAD") &&
        (path === "/images/spices-film.mp4" || path === "/images/spices-mobile.mp4")) {
      return filmResponse(request, await env.ASSETS.fetch(request));
    }
    return next.fetch(request, env, ctx);
  },
};
