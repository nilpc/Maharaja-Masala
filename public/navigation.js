function param(name) {
  return new URLSearchParams(location.search).get(name) || "";
}
function pageNumber() {
  const n = Number(param("page"));
  return Number.isSafeInteger(n) && n >= 1 && n <= 200000 ? n : 1;
}
function listUrl(changes = {}, base = location.href) {
  const url = new URL(base, location.origin);
  url.hash = "";
  for (const [key, value] of Object.entries(changes)) {
    if (
      value == null ||
      value === "" ||
      (key === "page" && Number(value) === 1)
    )
      url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  return url.pathname + url.search;
}
function remember(changes, replace = false) {
  const next = listUrl(changes);
  if (next !== location.pathname + location.search)
    window.history[replace ? "replaceState" : "pushState"]({}, "", next);
}
function currentView() {
  const hash = location.hash.slice(1);
  if (hash === "distributor") {
    history.replaceState({}, "", "/contact?topic=distributor");
    return "contact";
  }
  if (hash && hash !== "main") {
    const target = shopRoutes.path(hash);
    if (!target) return "missing";
    history.replaceState({}, "", target + location.search);
  }
  return shopRoutes.id(location.pathname.slice(1));
}
function publicLinks(root = document) {
  if (!root?.querySelectorAll) return;
  for (const a of root.querySelectorAll('a[href^="#"]')) {
    const id = a.getAttribute("href").slice(1),
      path = shopRoutes.path(id);
    if (path) {
      a.dataset.route = id;
      a.setAttribute("href", path);
    }
  }
}
function pageStart(size = 50) {
  return (pageNumber() - 1) * size;
}
function validPage(total, size = 50) {
  const pages = Math.max(1, Math.ceil(total / size)),
    page = Math.min(pageNumber(), pages);
  if (param("page") && String(page) !== param("page")) remember({ page }, true);
  return page;
}
function pager(offset, total, size = 50, base = location.href) {
  if (total <= size) return "";
  const n = offset / size + 1,
    end = Math.ceil(total / size);
  const link = (p, label) =>
    p < 1 || p > end
      ? '<span aria-disabled="true">' + label + "</span>"
      : p === n
        ? '<span aria-current="page">' + p + "</span>"
        : '<a href="' +
          esc(listUrl({ page: p }, base)) +
          '" aria-label="' +
          (typeof label === "number" ? "Page " + p : label) +
          '">' +
          label +
          "</a>";
  let links = "",
    previous = 0;
  for (const i of [...new Set([1, n - 1, n, n + 1, end])]
    .filter((i) => i >= 1 && i <= end)
    .sort((a, b) => a - b)) {
    if (i > previous + 1) links += '<span class="pg-gap">…</span>';
    links += link(i, i);
    previous = i;
  }
  return (
    '<div class="page-strip"><span>' +
    (offset + 1 === total
      ? total
      : offset + 1 + "–" + Math.min(offset + size, total)) +
    " of " +
    total +
    '</span><div role="navigation" aria-label="Pagination">' +
    link(n - 1, "Previous") +
    "<div>" +
    links +
    "</div><strong>" +
    n +
    " / " +
    end +
    "</strong>" +
    link(n + 1, "Next") +
    "</div></div>"
  );
}
function pagedItems(items, display, size, base) {
  const page = validPage(items.length, size),
    start = (page - 1) * size;
  return (
    (route === "admin" ? pager(start, items.length, size, base) : "") +
    display(items.slice(start, start + size)) +
    pager(start, items.length, size, base)
  );
}
function adminView() {
  const view = param("view");
  return [
    "enquiries",
    "overview",
    "reports",
    "partner-report",
    "catalog",
    "customers",
    "activity",
    "settings",
  ].includes(view)
    ? view
    : "orders";
}
function restoreSeller() {
  const nav = document.querySelector("#sellerViews");
  if (!nav) return;
  const view = adminView();
  const label =
    view === "orders"
      ? "Orders"
      : view
          .split("-")
          .map((w) => w[0].toUpperCase() + w.slice(1))
          .join(" ");
  document.title = label + " · Admin | Maharaja Masala";
  if (view !== "orders") {
    const button = [...nav.querySelectorAll("button")].find(
      (b) => b.textContent.toLowerCase().replaceAll(" ", "-") === view,
    );
    if (button) button.click();
  }
}
function jumpToList(root) {
  if (pageNumber() > 1 && root?.isConnected)
    root.scrollIntoView({ block: "start" });
}

document.addEventListener(
  "click",
  (e) => {
    const button = e.target.closest("#sellerViews button");
    if (!button) return;
    const view = button.textContent.toLowerCase().trim().replaceAll(" ", "-");
    if (view === adminView()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    location.assign(
      view === "orders" ? "/admin" : "/admin?view=" + encodeURIComponent(view),
    );
  },
  true,
);
