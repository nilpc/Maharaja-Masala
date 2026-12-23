async function showReports(panel, api) {
  const dates = new URLSearchParams();
  for (const k of ["from", "to"]) if (param(k)) dates.set(k, param(k));
  const routeFor = (changes) => esc(listUrl(changes));
  const download = (type) =>
    "/api/seller/reports?format=" + type + "&amp;" + esc(dates.toString());
  panel.innerHTML = `<div class="reports"><div class="reports-heading"><h1>Business reports</h1><div id="reportFiles"></div></div>
 <form id="reportPeriod"><label>Orders from<input type="date" name="from" value="${esc(param("from"))}"></label><label>Through<input type="date" name="to" value="${esc(param("to"))}"></label><button class="cta" type="submit">Apply dates</button><a href="/admin?view=reports" class="line">All time</a></form>
 <div id="resultsReport">${listSkeleton("Preparing reports…")}</div></div>`;
  const form = panel.querySelector("form"),
    root = panel.querySelector("#resultsReport");
  form.onsubmit = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const { from, to } = Object.fromEntries(new FormData(form));
    if (from && to && from > to) {
      form.elements.to.setCustomValidity(
        "Choose an end date on or after the start date.",
      );
      form.elements.to.reportValidity();
      return;
    }
    location.assign(listUrl({ from, to, page: null }));
  };
  form.oninput = () => form.elements.to.setCustomValidity("");
  let data;
  try {
    data = await api("seller/reports?" + dates);
  } catch (err) {
    root.innerHTML =
      '<p role="alert">' +
      esc(err.message) +
      '</p><a class="line" href="/admin?view=reports">Reset report</a>';
    return;
  }
  if (!root.isConnected) return;
  const s = data.stats,
    tab =
      data.sections.find((t) => t.key === param("report")) || data.sections[0];
  const fmt = (n) => Number(n).toLocaleString("en-IN");
  const ratio = s.collected ? Math.round((s.settled / s.collected) * 100) : 0;
  panel.querySelector("#reportFiles").innerHTML =
    `<a class="line" href="${download("xlsx")}" download>Excel ↓</a><a class="line" href="${download("pdf")}" download>PDF ↓</a>`;
  const summary = [
    [
      "Net sales",
      moneyIN(s.net),
      moneyIN(s.gross) + " delivered · " + moneyIN(s.refunds) + " refunded",
    ],
    [
      "Orders",
      fmt(s.orders),
      fmt(s.delivered) +
        " delivered · " +
        fmt(s.buyers) +
        (s.buyers === 1 ? " buyer" : " buyers"),
    ],
    ["COD collected", moneyIN(s.collected), moneyIN(s.settled) + " settled"],
    ["COD outstanding", moneyIN(s.due), "Awaiting partner settlement"],
  ];
  const page = validPage(tab.rows.length, 12),
    start = (page - 1) * 12,
    controls = pager(start, tab.rows.length, 12);
  function cell(v, i) {
    const value = tab.money.includes(i)
      ? moneyIN(v)
      : typeof v === "number"
        ? fmt(v)
        : esc(v || "—");
    return tab.key === "outstanding" && i === 0
      ? '<a class="line" href="/admin?q=' +
          encodeURIComponent(v) +
          '">' +
          value +
          "</a>"
      : value;
  }
  const rows = tab.rows.slice(start, start + 12);
  root.innerHTML = `<p class="report-caption">${esc(data.scope)} · Both downloads include all sections</p>
 <dl class="report-kpis">${summary.map(([label, value, note]) => "<div><dt>" + label + "</dt><dd>" + value + "</dd><dd>" + note + "</dd></div>").join("")}</dl>
 ${s.collected ? `<div class="cash-meter"><span>${ratio}% of COD settled</span><progress value="${s.settled}" max="${s.collected}" aria-label="Partner settlement"></progress><a href="${routeFor({ report: "outstanding", page: null })}">Review outstanding cash</a></div>` : ""}
 <div class="report-tabs" role="navigation" aria-label="Report sections">${data.sections.map((t) => `<a href="${routeFor({ report: t.key, page: null })}" ${tab === t ? 'aria-current="page"' : ""}>${esc(t.title)}</a>`).join("")}</div>
 <p class="report-caption">${esc(tab.note)}</p>${controls}
 ${
   rows.length
     ? `<table class="business-table" aria-label="${esc(tab.title)}"><thead><tr>${tab.columns.map((c, i) => '<th scope="col" class="' + (typeof rows[0][i] === "number" ? "amount" : "") + '">' + esc(c) + "</th>").join("")}</tr></thead>
 <tbody>${rows.map((r) => "<tr>" + r.map((v, i) => `<td data-label="${esc(tab.columns[i])}" class="${typeof v === "number" ? "amount" : ""}">${cell(v, i)}</td>`).join("") + "</tr>").join("")}</tbody></table>`
     : `<p class="report-empty">${tab.key === "outstanding" && s.orders ? "No outstanding cash for these orders." : "No matching records. Try a wider date range."}</p>`
 }${controls}`;
}
