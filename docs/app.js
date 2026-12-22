"use strict";
/* Ticket Count Dashboard - prototype. Plain JS + d3 (loaded from CDN). Data lives in ./data/*.csv */

const FAMILIES = ["House", "Bass", "Trance", "Hard Dance", "Techno", "Big Room"]; // ordered by color group: blues, teals, purples
// two shades each of blue (House, Bass), teal (Trance, Hard Dance) and purple (Techno, Big Room)
const FAMILY_COLOR = { House: "var(--s1)", Bass: "var(--s2)", Trance: "var(--s3)", "Hard Dance": "var(--s5)", Techno: "var(--s4)", "Big Room": "var(--s6)" };
const BANDS = [
  { id: "xs", label: "Under 1,000", min: 0, max: 999 },
  { id: "s", label: "1,000 - 2,499", min: 1000, max: 2499 },
  { id: "m", label: "2,500 - 7,499", min: 2500, max: 7499 },
  { id: "l", label: "7,500+", min: 7500, max: 1e9 },
];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MIN_SHOWS_ST = 3; // minimum shows for a sell-through ranking

const fmtInt = d3.format(",");
const fmtPct = v => (v * 100).toFixed(1) + "%";
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = (s, el = document) => el.querySelector(s);

let D = null; // loaded data
const SUBFAM = new Map(); // subgenre -> genre family
const FS = {   // per-page filter state (kept while you move between pages)
  overview: { vm: "tickets", mm: "tickets", gt: "venue", gg: "all", sort: { venue: ["shows", -1], market: ["shows", -1] } },
  map: { genre: "all", artist: "all", cap: new Set(), mode: "venue", sel: null },
  trends: { genre: "all", artist: "all", market: "all", group: "total", pace: "cum" },
  artists: { genre: "all", city: "all", cap: new Set(), metric: "tickets" },
};
let cleanup = [];

/* ---------------- data ---------------- */
function parseCSV(text) {
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
    else if (c !== "\r") cur += c;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  const [h, ...b] = rows;
  return b.filter(r => r.length === h.length).map(r => Object.fromEntries(h.map((k, i) => [k, r[i]])));
}
const getText = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u + " " + r.status); return r.text(); };

async function loadData() {
  const [sh, wk, ve, ar, geo] = await Promise.all([
    getText("data/shows_flat.csv"), getText("data/weekly_sales_long.csv"), getText("data/venues.csv"),
    getText("data/artists.csv"), getText("data/basemap.geojson"),
  ]);
  const shows = parseCSV(sh).map(r => ({
    id: r.show_id, date: r.show_date, month: +r.show_date.slice(5, 7) - 1, artist: r.artist_name, sub: r.primary_subgenre,
    family: r.genre_family, venue: r.venue_name, market: r.market, city: r.city, capacity: +r.capacity, tickets: +r.tickets_sold,
    st: +r.sell_through_pct / 100, sold_out: r.sold_out === "True", lat: +r.latitude, lon: +r.longitude,
  }));
  const weekly = new Map();
  for (const r of parseCSV(wk)) {
    if (!weekly.has(r.show_id)) weekly.set(r.show_id, []);
    weekly.get(r.show_id).push({ cum: +r.cumulative_tickets, add: +r.new_tickets });
  }
  const venues = parseCSV(ve).map(r => ({ id: r.venue_id, name: r.venue_name, market: r.market, city: r.city, prov: r.province, type: r.venue_type, capacity: +r.capacity, lat: +r.latitude, lon: +r.longitude }));
  const artists = parseCSV(ar).map(r => ({ name: r.artist_name, sub: r.primary_subgenre, family: r.genre_family, tier: +r.popularity_tier }));
  artists.forEach(a => SUBFAM.set(a.sub, a.family));
  const marketCount = d3.rollup(shows, v => v.length, s => s.market);
  const topMarkets = [...marketCount].sort((a, b) => b[1] - a[1]).slice(0, 5).map(d => d[0]);
  return { shows, weekly, venues, artists, geo: JSON.parse(geo), topMarkets };
}

/* ---------------- helpers ---------------- */
const bandOf = c => BANDS.find(b => c >= b.min && c <= b.max).id;
function genreMatch(s, g) {
  if (g === "all") return true;
  return g.startsWith("fam:") ? s.family === g.slice(4) : s.sub === g.slice(4);
}
function capMatch(s, set) { return set.size === 0 || set.has(bandOf(s.capacity)); }

function aggregate(rows, keyFn) {
  const m = new Map();
  for (const s of rows) {
    const k = keyFn(s);
    let a = m.get(k);
    if (!a) { a = { key: k, shows: 0, tickets: 0, cap: 0, sellouts: 0, subs: new Map(), fams: new Map(), first: s }; m.set(k, a); }
    a.shows++; a.tickets += s.tickets; a.cap += s.capacity; a.sellouts += s.sold_out ? 1 : 0;
    a.subs.set(s.sub, (a.subs.get(s.sub) || 0) + 1); a.fams.set(s.family, (a.fams.get(s.family) || 0) + 1);
  }
  for (const a of m.values()) {
    a.st = a.tickets / a.cap; a.perShow = a.tickets / a.shows;
    const ranked = [...a.subs].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
    a.top = ranked[0][0]; a.topN = ranked[0][1]; a.share = a.topN / a.shows; a.genres = ranked;
    a.fam = SUBFAM.get(a.top) || a.first.family;
  }
  return [...m.values()];
}
const METRICS = {
  tickets: { label: "Tickets sold", get: a => a.tickets, fmt: fmtInt },
  st: { label: "Sell-through", get: a => a.st, fmt: fmtPct },
  perShow: { label: "Tickets per show", get: a => a.perShow, fmt: v => fmtInt(Math.round(v)) },
};

/* tooltip */
const tip = $("#tip");
function showTip(html, ev) {
  tip.innerHTML = html; tip.hidden = false;
  const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
  let x = ev.clientX + pad, y = ev.clientY + pad;
  if (x + w > innerWidth - 8) x = ev.clientX - w - pad;
  if (y + h > innerHeight - 8) y = ev.clientY - h - pad;
  tip.style.left = Math.max(8, x) + "px"; tip.style.top = Math.max(8, y) + "px";
}
const hideTip = () => { tip.hidden = true; };

function observe(host, fn) {
  const ro = new ResizeObserver(() => fn());
  ro.observe(host); cleanup.push(() => ro.disconnect());
}
function seg(options, value, onPick) {
  const wrap = document.createElement("div"); wrap.className = "seg"; wrap.setAttribute("role", "group");
  for (const [v, l] of options) {
    const b = document.createElement("button"); b.type = "button"; b.textContent = l; b.setAttribute("aria-pressed", v === value);
    b.onclick = () => { wrap.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", "false")); b.setAttribute("aria-pressed", "true"); onPick(v); };
    wrap.appendChild(b);
  }
  return wrap;
}

/* ---------------- filter bar ---------------- */
function genreGroups() {
  const out = [];
  for (const f of FAMILIES) {
    const subs = [...new Set(D.artists.filter(a => a.family === f).map(a => a.sub))].sort();
    if (!subs.length) continue;
    out.push({ group: f, items: [{ v: "fam:" + f, l: `All ${f}` }, ...subs.map(s => ({ v: "sub:" + s, l: s }))] });
  }
  return out;
}
const artistOptions = () => D.artists.map(a => ({ v: a.name, l: `${a.name} - ${a.sub}` }));
const marketOptions = () => [...new Set(D.venues.map(v => v.market))].sort().map(m => ({ v: m, l: m }));

function filterBar(f, defs, onChange, countFn) {
  const box = document.createElement("div"); box.className = "card filters";
  const count = document.createElement("span"); count.className = "count";
  const refreshCount = () => { count.textContent = countFn(); };
  for (const d of defs) {
    const field = document.createElement("div"); field.className = "field";
    if (d.type === "select") {
      const id = "f-" + d.k;
      field.innerHTML = `<label for="${id}">${esc(d.label)}</label>`;
      const sel = document.createElement("select"); sel.id = id;
      sel.innerHTML = `<option value="all">${esc(d.all)}</option>` + (d.groups
        ? d.groups.map(g => `<optgroup label="${esc(g.group)}">${g.items.map(i => `<option value="${esc(i.v)}">${esc(i.l)}</option>`).join("")}</optgroup>`).join("")
        : d.options.map(i => `<option value="${esc(i.v)}">${esc(i.l)}</option>`).join(""));
      sel.value = f[d.k];
      sel.onchange = () => { f[d.k] = sel.value; onChange(); refreshCount(); };
      field.appendChild(sel);
    } else if (d.type === "chips") {
      field.innerHTML = `<span class="lab">${esc(d.label)}</span>`;
      const chips = document.createElement("div"); chips.className = "chips";
      for (const b of BANDS) {
        const btn = document.createElement("button"); btn.type = "button"; btn.textContent = b.label; btn.setAttribute("aria-pressed", f[d.k].has(b.id));
        btn.onclick = () => {
          f[d.k].has(b.id) ? f[d.k].delete(b.id) : f[d.k].add(b.id);
          btn.setAttribute("aria-pressed", f[d.k].has(b.id)); onChange(); refreshCount();
        };
        chips.appendChild(btn);
      }
      field.appendChild(chips);
    }
    box.appendChild(field);
  }
  const sp = document.createElement("span"); sp.className = "grow"; box.appendChild(sp);
  const reset = document.createElement("button"); reset.type = "button"; reset.className = "link"; reset.textContent = "Reset filters";
  reset.onclick = () => {
    for (const d of defs) { if (d.type === "select") f[d.k] = "all"; else f[d.k].clear(); }
    box.querySelectorAll("select").forEach(s => (s.value = "all"));
    box.querySelectorAll(".chips button").forEach(b => b.setAttribute("aria-pressed", "false"));
    onChange(); refreshCount();
  };
  box.append(count, reset);
  refreshCount();
  return box;
}

/* ---------------- shared chart pieces ---------------- */
function barList(host, rows, { max, colorFn } = {}) {
  host.innerHTML = "";
  if (!rows.length) { host.innerHTML = `<div class="empty">No data for these filters.</div>`; return; }
  const mx = max || d3.max(rows, r => r.value) || 1;
  const wrap = document.createElement("div"); wrap.className = "bars";
  rows.forEach((r, i) => {
    const el = document.createElement("div"); el.className = "brow";
    el.innerHTML = `<div class="nm"><b><span class="rk">${i + 1}</span>${esc(r.label)}</b><span>${esc(r.sub || "")}</span></div>
      <div class="track"><div class="bar" style="width:${Math.max(1, (r.value / mx) * 100)}%;${colorFn ? "background:" + colorFn(r) : ""}"></div></div>
      <div class="val">${esc(r.display)}</div>`;
    el.onmousemove = ev => showTip(r.tip, ev); el.onmouseleave = hideTip;
    wrap.appendChild(el);
  });
  host.appendChild(wrap);
}

function lineChart(host, cfg) {
  host.innerHTML = "";
  const { series, xLabels, xTickEvery = 1, yFmt, yMax, height = 300, extraTicks = [] } = cfg;
  if (!series.length) { host.innerHTML = `<div class="empty">No shows match these filters.</div>`; return; }
  const w = Math.max(300, host.clientWidth), h = height, m = { t: 10, r: 14, b: 32, l: 54 };
  const n = xLabels.length;
  const x = d3.scaleLinear([0, n - 1], [m.l, w - m.r]);
  const top = yMax != null ? yMax : d3.max(series, s => d3.max(s.values)) * 1.08 || 1;
  const y = d3.scaleLinear([0, top], [h - m.b, m.t]).nice(5);
  const svg = d3.select(host).append("svg").attr("viewBox", `0 0 ${w} ${h}`).attr("height", h);
  const g = svg.append("g");
  const ticks = y.ticks(5);
  g.selectAll("line.gridline").data(ticks).join("line").attr("class", "gridline").attr("x1", m.l).attr("x2", w - m.r).attr("y1", d => y(d)).attr("y2", d => y(d));
  const ax = g.append("g").attr("class", "axis");
  ax.selectAll("text.y").data(ticks).join("text").attr("class", "y").attr("x", m.l - 8).attr("y", d => y(d) + 4).attr("text-anchor", "end").text(d => yFmt(d));
  const showX = i => i % xTickEvery === 0 || extraTicks.includes(i);
  ax.selectAll("text.x").data(d3.range(n).filter(showX)).join("text").attr("class", "x").attr("x", d => x(d)).attr("y", h - 10).attr("text-anchor", "middle").text(d => xLabels[d]);
  const line = d3.line().x((v, i) => x(i)).y(v => y(v)).curve(cfg.smooth ? d3.curveMonotoneX : d3.curveLinear);
  for (const s of series) {
    g.append("path").attr("d", line(s.values)).attr("fill", "none").style("stroke", s.color).attr("stroke-width", 2).attr("stroke-linejoin", "round").attr("stroke-linecap", "round");
    if (n <= 14) g.selectAll(null).data(s.values).join("circle").attr("cx", (v, i) => x(i)).attr("cy", v => y(v)).attr("r", 3.5).style("fill", s.color).style("stroke", "var(--surface)").attr("stroke-width", 2);
  }
  const cross = g.append("line").attr("y1", m.t).attr("y2", h - m.b).style("stroke", "var(--text-2)").attr("stroke-dasharray", "3 3").attr("opacity", 0);
  const dots = g.selectAll("circle.hv").data(series).join("circle").attr("class", "hv").attr("r", 5).style("fill", s => s.color).style("stroke", "var(--surface)").attr("stroke-width", 2).attr("opacity", 0);
  g.append("rect").attr("x", m.l).attr("y", m.t).attr("width", w - m.l - m.r).attr("height", h - m.t - m.b).attr("fill", "transparent")
    .on("pointermove", ev => {
      const [px] = d3.pointer(ev); const i = Math.max(0, Math.min(n - 1, Math.round(x.invert(px))));
      cross.attr("x1", x(i)).attr("x2", x(i)).attr("opacity", 1);
      dots.attr("cx", x(i)).attr("cy", s => y(s.values[i])).attr("opacity", 1);
      const rows = series.slice().sort((a, b) => b.values[i] - a.values[i]);
      showTip(`<div class="m">${esc(cfg.tipTitle ? cfg.tipTitle(i) : xLabels[i])}</div>` + rows.map(s =>
        `<div class="r"><span><i class="sw" style="background:${s.color}"></i>${esc(s.label)}</span><span>${esc(yFmt(s.values[i], true))}</span></div>`).join(""), ev);
    })
    .on("pointerleave", () => { cross.attr("opacity", 0); dots.attr("opacity", 0); hideTip(); });
}

function chartCard({ title, sub, controls }) {
  const card = document.createElement("div"); card.className = "card";
  card.innerHTML = `<div class="card-h"><div><h3>${esc(title)}</h3><div class="sub">${esc(sub || "")}</div></div><div class="ctl"></div></div>
    <div class="legend"></div><div class="chart"></div><div class="tw" hidden></div><div class="note"></div>`;
  const ctl = $(".ctl", card);
  for (const c of controls || []) ctl.appendChild(c);
  const tbBtn = document.createElement("button"); tbBtn.type = "button"; tbBtn.className = "link"; tbBtn.textContent = "View as table"; tbBtn.setAttribute("aria-expanded", "false");
  ctl.appendChild(tbBtn);
  const chart = $(".chart", card), tw = $(".tw", card);
  tbBtn.onclick = () => { const open = tw.hidden; tw.hidden = !open; chart.hidden = open; tbBtn.textContent = open ? "View as chart" : "View as table"; tbBtn.setAttribute("aria-expanded", open); };
  ctl.style.display = "flex"; ctl.style.gap = "8px"; ctl.style.alignItems = "center";
  return { card, legend: $(".legend", card), chart, tw, note: $(".note", card) };
}
function fillLegend(el, series) { el.innerHTML = series.length > 1 ? series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.label)}</span>`).join("") : ""; }
function fillTable(el, xLabels, series, fmt, xHead) {
  el.innerHTML = `<table><thead><tr><th>${esc(xHead)}</th>${series.map(s => `<th>${esc(s.label)}</th>`).join("")}</tr></thead><tbody>` +
    xLabels.map((l, i) => `<tr><td>${esc(l)}</td>${series.map(s => `<td>${esc(fmt(s.values[i], true))}</td>`).join("")}</tr>`).join("") + `</tbody></table>`;
}

/* ================= PAGE: Overview ================= */
function renderOverview(root) {
  const f = FS.overview, all = D.shows;
  const total = aggregate(all, () => "all")[0];
  const venues = aggregate(all, s => s.venue), markets = aggregate(all, s => s.market), artists = aggregate(all, s => s.artist);
  const best = (list, key, min = 1) => list.filter(a => a.shows >= min).sort((a, b) => b[key] - a[key])[0];
  const tv = best(venues, "tickets"), tm = best(markets, "tickets"), sv = best(venues, "st", MIN_SHOWS_ST), sm = best(markets, "st", MIN_SHOWS_ST);

  root.innerHTML = `
    <div class="page-head"><div><h2>Year in review</h2><p>Top performing venues and markets across all 2026 sample shows.</p></div></div>
    <div class="grid g5">
      <div class="card kpi"><div class="l">Tickets sold</div><div class="v">${fmtInt(total.tickets)}</div><div class="n">excl. comps</div></div>
      <div class="card kpi"><div class="l">Tickets per show</div><div class="v">${fmtInt(Math.round(total.perShow))}</div><div class="n">average</div></div>
      <div class="card kpi"><div class="l">Sell-through</div><div class="v">${fmtPct(total.st)}</div><div class="n">tickets / capacity</div></div>
      <div class="card kpi"><div class="l">Shows</div><div class="v">${total.shows}</div><div class="n">${artists.length} artists &middot; ${venues.length} venues</div></div>
      <div class="card kpi"><div class="l">Sell-outs</div><div class="v">${total.sellouts}</div><div class="n">${fmtPct(total.sellouts / total.shows)} of shows</div></div>
    </div>
    <div class="grid g4 mt">
      <div class="card call"><div class="l">Top venue by tickets</div><div class="v">${esc(tv.key)}</div><div class="n">${fmtInt(tv.tickets)} tickets &middot; ${tv.shows} shows</div></div>
      <div class="card call"><div class="l">Top venue by sell-through</div><div class="v">${esc(sv.key)}</div><div class="n">${fmtPct(sv.st)} &middot; ${sv.shows} shows (min ${MIN_SHOWS_ST})</div></div>
      <div class="card call"><div class="l">Top market by tickets</div><div class="v">${esc(tm.key)}</div><div class="n">${fmtInt(tm.tickets)} tickets &middot; ${tm.shows} shows</div></div>
      <div class="card call"><div class="l">Top market by sell-through</div><div class="v">${esc(sm.key)}</div><div class="n">${fmtPct(sm.st)} &middot; ${sm.shows} shows (min ${MIN_SHOWS_ST})</div></div>
    </div>
    <div class="grid g2 mt">
      <div class="card" id="ov-v"><div class="card-h"><div><h3>Top venues</h3><div class="sub">Top 10 of ${venues.length}</div></div><div class="ctl"></div></div><div class="body"></div><div class="note"></div></div>
      <div class="card" id="ov-m"><div class="card-h"><div><h3>Top markets</h3><div class="sub">All ${markets.length} markets</div></div><div class="ctl"></div></div><div class="body"></div><div class="note"></div></div>
    </div>
    <div class="card mt" id="ov-g"><div class="card-h"><div><h3>Genre programming</h3><div class="sub">Which genre each venue or market books most often (by number of shows)</div></div><div class="ctl" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"></div></div><div class="tw"></div></div>`;

  const metricOpts = Object.entries(METRICS).map(([k, m]) => [k, m.label]);
  const rankCard = (sel, list, stateKey, limit, nameKey) => {
    const card = $(sel, root), body = $(".body", card), note = $(".note", card);
    const draw = () => {
      const M = METRICS[f[stateKey]];
      let rows = list.filter(a => f[stateKey] !== "st" || a.shows >= MIN_SHOWS_ST).sort((a, b) => M.get(b) - M.get(a)).slice(0, limit);
      barList(body, rows.map(a => ({
        label: a.key, value: M.get(a), display: M.fmt(M.get(a)),
        sub: (nameKey === "venue" ? a.first.market + " - " : "") + `${a.shows} show${a.shows > 1 ? "s" : ""} - top: ${a.top}`,
        tip: `<b>${esc(a.key)}</b><div class="m">${nameKey === "venue" ? esc(a.first.market) + " - capacity " + fmtInt(a.first.capacity) : "Market"}</div>
          <div class="r"><span>Tickets sold</span><span>${fmtInt(a.tickets)}</span></div><div class="r"><span>Sell-through</span><span>${fmtPct(a.st)}</span></div>
          <div class="r"><span>Shows</span><span>${a.shows}</span></div>
          <div class="r"><span>Most-booked genre</span><span>${esc(a.top)}</span></div>`,
      })));
      note.textContent = f[stateKey] === "st" ? `Sell-through = tickets sold / total capacity. Ranking includes only entries with at least ${MIN_SHOWS_ST} shows.` : "";
    };
    $(".ctl", card).appendChild(seg(metricOpts, f[stateKey], v => { f[stateKey] = v; draw(); }));
    draw();
  };
  rankCard("#ov-v", venues, "vm", 10, "venue");
  rankCard("#ov-m", markets, "mm", 12, "market");

  // genre programming table
  const gcard = $("#ov-g", root), ctl = $(".ctl", gcard), tw = $(".tw", gcard);
  const drawTable = () => {
    const isV = f.gt === "venue";
    const list = isV ? venues : markets;
    const tops = [...new Set(list.map(a => a.top))].sort();
    if (f.gg !== "all" && !tops.includes(f.gg)) f.gg = "all";
    const sel = ctl.querySelector("select"); sel.innerHTML = `<option value="all">Most-booked genre: all</option>` + tops.map(t => `<option ${t === f.gg ? "selected" : ""}>${esc(t)}</option>`).join("");
    sel.value = f.gg;
    const [sk, sd] = f.sort[f.gt];
    const cols = [
      ["name", isV ? "Venue" : "Market", a => a.key, true], ...(isV ? [["market", "Market", a => a.first.market, true]] : []),
      ["shows", "Shows", a => a.shows], ["top", "Most-booked genre", a => a.top, true], ["share", "Share of shows", a => a.share],
      ["tickets", "Tickets", a => a.tickets], ["st", "Sell-through", a => a.st],
    ];
    const rows = list.filter(a => f.gg === "all" || a.top === f.gg);
    const col = cols.find(c => c[0] === sk) || cols[0];
    rows.sort((a, b) => { const x = col[2](a), y = col[2](b); return (typeof x === "string" ? x.localeCompare(y) : x - y) * sd; });
    tw.innerHTML = `<table><thead><tr>${cols.map(c => `<th class="${c[3] ? "l" : ""}" aria-sort="${c[0] === sk ? (sd > 0 ? "ascending" : "descending") : "none"}"><button type="button" data-k="${c[0]}">${esc(c[1])}${c[0] === sk ? (sd > 0 ? " ▲" : " ▼") : ""}</button></th>`).join("")}</tr></thead><tbody>` +
      rows.map(a => `<tr><td>${esc(a.key)}</td>${isV ? `<td class="l">${esc(a.first.market)}</td>` : ""}<td>${a.shows}</td>
        <td class="l"><i class="sw" style="background:${FAMILY_COLOR[a.fam]}"></i>${esc(a.top)}</td>
        <td><span class="minibar" style="width:${Math.round(a.share * 60)}px"></span>${fmtPct(a.share)}</td><td>${fmtInt(a.tickets)}</td><td>${fmtPct(a.st)}</td></tr>`).join("") + `</tbody></table>
      ${rows.length ? "" : `<div class="empty">Nothing matches.</div>`}`;
    tw.querySelectorAll("th button").forEach(b => b.onclick = () => { const k = b.dataset.k; f.sort[f.gt] = [k, k === sk ? -sd : (k === "name" || k === "market" || k === "top" ? 1 : -1)]; drawTable(); });
  };
  ctl.appendChild(seg([["venue", "Venues"], ["market", "Markets"]], f.gt, v => { f.gt = v; drawTable(); }));
  const sel = document.createElement("select"); sel.setAttribute("aria-label", "Filter by most-booked genre"); sel.style.cssText = "padding:6px 8px;border:1px solid var(--border);border-radius:8px;background:var(--surface)";
  sel.onchange = () => { f.gg = sel.value; drawTable(); };
  ctl.appendChild(sel);
  drawTable();
}

/* ================= PAGE: Venue map ================= */
const isDark = () => document.documentElement.dataset.theme === "dark" || (document.documentElement.dataset.theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
function sellRamp() {
  return isDark()
    ? d3.interpolateRgbBasis(["#1757ac", "#338ced", "#84b9f3", "#cce3fd"])
    : d3.interpolateRgbBasis(["#cce3fd", "#6aabf1", "#2370cd", "#0e3d7e"]);
}

function renderMap(root) {
  const f = FS.map;
  root.innerHTML = `<div class="page-head"><div><h2>Venue map</h2><p>Every venue, colored by sell-through. Circle size shows capacity.</p></div><div class="ctl" id="mp-mode"></div></div>
    <div id="mp-filters"></div>
    <div class="maplayout"><div class="card mapwrap"><div id="mp-map"></div>
      <div class="mapctl"><button type="button" id="z-in" aria-label="Zoom in">+</button><button type="button" id="z-out" aria-label="Zoom out">&minus;</button><button type="button" id="z-reset" aria-label="Reset view" title="Reset view">&#8634;</button></div>
      <div class="maplegend"><div>Sell-through</div><div class="ramp" id="ramp"></div><div class="rl"><span>50%</span><span>75%</span><span>100%</span></div><div style="margin-top:4px">Circle size = capacity (venues) or tickets sold (markets). Scroll or pinch to zoom, drag to pan.</div></div></div>
    <div class="grid" style="gap:14px"><div class="card detail" id="mp-detail"></div><div class="card"><div class="card-h"><div><h3>Venues</h3><div class="sub" id="mp-sub"></div></div></div><div class="vlist" id="mp-list"></div></div></div></div>`;

  $("#mp-mode").appendChild(seg([["venue", "Venues"], ["market", "Markets"]], f.mode, v => { f.mode = v; f.sel = null; draw(); }));
  const jump = document.createElement("select"); jump.setAttribute("aria-label", "Zoom to market"); jump.style.cssText = "padding:6px 8px;border:1px solid var(--border);border-radius:8px;background:var(--surface);margin-left:8px";
  jump.innerHTML = `<option value="">Zoom to market...</option>` + marketOptions().map(o => `<option>${esc(o.v)}</option>`).join("");
  $("#mp-mode").appendChild(jump);

  const shown = () => D.shows.filter(s => genreMatch(s, f.genre) && (f.artist === "all" || s.artist === f.artist) && capMatch(s, f.cap));
  const bar = filterBar(f, [
    { k: "genre", label: "Genre", type: "select", all: "All genres", groups: genreGroups() },
    { k: "artist", label: "Artist", type: "select", all: "All artists", options: artistOptions() },
    { k: "cap", label: "Venue capacity", type: "chips" },
  ], () => draw(), () => { const r = shown(); return `${r.length} shows at ${new Set(r.map(s => s.venue)).size} venues`; });
  $("#mp-filters").appendChild(bar);

  const host = $("#mp-map");
  const svg = d3.select(host).append("svg");
  const gAll = svg.append("g");
  const gLand = gAll.append("g"), gMk = gAll.append("g"), gLb = gAll.append("g");
  let proj, W, H, zoom, k = 1, items = [], labels = [];

  const marketPts = () => { const m = d3.group(D.venues, v => v.market); return [...m].map(([name, vs]) => ({ name, lon: d3.mean(vs, v => v.lon), lat: d3.mean(vs, v => v.lat) })); };

  function layout() {
    W = Math.max(320, host.clientWidth); H = Math.round(Math.max(380, Math.min(640, W * 0.62)));
    svg.attr("viewBox", `0 0 ${W} ${H}`).attr("height", H);
    proj = d3.geoConicConformal().parallels([49, 60]).rotate([96, 0]);
    proj.fitExtent([[14, 14], [W - 14, H - 14]], { type: "MultiPoint", coordinates: [[-125.5, 44.2], [-61, 44.2], [-125.5, 54.2], [-61, 54.2]] });
    const path = d3.geoPath(proj);
    gLand.selectAll("path").data(D.geo.features).join("path").attr("class", d => "land" + (d.properties.name === "Canada" ? "" : " other")).attr("d", path);
    zoom = d3.zoom().scaleExtent([1, 60]).translateExtent([[-W * .3, -H * .3], [W * 1.3, H * 1.3]]).on("zoom", e => { gAll.attr("transform", e.transform); k = e.transform.k; scaleMarks(); });
    svg.call(zoom).on("dblclick.zoom", null);
  }
  function scaleMarks() {
    const s = Math.pow(k, 0.65); // marks grow slowly with zoom so clusters separate
    gMk.selectAll("circle").attr("r", d => d.r / s).attr("stroke-width", 1.4 / k);
    gLb.selectAll("text").attr("font-size", 10.5 / k).attr("stroke-width", 3 / k).attr("x", d => d.px + 7 / k).attr("y", d => d.py - 7 / k);
  }
  function flyTo(pts, maxK = 16) {
    const xy = pts.map(p => proj([p.lon, p.lat]));
    const [x0, x1] = d3.extent(xy, p => p[0]), [y0, y1] = d3.extent(xy, p => p[1]);
    const kk = Math.min(maxK, 0.7 / Math.max((x1 - x0) / W, (y1 - y0) / H, 0.001));
    svg.transition().duration(600).call(zoom.transform, d3.zoomIdentity.translate(W / 2, H / 2).scale(Math.max(1, kk)).translate(-(x0 + x1) / 2, -(y0 + y1) / 2));
  }
  jump.onchange = () => { if (!jump.value) return; flyTo(D.venues.filter(v => v.market === jump.value), 14); jump.value = ""; };
  $("#z-in").onclick = () => svg.transition().duration(250).call(zoom.scaleBy, 1.6);
  $("#z-out").onclick = () => svg.transition().duration(250).call(zoom.scaleBy, 1 / 1.6);
  $("#z-reset").onclick = () => svg.transition().duration(400).call(zoom.transform, d3.zoomIdentity);

  function draw() {
    const rows = shown(), isV = f.mode === "venue";
    const ramp = sellRamp(), color = d3.scaleSequential(ramp).domain([0.5, 1]).clamp(true);
    $("#ramp").style.background = `linear-gradient(90deg, ${d3.range(0, 1.01, .25).map(t => ramp(t)).join(",")})`;
    const agg = aggregate(rows, s => isV ? s.venue : s.market);
    const info = isV ? new Map(D.venues.map(v => [v.name, v])) : new Map(marketPts().map(m => [m.name, m]));
    items = agg.map(a => {
      const v = info.get(a.key);
      return { ...a, name: a.key, lon: v.lon, lat: v.lat, capacity: v.capacity, market: v.market || a.key, r: isV ? 3 + 0.095 * Math.sqrt(v.capacity) : 4 + 0.05 * Math.sqrt(a.tickets) };
    }).sort((a, b) => b.r - a.r);
    if (f.sel && !items.find(i => i.name === f.sel)) f.sel = null;

    gMk.selectAll("circle").data(items, d => d.name).join("circle").attr("class", d => "mk" + (d.name === f.sel ? " sel" : ""))
      .attr("cx", d => proj([d.lon, d.lat])[0]).attr("cy", d => proj([d.lon, d.lat])[1])
      .style("fill", d => color(d.st)).attr("fill-opacity", .92)
      .on("pointermove", (ev, d) => showTip(`<b>${esc(d.name)}</b><div class="m">${isV ? esc(d.market) + " - capacity " + fmtInt(d.capacity) : d.shows + " shows at " + new Set(rows.filter(s => s.market === d.name).map(s => s.venue)).size + " venues"}</div>
        <div class="r"><span>Sell-through</span><span>${fmtPct(d.st)}</span></div><div class="r"><span>Tickets sold</span><span>${fmtInt(d.tickets)}</span></div>
        <div class="r"><span>Shows</span><span>${d.shows}</span></div><div class="r"><span>Most-booked genre</span><span>${esc(d.top)}</span></div>`, ev))
      .on("pointerleave", hideTip).on("click", (ev, d) => { f.sel = d.name; draw(); });
    // market labels (always show market names for orientation)
    labels = marketPts().filter(m => !isV ? items.some(i => i.name === m.name) : items.some(i => i.market === m.name)).map(m => ({ ...m, px: proj([m.lon, m.lat])[0], py: proj([m.lon, m.lat])[1] }));
    gLb.selectAll("text").data(labels, d => d.name).join("text").attr("class", "mlabel").text(d => d.name);
    scaleMarks();
    $("#mp-sub").textContent = `${items.length} ${isV ? "venues" : "markets"} - sorted by sell-through`;
    // list
    const list = $("#mp-list"); list.innerHTML = "";
    if (!items.length) list.innerHTML = `<div class="empty">No ${isV ? "venues" : "markets"} match these filters.</div>`;
    items.slice().sort((a, b) => b.st - a.st || b.tickets - a.tickets).forEach(d => {
      const b = document.createElement("button"); b.type = "button"; b.className = "vrow" + (d.name === f.sel ? " sel" : "");
      b.innerHTML = `<b><i class="ds" style="background:${color(d.st)}"></i>${esc(d.name)}</b><span class="pc">${fmtPct(d.st)}</span><span class="m">${isV ? esc(d.market) + " - " : ""}${d.shows} show${d.shows > 1 ? "s" : ""} - ${esc(d.top)}</span><span class="m" style="text-align:right">${fmtInt(d.tickets)} tix</span>`;
      b.onclick = () => { f.sel = d.name; draw(); flyTo(isV ? [d] : D.venues.filter(v => v.market === d.name), isV ? 12 : 10); };
      list.appendChild(b);
    });
    // detail
    const sel = items.find(i => i.name === f.sel), dt = $("#mp-detail");
    if (!sel) dt.innerHTML = `<h3>${isV ? "Venue" : "Market"} details</h3><div class="note">Click a circle or a row to see details.</div>`;
    else dt.innerHTML = `<h3>${esc(sel.name)}</h3><div class="note" style="margin:2px 0 0">${isV ? esc(sel.market) + " - " + esc(D.venues.find(v => v.name === sel.name).type) : "Market"}</div>
      <dl>${isV ? `<dt>Capacity</dt><dd>${fmtInt(sel.capacity)}</dd>` : ""}<dt>Shows (filtered)</dt><dd>${sel.shows}</dd><dt>Tickets sold</dt><dd>${fmtInt(sel.tickets)}</dd><dt>Sell-through</dt><dd>${fmtPct(sel.st)}</dd><dt>Sell-outs</dt><dd>${sel.sellouts}</dd></dl>
      <div class="note" style="margin-top:10px"><b>Genre mix</b></div>${sel.genres.slice(0, 4).map(([g, n]) => `<div class="r" style="display:flex;justify-content:space-between"><span>${esc(g)}</span><span>${n} show${n > 1 ? "s" : ""}</span></div>`).join("")}`;
  }
  layout(); draw();
  let lastW = host.clientWidth;
  observe(host, () => { if (Math.abs(host.clientWidth - lastW) > 4) { lastW = host.clientWidth; layout(); draw(); } });
}

/* ================= PAGE: Sales trends ================= */
function renderTrends(root) {
  const f = FS.trends;
  root.innerHTML = `<div class="page-head"><div><h2>Sales trends</h2><p>Ticket counts over the year and in the weeks leading up to each show.</p></div></div><div id="tr-filters"></div><div class="grid" id="tr-grid"></div>`;
  const shown = () => D.shows.filter(s => genreMatch(s, f.genre) && (f.artist === "all" || s.artist === f.artist) && (f.market === "all" || s.market === f.market));
  const c1 = chartCard({ title: "Tickets sold by month", sub: "Final tickets sold, grouped by the month of the show date", controls: [] });
  const grpSeg = seg([["total", "Total"], ["family", "By genre"], ["market", "By market"]], f.group, v => { f.group = v; update(); });
  $(".ctl", c1.card).prepend(grpSeg);
  const c2 = chartCard({ title: "Sales pace before the show", sub: "From the first weekly count (17 weeks out) to day of show", controls: [] });
  const paceSeg = seg([["cum", "Cumulative % of final"], ["add", "New tickets per week"]], f.pace, v => { f.pace = v; update(); });
  $(".ctl", c2.card).prepend(paceSeg);
  $("#tr-grid").append(c1.card, c2.card);

  const bar = filterBar(f, [
    { k: "genre", label: "Genre", type: "select", all: "All genres", groups: genreGroups() },
    { k: "artist", label: "Artist", type: "select", all: "All artists", options: artistOptions() },
    { k: "market", label: "Market", type: "select", all: "All markets", options: marketOptions() },
  ], () => update(), () => `${shown().length} of ${D.shows.length} shows`);
  $("#tr-filters").appendChild(bar);

  const groupInfo = () => {
    if (f.group === "family") return { keys: FAMILIES, key: s => s.family, color: k => FAMILY_COLOR[k], label: k => k };
    if (f.group === "market") { const keys = [...D.topMarkets, "Other markets"]; return { keys, key: s => D.topMarkets.includes(s.market) ? s.market : "Other markets", color: k => k === "Other markets" ? "var(--other)" : `var(--s${D.topMarkets.indexOf(k) + 1})`, label: k => k }; }
    return { keys: ["All shows"], key: () => "All shows", color: () => "var(--s1)", label: k => k };
  };
  const XL = [...d3.range(17, 0, -1).map(w => w + "w"), "0w", "DOS"];
  const XT = [...d3.range(17, 0, -1).map(w => `${w} weeks before show`), "Final week (to day before)", "Day of show"];

  function update() {
    const rows = shown(), gi = groupInfo(), byKey = d3.group(rows, gi.key);
    const keys = gi.keys.filter(k => byKey.has(k));
    // chart 1
    const s1 = keys.map(k => ({ key: k, label: gi.label(k), color: gi.color(k), values: d3.range(12).map(m => d3.sum(byKey.get(k).filter(s => s.month === m), s => s.tickets)) }));
    fillLegend(c1.legend, s1);
    const draw1 = () => lineChart(c1.chart, { series: s1, xLabels: MONTHS, yFmt: v => fmtInt(Math.round(v)), tipTitle: i => MONTHS[i] + " 2026" });
    draw1(); fillTable(c1.tw, MONTHS, s1, v => fmtInt(Math.round(v)), "Month");
    c1.note.textContent = rows.length ? `Based on ${rows.length} shows. Months are by show date.` : "";
    // chart 2
    const cum = f.pace === "cum";
    const s2 = keys.map(k => {
      const sh = byKey.get(k);
      const values = d3.range(19).map(i => d3.mean(sh, s => { const w = D.weekly.get(s.id); return cum ? w[i].cum / w[18].cum : w[i].add; }));
      return { key: k, label: gi.label(k), color: gi.color(k), values };
    });
    fillLegend(c2.legend, s2);
    const yf = cum ? (v, tt) => (v * 100).toFixed(tt ? 1 : 0) + "%" : (v, tt) => fmtInt(Math.round(v));
    const draw2 = () => lineChart(c2.chart, { series: s2, xLabels: XL, xTickEvery: 4, extraTicks: [17, 18], yFmt: yf, yMax: cum ? 1 : undefined, smooth: true, tipTitle: i => XT[i] });
    draw2(); fillTable(c2.tw, XT, s2, yf, "When");
    c2.note.textContent = rows.length ? (cum ? "Average share of each show's final tickets already sold. 0w = the final week before the show; DOS = day of show." : "Average new tickets per show in each weekly window. 0w = the final week before the show; DOS = day of show.") : "";
    if (!update.ro) { update.ro = true; let lw = c1.chart.clientWidth; observe(c1.chart, () => { if (Math.abs(c1.chart.clientWidth - lw) > 4) { lw = c1.chart.clientWidth; update(); } }); }
  }
  update();
}

/* ================= PAGE: Artists ================= */
function renderArtists(root) {
  const f = FS.artists;
  root.innerHTML = `<div class="page-head"><div><h2>Artists</h2><p>Artists ranked by tickets sold. Filter by genre, city and venue capacity.</p></div><div class="ctl" id="ar-metric"></div></div>
    <div id="ar-filters"></div>
    <div class="grid g2" style="grid-template-columns:minmax(0,.9fr) minmax(0,1.3fr)"><div class="card"><div class="card-h"><div><h3 id="ar-title"></h3><div class="sub" id="ar-sub"></div></div></div><div class="legend" id="ar-legend"></div><div id="ar-bars"></div></div>
    <div class="card"><div class="card-h"><div><h3>Artist table</h3><div class="sub">Same ranking, with more detail</div></div></div><div class="tw" id="ar-table"></div></div></div>`;
  $("#ar-metric").appendChild(seg(Object.entries(METRICS).map(([k, m]) => [k, "Rank by " + m.label.toLowerCase()]), f.metric, v => { f.metric = v; draw(); }));
  const cityOpts = [...new Set(D.venues.map(v => v.city))].sort().map(c => ({ v: c, l: c }));
  const shown = () => D.shows.filter(s => genreMatch(s, f.genre) && (f.city === "all" || s.city === f.city) && capMatch(s, f.cap));
  $("#ar-filters").appendChild(filterBar(f, [
    { k: "genre", label: "Genre", type: "select", all: "All genres", groups: genreGroups() },
    { k: "city", label: "City", type: "select", all: "All cities", options: cityOpts },
    { k: "cap", label: "Venue capacity", type: "chips" },
  ], () => draw(), () => { const r = shown(); return `${new Set(r.map(s => s.artist)).size} artists - ${r.length} shows`; }));
  $("#ar-legend").innerHTML = FAMILIES.map(fm => `<span><i class="b" style="background:${FAMILY_COLOR[fm]}"></i>${esc(fm)}</span>`).join("");

  function draw() {
    const M = METRICS[f.metric];
    const agg = aggregate(shown(), s => s.artist).sort((a, b) => M.get(b) - M.get(a));
    $("#ar-title").textContent = `Ranked by ${M.label.toLowerCase()}`;
    $("#ar-sub").textContent = `${agg.length} artist${agg.length === 1 ? "" : "s"} match - bar color = genre family`;
    barList($("#ar-bars"), agg.map(a => ({
      label: a.key, value: M.get(a), display: M.fmt(M.get(a)), sub: `${a.first.sub} - ${a.shows} show${a.shows > 1 ? "s" : ""}`, fam: a.fam,
      tip: `<b>${esc(a.key)}</b><div class="m">${esc(a.first.sub)} - ${esc(a.fam)}</div><div class="r"><span>Tickets sold</span><span>${fmtInt(a.tickets)}</span></div>
        <div class="r"><span>Sell-through</span><span>${fmtPct(a.st)}</span></div>
        <div class="r"><span>Tickets per show</span><span>${fmtInt(Math.round(a.perShow))}</span></div><div class="r"><span>Shows</span><span>${a.shows}</span></div>`,
    })), { colorFn: r => FAMILY_COLOR[r.fam] });
    $("#ar-table").innerHTML = agg.length ? `<table><thead><tr><th>#</th><th class="l">Artist</th><th>Shows</th><th>Tickets</th><th>Sell-through</th><th>Per show</th></tr></thead><tbody>` +
      agg.map((a, i) => `<tr><td>${i + 1}</td><td class="l"><i class="sw" style="background:${FAMILY_COLOR[a.fam]}"></i><b style="font-weight:600">${esc(a.key)}</b> <span style="color:var(--text-2);font-size:12px">${esc(a.first.sub)}</span></td><td>${a.shows}</td><td>${fmtInt(a.tickets)}</td><td>${fmtPct(a.st)}</td><td>${fmtInt(Math.round(a.perShow))}</td></tr>`).join("") + `</tbody></table>` : `<div class="empty">No artists match these filters.</div>`;
  }
  draw();
}

/* ---------------- router + theme ---------------- */
const PAGE_NOTES = {
  overview: "Rankings reflect simulated ticket counts only. Venue names are real Canadian venues used for realism; capacities are approximate and no venue has hosted, booked or confirmed any of these shows.",
  map: "Venue locations are real, but the shows, sell-through and genre bookings shown at each venue are simulated. The basemap is a simplified outline.",
  trends: "Monthly totals and weekly sales curves (including day-of-show counts) are generated by a simulation, not observed ticket sales.",
  artists: "Artist 1 to Artist 20 are anonymized placeholders. They do not represent any real artist, and the rankings say nothing about any real artist's performance.",
};
function disclaimer(name) {
  const a = document.createElement("aside"); a.className = "disclaimer"; a.setAttribute("aria-label", "Sample data disclaimer");
  a.innerHTML = `<b>Sample data only.</b> All artists, shows, ticket counts and sell-through figures in this prototype are simulated for demonstration. They are not related to any specific artists or to any shows that actually took place in 2026, and should not be used to draw conclusions about real performance.<p>${esc(PAGE_NOTES[name])}</p>`;
  return a;
}
const PAGES = { overview: renderOverview, map: renderMap, trends: renderTrends, artists: renderArtists };
function route() {
  const name = PAGES[location.hash.slice(1)] ? location.hash.slice(1) : "overview";
  cleanup.forEach(fn => { try { fn(); } catch (e) { /* ignore */ } }); cleanup = []; hideTip();
  document.querySelectorAll("#nav a").forEach(a => { a.classList.toggle("on", a.dataset.page === name); a.setAttribute("aria-current", a.dataset.page === name ? "page" : "false"); });
  const root = $("#page"); root.innerHTML = "";
  PAGES[name](root);
  root.appendChild(disclaimer(name));
  document.title = { overview: "Overview", map: "Venue map", trends: "Sales trends", artists: "Artists" }[name] + " - Ticket Count Dashboard";
}
function initTheme() {
  const btn = $("#theme"), modes = ["auto", "light", "dark"];
  let m = "auto"; try { m = localStorage.getItem("tcd-theme") || "auto"; } catch (e) { /* storage unavailable */ }
  const apply = () => { if (m === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = m; btn.textContent = "Theme: " + m; };
  apply();
  btn.onclick = () => { m = modes[(modes.indexOf(m) + 1) % 3]; try { localStorage.setItem("tcd-theme", m); } catch (e) { /* ignore */ } apply(); route(); };
}

(async function init() {
  initTheme();
  try { D = await loadData(); }
  catch (e) { $("#page").innerHTML = `<div class="card"><h3>Couldn't load the data files</h3><p class="note">${esc(e.message)}. If you opened index.html straight from disk, serve the folder instead (for example: <code>python -m http.server</code>) so the browser can read the CSV files.</p></div>`; return; }
  addEventListener("hashchange", route); route();
})();
