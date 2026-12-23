const fs = require("fs"),
  path = require("path");
module.exports = (app, ops, origin, prod, one, db) => {
  const html = fs.readFileSync(
    path.join(__dirname, "public", "index.html"),
    "utf8",
  );
  const { routes, privateRoutes } = require("./public/routes.js");
  const clean = (s) =>
    s
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll('"', "&quot;");
  app.use(async (req, res, next) => {
    if (req.method !== "GET") return next();
    const key = req.path.slice(1);
    if (
      key &&
      key.endsWith("/") &&
      !key.startsWith("api/") &&
      !key.startsWith("/")
    )
      return res.redirect(
        308,
        "/" + key.replace(/\/+$/, "") + req.url.slice(req.path.length),
      );
    if (key === "become-a-distributor" || key === "distributor")
      return res.redirect(308, "/contact?topic=distributor");
    if (key === "saved") return res.redirect("/wishlist");
    if (key === "health") {
      if (db) await one("SELECT 1");
      return res.json({ ready: true, database: Boolean(db) });
    }
    if (key === "robots.txt")
      return res
        .type("text")
        .send(
          prod
            ? "User-agent: *\nAllow: /\nSitemap: " + origin + "/sitemap.xml"
            : "User-agent: *\nDisallow: /",
        );
    if (key === "sitemap.xml")
      return res
        .type("application/xml")
        .send(
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
            [
              ...Object.keys(routes),
              ...(await ops.catalog()).map((p) => "products/" + p.id),
            ]
              .map((k) => "<url><loc>" + origin + "/" + k + "</loc></url>")
              .join("") +
            "</urlset>",
        );
    if (key === "index.html") return res.redirect("/");
    if (key.startsWith("api/") || key.includes(".")) return next();
    const p =
      !Object.hasOwn(routes, key) && key.startsWith("products/")
        ? (await ops.catalog()).find((p) => "products/" + p.id === key)
        : null;
    const route = p
      ? "item-" + p.id
      : Object.hasOwn(routes, key)
        ? routes[key]
        : Object.hasOwn(privateRoutes, key)
          ? privateRoutes[key]
          : "missing";
    const title = clean(
      (p?.name ||
        (route === "home"
          ? "Spices from Silchar, Assam"
          : route === "missing"
            ? "Page unavailable"
            : key.replaceAll("-", " "))) + " | Maharaja Masala",
    );
    const desc = clean(
      p?.description ||
        "Explore Maharaja Masala " +
          (routes[key] || "spices") +
          " from Silchar, Assam. Request a wholesale quote from Star Food Udyog.",
    );
    const image =
      origin +
      (p
        ? p.image
          ? p.image.startsWith("/")
            ? p.image
            : "/" + p.image
          : "/images/" + p.id + "1080.webp"
        : "/images/motion-poster.webp");
    const ld = {
      "@context": "https://schema.org",
      "@type": p ? "Product" : "Organization",
      name: p?.name || "Maharaja Masala",
      url: origin + req.path,
      image,
      ...(p
        ? { description: p.description, brand: "Maharaja Masala" }
        : { legalName: "Star Food Udyog" }),
    };
    if (Object.hasOwn(privateRoutes, key)) res.set("Cache-Control", "no-store");
    res
      .status(route === "missing" ? 404 : 200)
      .type("html")
      .send(
        html
          .replace(
            "<head>",
            '<head><base href="/"><link rel="canonical" href="' +
              origin +
              "/" +
              (route === "missing" ? "" : key) +
              '"><meta property="og:title" content="' +
              title +
              '"><meta property="og:image" content="' +
              image +
              '"><meta property="og:description" content="' +
              desc +
              '"><script type="application/ld+json">' +
              JSON.stringify(ld).replaceAll("<", "\\u003c") +
              "</script>",
          )
          .replace(/<title>.*?<\/title>/, "<title>" + title + "</title>")
          .replace(
            /<meta name="description"[^>]+>/,
            '<meta name="description" content="' + desc + '">',
          )
          .replace(
            'content="noindex"',
            prod && route !== "missing" && !Object.hasOwn(privateRoutes, key)
              ? 'content="index,follow"'
              : 'content="noindex"',
          )
          .replace("<body>", '<body data-start="' + route + '">'),
      );
  });
};
