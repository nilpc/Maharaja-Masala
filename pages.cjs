const fs = require("fs"),
  path = require("path"),
  crypto = require("node:crypto");

function computeAssetVersion(root = path.join(__dirname, "public")) {
  const hash = crypto.createHash("sha256");
  for (const sub of ["", "images", "fonts"]) {
    const dir = path.join(root, sub);
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, entry);
      const stat = fs.statSync(full);
      if (stat.isFile()) {
        hash.update(`${sub}/${entry}:${stat.size}:${Math.trunc(stat.mtimeMs)}\n`);
      }
    }
  }
  return hash.digest("hex").slice(0, 8);
}

function mountPages(
  app,
  ops,
  origin,
  prod,
  one,
  db,
  assetVersion = computeAssetVersion(),
) {
  const html = fs.readFileSync(
    path.join(__dirname, "public", "index.html"),
    "utf8",
  );
  const versionedHtml = html
    .replace(
      /(<link[^>]+href=")((?:fonts\/)?[\w.-]+\.(?:css|woff2))(")/g,
      `$1$2?v=${assetVersion}$3`,
    )
    .replace(
      /(<script[^>]+src=")([\w.-]+\.js)(")/g,
      `$1$2?v=${assetVersion}$3`,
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
      !/^[/\\]/.test(key)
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
    const homePreload =
      route === "home"
        ? '<link rel="preload" as="image" href="images/motion-poster.webp?v=' +
          assetVersion +
          '" media="(min-width: 761px)"><link rel="preload" as="image" href="images/mob-cover.webp?v=' +
          assetVersion +
          '" media="(max-width: 760px)">'
        : "";
    if (Object.hasOwn(privateRoutes, key)) res.set("Cache-Control", "no-store");
    res
      .status(route === "missing" ? 404 : 200)
      .type("html")
      .send(
        versionedHtml
          .replace(
            "<head>",
            '<head><base href="/"><meta name="mm-v" content="' +
              assetVersion +
              '"><link rel="preload" href="/api/catalog" as="fetch" crossorigin="anonymous">' +
              homePreload +
              '<link rel="canonical" href="' +
              clean(origin + "/" + (route === "missing" ? "" : key)) +
              '"><meta property="og:title" content="' +
              title +
              '"><meta property="og:image" content="' +
              clean(image) +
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
}

module.exports = { mountPages, computeAssetVersion };

