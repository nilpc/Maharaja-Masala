const shopRoutes = (() => {
  const routes = {
    "": "home",
    products: "products",
    "our-story": "about",
    contact: "contact",
    bulk: "bulk",
    recipes: "recipes",
    quality: "quality",
    guide: "guide",
    faq: "faq",
    terms: "terms",
    privacy: "privacy",
    shipping: "shipping",
    "products/ground-spices": "category-0",
    "products/whole-spices": "category-1",
    "products/dry-chillies": "category-2",
    "products/besan-flours": "category-3",
  };
  for (let i = 0; i < 12; i++) routes["recipes/" + (i + 1)] = "recipe-" + i;
  const privateRoutes = {
    account: "account",
    admin: "admin",
    deliveries: "deliveries",
    "delivery-team": "delivery-team",
    wishlist: "saved",
    cart: "cart",
  };
  const paths = { ...routes, ...privateRoutes };
  const byId = Object.fromEntries(
    Object.entries(paths).map(([k, v]) => [v, "/" + k]),
  );
  function path(id) {
    if (Object.hasOwn(byId, id)) return byId[id];
    if (/^item-[a-z0-9-]+$/.test(id)) return "/products/" + id.slice(5);
    return null;
  }
  function id(key) {
    if (Object.hasOwn(paths, key)) return paths[key];
    if (/^products\/[a-z0-9-]+$/.test(key)) return "item-" + key.slice(9);
    return "missing";
  }
  return { routes, privateRoutes, path, id };
})();
if (typeof module !== "undefined") module.exports = shopRoutes;
