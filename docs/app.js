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
const getText = u => (window.__pre && window.__pre[u]) || fetch(u).then(r => { if (!r.ok) throw new Error(u + " " + r.status); return r.text(); });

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
const OV_METRICS = {
  tickets: { label: "Most tickets", get: a => a.tickets, fmt: v => fmtInt(v), axis: v => d3.format(".2~s")(v) },
  st: { label: "Fullest", get: a => a.st, fmt: v => Math.round(v * 100) + "% full", axis: v => Math.round(v * 100) + "%" },
  perShow: { label: "Biggest crowds", get: a => a.perShow, fmt: v => fmtInt(Math.round(v)) + " avg", axis: v => d3.format(".2~s")(v) },
};
const dateFmt = d3.timeFormat("%b %-d, %Y");
const parseDay = s => new Date(s + "T00:00:00");

function renderOverview(root) {
  const f = FS.overview, all = D.shows;
  if (!f.lineOn) f.lineOn = new Set(D.artists.map(a => a.name));
  if (!f.genreOn) f.genreOn = new Set(FAMILIES);
  if (!f.mapMode) f.mapMode = "venue";
  if (!f.cm) f.cm = "tickets";
  const total = aggregate(all, () => "all")[0];
  const venues = aggregate(all, s => s.venue), cities = aggregate(all, s => s.market), artists = aggregate(all, s => s.artist), genres = aggregate(all, s => s.sub);
  const best = (list, key, min = 1) => list.filter(a => a.shows >= min).sort((a, b) => b[key] - a[key])[0];
  const topCity = best(cities, "tickets"), topVenue = best(venues, "tickets"), fullVenue = best(venues, "st", MIN_SHOWS_ST), topGenre = best(genres, "tickets");

  root.innerHTML = `
    <div class="hero"><h2>How did 2026 go?</h2></div>
    <p class="lead">This year, <b>${artists.length} artists</b> played <b>${total.shows} shows</b> at <b>${venues.length} venues</b> across <b>${cities.length} Canadian cities</b>, selling <b>${fmtInt(total.tickets)} tickets</b>. On average, <b>${Math.round(total.st * 100)}% of seats were filled</b> and <b>${total.sellouts} shows sold out</b>.</p>
    <div class="grid g4">
      <div class="card stat tint" style="--c:var(--s1)"><div class="big">${fmtInt(total.tickets)}</div><div class="what">Tickets sold</div><div class="help">Across every show this year (free comp tickets not counted)</div></div>
      <div class="card stat tint" style="--c:var(--s3)"><div class="big">${Math.round(total.st * 100)}%</div><div class="what">Seats filled</div><div class="help">Tickets sold compared with how many seats were available</div></div>
      <div class="card stat tint" style="--c:var(--s4)"><div class="big">${total.sellouts}</div><div class="what">Sold-out shows</div><div class="help">${Math.round(100 * total.sellouts / total.shows)}% of all shows had no tickets left</div></div>
      <div class="card stat tint" style="--c:var(--s2)"><div class="big">${fmtInt(Math.round(total.perShow))}</div><div class="what">People at the average show</div><div class="help">Tickets sold divided by number of shows</div></div>
    </div>

    <div class="sect"><h3>Standouts</h3><p>The places and sounds that did best this year.</p></div>
    <div class="grid g4">
      <div class="card hl" style="--c:var(--s2)"><span class="bubble">${icon("pin")}</span><div><div class="t">Best city for ticket sales</div><div class="n">${esc(topCity.key)}</div><div class="d">${fmtInt(topCity.tickets)} tickets across ${topCity.shows} shows</div></div></div>
      <div class="card hl" style="--c:var(--s5)"><span class="bubble">${icon("home")}</span><div><div class="t">Venue with the biggest draw</div><div class="n">${esc(topVenue.key)}</div><div class="d">${fmtInt(topVenue.tickets)} tickets across ${topVenue.shows} shows</div></div></div>
      <div class="card hl" style="--c:var(--s6)"><span class="bubble">${icon("trend")}</span><div><div class="t">Fullest venue</div><div class="n">${esc(fullVenue.key)}</div><div class="d">${Math.round(fullVenue.st * 100)}% of seats filled over ${fullVenue.shows} shows</div></div></div>
      <div class="card hl" style="--c:var(--s3)"><span class="bubble">${icon("mic")}</span><div><div class="t">Most popular genre</div><div class="n">${esc(topGenre.key)}</div><div class="d">${fmtInt(topGenre.tickets)} tickets across ${topGenre.shows} shows</div></div></div>
    </div>

    <div class="sect"><h3>Where tickets sold</h3><p>Every venue on the map. Bigger circles sold more tickets, and darker circles filled more of their seats.</p></div>
    <div class="card nohead" id="ov-map"><div class="card-h"><div></div><div class="ctl" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"></div></div><div class="mapbox"><div class="mapsvg"></div>
      <div class="mapctl"><button type="button" class="z-in" aria-label="Zoom in">+</button><button type="button" class="z-out" aria-label="Zoom out">&minus;</button><button type="button" class="z-reset" aria-label="Reset view" title="Reset view">&#8634;</button></div>
      <div class="maplegend"><div>Seats filled</div><div class="ramp"></div><div class="rl"><span>50%</span><span>75%</span><span>100%</span></div><div style="margin-top:4px">Circle size = tickets sold</div></div></div></div>

    <div class="sect"><h3>How did tickets sell through the year?</h3><p>Each line is one artist, adding up ticket sales week by week from January. A line reaches 100% when the artist sold every seat they had for the year.</p></div>
    <div id="ov-lines"></div>

    <div class="sect"><h3>Which artists sold the most?</h3><p>Bars are colored by genre. Click a genre in the index to see only that genre.</p></div>
    <div id="ov-cols"></div>

    <div class="sect"><h3>How each genre did</h3><p>Each icon fills up to match the share of that genre\'s seats that were filled this year. Click a genre to see how each of its artists did.</p></div>
    <div id="ov-g"></div>

    <div class="sect"><h3>Quick guide</h3></div>
    <div class="card"><dl class="gloss">
      <div><dt>Seats filled (or "full")</dt><dd>Tickets sold divided by the venue's capacity. 100% means a sell-out.</dd></div>
      <div><dt>Sold-out show</dt><dd>A show where every seat was sold.</dd></div>
      <div><dt>City (market)</dt><dd>The area a venue serves, such as Toronto or Vancouver.</dd></div>
      <div><dt>Genre</dt><dd>The style of electronic music an artist plays, such as House or Dubstep.</dd></div>
      <div><dt>Comp tickets</dt><dd>Free tickets given away. They are left out of every number here.</dd></div>
    </dl></div>`;

  overviewMap($("#ov-map", root), f, venues, cities);
  artistLines($("#ov-lines", root), f);
  artistColumns($("#ov-cols", root), f);

  genreIcons($("#ov-g", root), f);
}

/* ---- overview: one icon per genre, filled by performance; click to open its artists ---- */
const GENRE_ICONS = {
  "House": `<path d="M32 5 2 31h9v26h16V40h10v17h16V31h9z"/>`,
  "Bass": `<path d="M4 24h12l15-13v42L16 40H4z"/><path d="M41 22a14 14 0 0 1 0 20M50 13a26 26 0 0 1 0 38" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>`,
  "Trance": `<path d="M3 36C9 8 19 8 25 34s16 26 22 0c3-12 8-13 14-4" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`,
  "Hard Dance": `<path d="M37 3 11 37h16l-4 24 30-38H36z"/>`,
  "Techno": `<rect x="6" y="30" width="10" height="28" rx="3"/><rect x="20" y="8" width="10" height="50" rx="3"/><rect x="34" y="20" width="10" height="38" rx="3"/><rect x="48" y="38" width="10" height="20" rx="3"/>`,
  "Big Room": `<path d="M32 4l8 19 21 2-16 14 5 21-18-11-18 11 5-21L3 25l21-2z"/>`,
};
function genreIcons(mount, f) {
  if (!f.gm) f.gm = "tickets";
  if (f.gopen === undefined) f.gopen = null;
  const card = document.createElement("div"); card.className = "card nohead";
  card.innerHTML = `<div class="card-h"><div></div><div class="ctl"></div></div><div class="gicons"></div><div class="gpanel" hidden></div>`;
  mount.appendChild(card);
  const grid = $(".gicons", card), panel = $(".gpanel", card);
  const gid = "gi" + Math.random().toString(36).slice(2, 7);
  const fams = aggregate(D.shows, s => s.family);
  const famStats = FAMILIES.map(fam => fams.find(a => a.key === fam)).filter(Boolean);
  function draw() {
    const frac = a => a.st;
    const list = famStats.slice().sort((a, b) => b.st - a.st);
    grid.innerHTML = list.map((a, i) => {
      const p = Math.max(0, Math.min(1, frac(a))), id = `${gid}-${i}`, open = f.gopen === a.key, col = FAMILY_COLOR[a.key];
      const ic = GENRE_ICONS[a.key] || GENRE_ICONS.House;
      return `<button type="button" class="gi" data-fam="${esc(a.key)}" aria-expanded="${open}" style="--c:${col}">
        <svg viewBox="0 0 64 64" width="84" height="84" role="img" aria-label="${esc(a.key)} icon, ${Math.round(p * 100)}% filled" style="color:${col}">
          <defs><clipPath id="${id}"><rect x="0" y="${(64 * (1 - p)).toFixed(1)}" width="64" height="64"/></clipPath><linearGradient id="${id}g" gradientUnits="userSpaceOnUse" x1="0" y1="64" x2="0" y2="${(64 * (1 - p)).toFixed(1)}"><stop offset="0" stop-color="#fff" stop-opacity=".02"/><stop offset=".55" stop-color="#fff" stop-opacity=".3"/><stop offset="1" stop-color="#fff" stop-opacity="1"/></linearGradient><mask id="${id}m" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64"><rect width="64" height="64" fill="url(#${id}g)"/></mask></defs>
          <g fill="currentColor" opacity=".2">${ic}</g><g fill="currentColor" clip-path="url(#${id})"><g mask="url(#${id}m)">${ic}</g></g>
        </svg>
        <span class="gn">${esc(a.key)}</span>
        <span class="gv">${Math.round(a.st * 100)}% full</span>
        <span class="gs">${fmtInt(a.tickets)} tickets &middot; ${a.shows} shows</span>
        <span class="gx">${open ? "Hide artists" : "See artists"}</span>
      </button>`;
    }).join("");
    drawPanel();
  }
  function drawPanel() {
    const fam = f.gopen; panel.hidden = !fam;
    if (!fam) return;
    const col = FAMILY_COLOR[fam];
    const arts = aggregate(D.shows.filter(s => s.family === fam), s => s.artist).sort((a, b) => b.tickets - a.tickets);
    const maxT = d3.max(arts, a => a.tickets);
    const venuesTop = aggregate(D.shows.filter(s => s.family === fam), s => s.venue).sort((a, b) => b.shows - a.shows || b.tickets - a.tickets).slice(0, 3);
    panel.style.setProperty("--c", col);
    panel.innerHTML = `<div class="gp-h"><h4>${esc(fam)} artists</h4><span>Booked most at ${venuesTop.map(v => esc(v.key)).join(", ")}</span></div>
      <div class="gp-cols"><span>Artist</span><span>Tickets sold</span><span class="r">Seats filled</span><span class="r">Shows</span></div>` +
      arts.map(a => `<div class="gp-row"><span class="nm">${esc(a.key)}<small>${esc(a.first.sub)}</small></span>
        <span class="bar"><i style="width:${(100 * a.tickets / maxT).toFixed(1)}%"></i><b>${fmtInt(a.tickets)}</b></span>
        <span class="r"><span class="st"><i style="width:${Math.round(a.st * 100)}%"></i></span>${Math.round(a.st * 100)}%</span><span class="r">${a.shows}</span></div>`).join("");
  }
  grid.addEventListener("click", e => {
    const b = e.target.closest(".gi"); if (!b) return;
    f.gopen = f.gopen === b.dataset.fam ? null : b.dataset.fam;
    draw();
    if (f.gopen) panel.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
  draw();
}

/* ---- overview: venue performance map ---- */
function overviewMap(card, f, venues, cities) {
  const host = $(".mapsvg", card), svg = d3.select(host).append("svg");
  const gAll = svg.append("g"), gLand = gAll.append("g"), gMk = gAll.append("g"), gLb = gAll.append("g");
  let proj, W, H, zoom, k = 1, items = [], labels = [];
  const cityPts = () => [...d3.group(D.venues, v => v.market)].map(([name, vs]) => ({ name, lon: d3.mean(vs, v => v.lon), lat: d3.mean(vs, v => v.lat) }));
  const ctl = $(".ctl", card);
  ctl.appendChild(seg([["venue", "Venues"], ["market", "Cities"]], f.mapMode, v => { f.mapMode = v; draw(); }));
  const jump = document.createElement("select"); jump.setAttribute("aria-label", "Zoom to a city"); jump.style.cssText = "padding:6px 8px;border:1px solid var(--border);border-radius:8px;background:var(--surface)";
  jump.innerHTML = `<option value="">Zoom to a city...</option>` + marketOptions().map(o => `<option>${esc(o.v)}</option>`).join("");
  ctl.appendChild(jump);

  function layout() {
    W = Math.max(320, host.clientWidth); H = Math.round(Math.max(380, Math.min(560, W * 0.5)));
    svg.attr("viewBox", `0 0 ${W} ${H}`).attr("height", H);
    proj = d3.geoConicConformal().parallels([49, 60]).rotate([96, 0]);
    proj.fitExtent([[14, 14], [W - 14, H - 14]], { type: "MultiPoint", coordinates: [[-125.5, 44.2], [-61, 44.2], [-125.5, 54.2], [-61, 54.2]] });
    const path = d3.geoPath(proj);
    gLand.selectAll("path").data(D.geo.features).join("path").attr("class", d => "land" + (d.properties.name === "Canada" ? "" : " other")).attr("d", path);
    zoom = d3.zoom().scaleExtent([1, 60]).translateExtent([[-W * .3, -H * .3], [W * 1.3, H * 1.3]]).on("zoom", e => { gAll.attr("transform", e.transform); k = e.transform.k; scaleMarks(); });
    svg.call(zoom).on("dblclick.zoom", null);
  }
  function scaleMarks() {
    const s = Math.pow(k, 0.65);
    gMk.selectAll("circle").attr("r", d => d.r / s).attr("stroke-width", 1.4 / k);
    gLb.selectAll("text").attr("font-size", 10.5 / k).attr("stroke-width", 3 / k).attr("x", d => d.px + 7 / k).attr("y", d => d.py - 7 / k);
  }
  function flyTo(pts, maxK) {
    const xy = pts.map(p => proj([p.lon, p.lat]));
    const [x0, x1] = d3.extent(xy, p => p[0]), [y0, y1] = d3.extent(xy, p => p[1]);
    const kk = Math.min(maxK, 0.7 / Math.max((x1 - x0) / W, (y1 - y0) / H, 0.001));
    svg.transition().duration(600).call(zoom.transform, d3.zoomIdentity.translate(W / 2, H / 2).scale(Math.max(1, kk)).translate(-(x0 + x1) / 2, -(y0 + y1) / 2));
  }
  jump.onchange = () => { if (jump.value) { flyTo(D.venues.filter(v => v.market === jump.value), 14); jump.value = ""; } };
  $(".z-in", card).onclick = () => svg.transition().duration(250).call(zoom.scaleBy, 1.6);
  $(".z-out", card).onclick = () => svg.transition().duration(250).call(zoom.scaleBy, 1 / 1.6);
  $(".z-reset", card).onclick = () => svg.transition().duration(400).call(zoom.transform, d3.zoomIdentity);

  function draw() {
    const isV = f.mapMode === "venue";
    const ramp = sellRamp(), color = d3.scaleSequential(ramp).domain([0.5, 1]).clamp(true);
    $(".ramp", card).style.background = `linear-gradient(90deg, ${d3.range(0, 1.01, .25).map(t => ramp(t)).join(",")})`;
    const info = isV ? new Map(D.venues.map(v => [v.name, v])) : new Map(cityPts().map(m => [m.name, m]));
    items = (isV ? venues : cities).map(a => { const v = info.get(a.key); return { ...a, name: a.key, lon: v.lon, lat: v.lat, market: v.market || a.key, r: 3 + (isV ? 0.04 : 0.045) * Math.sqrt(a.tickets) }; }).sort((a, b) => b.r - a.r);
    gMk.selectAll("circle").data(items, d => d.name).join("circle").attr("class", "mk")
      .attr("cx", d => proj([d.lon, d.lat])[0]).attr("cy", d => proj([d.lon, d.lat])[1]).style("fill", d => color(d.st)).attr("fill-opacity", .92)
      .on("pointermove", (ev, d) => showTip(`<b>${esc(d.name)}</b><div class="m">${isV ? esc(d.market) : d.shows + " shows in this city"}</div>
        <div class="r"><span>Tickets sold</span><span>${fmtInt(d.tickets)}</span></div><div class="r"><span>Seats filled</span><span>${Math.round(d.st * 100)}%</span></div>
        <div class="r"><span>Shows</span><span>${d.shows}</span></div><div class="r"><span>Most-booked genre</span><span>${esc(d.top)}</span></div>`, ev))
      .on("pointerleave", hideTip)
      .on("click", (ev, d) => flyTo(isV ? [d] : D.venues.filter(v => v.market === d.name), isV ? 12 : 10));
    labels = cityPts().map(m => ({ ...m, px: proj([m.lon, m.lat])[0], py: proj([m.lon, m.lat])[1] }));
    gLb.selectAll("text").data(labels, d => d.name).join("text").attr("class", "mlabel").text(d => d.name);
    scaleMarks();
  }
  layout(); draw();
  let lastW = host.clientWidth;
  observe(host, () => { if (Math.abs(host.clientWidth - lastW) > 4) { lastW = host.clientWidth; layout(); draw(); } });
}

/* ---- overview: cumulative ticket sales through the year, one line per artist ---- */
function artistLines(mount, f) {
  const c = chartCard({ title: "", sub: "", controls: [] });
  c.card.classList.add("nohead");
  mount.appendChild(c.card);
  const names = D.artists.map(a => a.name), famOf = new Map(D.artists.map(a => [a.name, a.family]));
  const DAY = 864e5, y0 = new Date(2026, 0, 1);
  const weeks = d3.range(0, 53).map(k => new Date(Math.min(+y0 + k * 7 * DAY, +new Date(2026, 11, 31))));
  // tickets sold by each show at a date: piecewise-linear through its weekly counts, flat after the show
  const showCum = s => {
    const w = D.weekly.get(s.id), sd = +parseDay(s.date);
    const pts = w.map((r, i) => ({ t: i <= 16 ? sd - (17 - i) * 7 * DAY : i === 17 ? sd - DAY : sd, v: r.cum }));
    return t => {
      if (t <= pts[0].t) return 0; if (t >= pts[pts.length - 1].t) return pts[pts.length - 1].v;
      const j = d3.bisect(pts.map(p => p.t), t), p0 = pts[j - 1], p1 = pts[j];
      return p0.v + (p1.v - p0.v) * (t - p0.t) / (p1.t - p0.t);
    };
  };
  const series = new Map();
  for (const n of names) {
    const sh = D.shows.filter(s => s.artist === n); if (!sh.length) continue;
    const cap = d3.sum(sh, s => s.capacity), fns = sh.map(showCum);
    series.set(n, { cap, pts: weeks.map(d => { const T = d3.sum(fns, fn => fn(+d)); return { d, T, p: T / cap * 100 }; }) });
  }
  const tot = new Map(names.map(n => [n, d3.sum(D.shows.filter(s => s.artist === n), s => s.tickets)]));
  const ranked = names.slice().sort((a, b) => tot.get(b) - tot.get(a));
  const ix = document.createElement("div"); ix.className = "ix"; c.chart.before(ix);
  let hoverName = null, paths, strokeW = null;

  const drawIndex = () => {
    ix.innerHTML = `<div class="ix-top"><span class="lab">Index</span><button class="link" data-act="all" type="button">Show all</button><span>Click an artist to see only that artist. Click a genre to see only that genre. Click again to bring everyone back.</span></div>` +
      `<div class="ix-row"><span class="ix-lab">Genre</span>${FAMILIES.map(fam => `<button class="ix-fam ix-famb" data-fam="${esc(fam)}" type="button" style="--c:${FAMILY_COLOR[fam]}"><i></i>${esc(fam)}</button>`).join("")}</div>` +
      `<div class="ix-row"><span class="ix-lab">Artists, most tickets first</span>${ranked.map(n => `<button class="ix-chip" type="button" data-a="${esc(n)}" style="--c:${FAMILY_COLOR[famOf.get(n)]}" aria-pressed="${f.lineOn.has(n)}" ><i></i>${esc(n)}</button>`).join("")}</div>`;
  };
  ix.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    const isolate = m => { const same = f.lineOn.size === m.length && m.every(n => f.lineOn.has(n)); f.lineOn = new Set(same ? names : m); };
    if (b.dataset.act === "all") f.lineOn = new Set(names);
    else if (b.dataset.fam) isolate(D.artists.filter(a => a.family === b.dataset.fam).map(a => a.name));
    else if (b.dataset.a) isolate([b.dataset.a]);
    drawIndex(); draw();
  });
  ix.addEventListener("mouseover", e => { const b = e.target.closest(".ix-chip"); highlight(b ? b.dataset.a : null); });
  ix.addEventListener("mouseleave", () => highlight(null));

  function highlight(name) {
    hoverName = name; if (!paths || !strokeW) return;
    paths.attr("opacity", d => !name || d === name ? 0.95 : 0.12).attr("stroke-width", d => d === name ? strokeW(d) + 1.5 : strokeW(d));
  }
  function draw() {
    const host = c.chart; host.innerHTML = "";
    const vis = names.filter(n => f.lineOn.has(n) && series.has(n));
    const fmtW = d3.timeFormat("%b %-d");
    c.tw.innerHTML = `<table><thead><tr><th class="l">Week ending</th>${vis.map(n => `<th>${esc(n)}</th>`).join("")}</tr></thead><tbody>${weeks.map((d, i) => `<tr><td class="l">${fmtW(d)}</td>${vis.map(n => `<td>${series.get(n).pts[i].p.toFixed(1)}%</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    if (!vis.length) { host.innerHTML = `<div class="empty">No artists selected. Pick some from the index above.</div>`; c.note.textContent = ""; return; }
    const w = Math.max(320, host.clientWidth), h = 360, m = { t: 12, r: 16, b: 30, l: 48 };
    const x = d3.scaleTime([weeks[0], weeks[52]], [m.l, w - m.r]);
    const y = d3.scaleLinear([0, 100], [h - m.b, m.t]);
    const svg = d3.select(host).append("svg").attr("viewBox", `0 0 ${w} ${h}`).attr("height", h);
    const g = svg.append("g");
    const yt = d3.range(0, 101, 20);
    g.selectAll("line.gridline").data(yt).join("line").attr("class", "gridline").attr("x1", m.l).attr("x2", w - m.r).attr("y1", d => y(d)).attr("y2", d => y(d));
    const ax = g.append("g").attr("class", "axis");
    ax.selectAll("text.y").data(yt).join("text").attr("x", m.l - 8).attr("y", d => y(d) + 4).attr("text-anchor", "end").text(d => d + "%");
    ax.selectAll("text.x").data(d3.timeMonths(y0, new Date(2027, 0, 1))).join("text").attr("x", d => x(new Date(d.getFullYear(), d.getMonth(), 15))).attr("y", h - 9).attr("text-anchor", "middle").text(d => d3.timeFormat("%b")(d));
    const line = d3.line().x(p => x(p.d)).y(p => y(p.p));
    const wScale = d3.scaleSqrt([d3.min(tot.values()), d3.max(tot.values())], [1, 5.5]);
    strokeW = n => +wScale(tot.get(n)).toFixed(2);
    paths = g.append("g").selectAll("path").data(vis).join("path").attr("fill", "none").style("stroke", n => FAMILY_COLOR[famOf.get(n)]).attr("stroke-width", strokeW).attr("stroke-linejoin", "round").attr("stroke-linecap", "round").attr("opacity", 0.95).attr("d", n => line(series.get(n).pts));
    const ring = g.append("circle").attr("r", 5).attr("fill", "none").style("stroke", "var(--text)").attr("stroke-width", 2).attr("opacity", 0);
    g.append("rect").attr("x", m.l).attr("y", m.t).attr("width", w - m.l - m.r).attr("height", h - m.t - m.b).attr("fill", "transparent")
      .on("pointermove", ev => {
        const [mx, my] = d3.pointer(ev);
        const wi = Math.max(0, Math.min(52, Math.round((x.invert(mx) - weeks[0]) / (7 * DAY)))); let bn = null, bd = 26;
        for (const n of vis) { const d = Math.abs(y(series.get(n).pts[wi].p) - my); if (d < bd) { bd = d; bn = n; } }
        if (!bn) { ring.attr("opacity", 0); highlight(null); hideTip(); return; }
        const sr = series.get(bn), p = sr.pts[wi]; ring.attr("cx", x(p.d)).attr("cy", y(p.p)).attr("opacity", 1); highlight(bn);
        showTip(`<b>${esc(bn)}</b><div class="m">${esc(famOf.get(bn))} - week ending ${d3.timeFormat("%b %-d")(p.d)}</div><div class="r"><span>Tickets sold so far</span><span>${fmtInt(Math.round(p.T))}</span></div><div class="r"><span>Year-end capacity</span><span>${fmtInt(sr.cap)}</span></div><div class="r"><span>Share sold</span><span>${p.p.toFixed(1)}%</span></div><div class="r"><span>Year total</span><span>${fmtInt(tot.get(bn))} tickets</span></div>`, ev);
      })
      .on("pointerleave", () => { ring.attr("opacity", 0); highlight(null); hideTip(); });
    c.note.textContent = `${vis.length} of ${names.length} artists shown. Each line adds up an artist's ticket sales week by week, as a percent of all the seats that artist had for the year. Thicker lines sold more tickets.`;
    highlight(hoverName);
  }
  drawIndex(); draw();
  let lw = c.chart.clientWidth; observe(c.chart, () => { if (Math.abs(c.chart.clientWidth - lw) > 4) { lw = c.chart.clientWidth; draw(); } });
}

/* ---- overview: artists as columns, colored by genre ---- */
function artistColumns(mount, f) {
  const c = chartCard({ title: "", sub: "", controls: [] });
  c.card.classList.add("nohead");
  mount.appendChild(c.card);
  $(".ctl", c.card).prepend(seg(Object.entries(OV_METRICS).map(([k, m]) => [k, m.label]), f.cm, v => { f.cm = v; draw(); }));
  const ix = document.createElement("div"); ix.className = "ix"; c.chart.before(ix);
  const drawIndex = () => {
    ix.innerHTML = `<div class="ix-top"><span class="lab">Index</span><button class="link" data-act="all" type="button">Show all</button><span>Click a genre to see only that genre. Click again to bring everyone back.</span></div><div class="ix-row">` +
      FAMILIES.map(fam => `<button class="ix-chip" type="button" data-fam="${esc(fam)}" style="--c:${FAMILY_COLOR[fam]}" aria-pressed="${f.genreOn.has(fam)}"><i></i>${esc(fam)}</button>`).join("") + `</div>`;
  };
  ix.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.act === "all") f.genreOn = new Set(FAMILIES);
    else if (b.dataset.fam) f.genreOn = (f.genreOn.size === 1 && f.genreOn.has(b.dataset.fam)) ? new Set(FAMILIES) : new Set([b.dataset.fam]);
    drawIndex(); draw();
  });
  function draw() {
    const M = OV_METRICS[f.cm], host = c.chart; host.innerHTML = "";
    const rows = aggregate(D.shows.filter(s => f.genreOn.has(s.family)), s => s.artist).sort((a, b) => M.get(b) - M.get(a));
    c.tw.innerHTML = `<table><thead><tr><th>#</th><th class="l">Artist</th><th class="l">Genre</th><th>Shows</th><th>Tickets sold</th><th>Seats filled</th><th>Average crowd</th></tr></thead><tbody>${rows.map((a, i) => `<tr><td>${i + 1}</td><td class="l">${esc(a.key)}</td><td class="l"><i class="sw" style="background:${FAMILY_COLOR[a.fam]}"></i>${esc(a.first.sub)}</td><td>${a.shows}</td><td>${fmtInt(a.tickets)}</td><td>${Math.round(a.st * 100)}%</td><td>${fmtInt(Math.round(a.perShow))}</td></tr>`).join("")}</tbody></table>`;
    if (!rows.length) { host.innerHTML = `<div class="empty">No genres selected. Pick some from the index above.</div>`; c.note.textContent = ""; return; }
    const w = Math.max(320, host.clientWidth), h = 340, m = { t: 22, r: 12, b: 58, l: 50 };
    const x = d3.scaleBand(rows.map(r => r.key), [m.l, w - m.r]).padding(0.28);
    const y = d3.scaleLinear([0, d3.max(rows, M.get) * 1.08], [h - m.b, m.t]).nice(5);
    const svg = d3.select(host).append("svg").attr("viewBox", `0 0 ${w} ${h}`).attr("height", h), g = svg.append("g");
    const yt = y.ticks(5);
    g.selectAll("line.gridline").data(yt).join("line").attr("class", "gridline").attr("x1", m.l).attr("x2", w - m.r).attr("y1", d => y(d)).attr("y2", d => y(d));
    const ax = g.append("g").attr("class", "axis");
    ax.selectAll("text.y").data(yt).join("text").attr("x", m.l - 8).attr("y", d => y(d) + 4).attr("text-anchor", "end").text(d => M.axis(d));
    const rot = x.bandwidth() < 54;
    ax.selectAll("text.x").data(rows).join("text").attr("text-anchor", rot ? "end" : "middle").attr("transform", d => rot ? `translate(${x(d.key) + x.bandwidth() / 2},${h - m.b + 14}) rotate(-40)` : `translate(${x(d.key) + x.bandwidth() / 2},${h - m.b + 18})`).text(d => d.key);
    g.append("g").selectAll("rect").data(rows).join("rect").attr("x", d => x(d.key)).attr("width", x.bandwidth()).attr("y", d => y(M.get(d))).attr("height", d => y(0) - y(M.get(d))).attr("rx", 4).style("fill", d => FAMILY_COLOR[d.fam])
      .on("pointermove", (ev, d) => { const tv = d3.rollups(d.perShowRows || D.shows.filter(s => s.artist === d.key), v => d3.sum(v, s => s.tickets), s => s.venue).sort((a, b) => b[1] - a[1])[0]; showTip(`<b>${esc(d.key)}</b><div class="m">${esc(d.first.sub)}</div><div class="r"><span>Tickets sold</span><span>${fmtInt(d.tickets)}</span></div><div class="r"><span>Seats filled</span><span>${Math.round(d.st * 100)}%</span></div><div class="r"><span>Average crowd</span><span>${fmtInt(Math.round(d.perShow))}</span></div><div class="r"><span>Shows</span><span>${d.shows}</span></div><div class="r"><span>Top venue</span><span>${esc(tv[0])} (${fmtInt(tv[1])})</span></div>`, ev); })
      .on("pointerleave", hideTip);
    g.append("g").selectAll("text").data(rows.slice(0, 3)).join("text").attr("x", d => x(d.key) + x.bandwidth() / 2).attr("y", d => y(M.get(d)) - 6).attr("text-anchor", "middle").style("fill", "var(--text)").attr("font-size", 12).attr("font-weight", 650).text(d => M.fmt(M.get(d)).replace(" full", "").replace(" avg", ""));
    c.note.textContent = "Labels show the top three. Hover any bar for details.";
  }
  drawIndex(); draw();
  let lw = c.chart.clientWidth; observe(c.chart, () => { if (Math.abs(c.chart.clientWidth - lw) > 4) { lw = c.chart.clientWidth; draw(); } });
}

/* ================= PAGE: Venues (map) ================= */
const isDark = () => true;
function sellRamp() {
  return isDark()
    ? d3.interpolateRgbBasis(["#1757ac", "#338ced", "#84b9f3", "#cce3fd"])
    : d3.interpolateRgbBasis(["#cce3fd", "#6aabf1", "#2370cd", "#0e3d7e"]);
}

function renderMap(root) {
  const f = FS.map;
  root.innerHTML = `<div class="page-head"><div><h2>Venues</h2><p>Every venue on the map. Darker circles mean fuller shows, and bigger circles mean bigger rooms.</p></div><div class="ctl" id="mp-mode"></div></div>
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


/* ---------------- icons + navigation ---------------- */
const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  trend: '<path d="M3 3v18h18"/><path d="m7 15 4-5 3 3 5-7"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
};
const icon = (n, s = 20) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;
const NAV = [
  { id: "overview", label: "Overview", icon: "home" },
  { id: "venues", label: "Venues", icon: "pin" },
  { id: "trends", label: "Sales trends", icon: "trend" },
  { id: "artists", label: "Artists", icon: "mic" },
];

/* ---------------- router + theme ---------------- */
const PAGE_NOTES = {
  overview: "Charts and rankings reflect simulated ticket counts only. Venue names are real Canadian venues used for realism; capacities are approximate and no venue has hosted, booked or confirmed any of these shows.",
  venues: "Venue locations are real, but the shows, sell-through and genre bookings shown at each venue are simulated. The basemap is a simplified outline.",
  trends: "Monthly totals and weekly sales curves (including day-of-show counts) are generated by a simulation, not observed ticket sales.",
  artists: "Artist 1 to Artist 20 are anonymized placeholders. They do not represent any real artist, and the rankings say nothing about any real artist's performance.",
};
function disclaimer(name) {
  const a = document.createElement("aside"); a.className = "disclaimer"; a.setAttribute("aria-label", "Sample data disclaimer");
  a.innerHTML = `<b>Sample data only.</b> All artists, shows, ticket counts and sell-through figures in this prototype are simulated for demonstration. They are not related to any specific artists or to any shows that actually took place in 2026, and should not be used to draw conclusions about real performance.<p>${esc(PAGE_NOTES[name])}</p>`;
  return a;
}
const PAGES = { overview: renderOverview, venues: renderMap, trends: renderTrends, artists: renderArtists };
function route() {
  if (location.hash === "#map") { location.replace("#venues"); return; } // old link
  const name = PAGES[location.hash.slice(1)] ? location.hash.slice(1) : "overview";
  cleanup.forEach(fn => { try { fn(); } catch (e) { /* ignore */ } }); cleanup = []; hideTip();
  document.querySelectorAll("#menu-nav a").forEach(a => a.setAttribute("aria-current", a.dataset.page === name ? "page" : "false"));
  const root = $("#page"); root.innerHTML = "";
  const tabs = document.createElement("nav"); tabs.className = "tabs"; tabs.setAttribute("aria-label", "Pages");
  tabs.innerHTML = NAV.map(n => `<a class="tab" href="#${n.id}" data-page="${n.id}" aria-current="${n.id === name ? "page" : "false"}">${icon(n.icon)}<span>${esc(n.label)}</span></a>`).join("");
  root.appendChild(tabs);
  const content = document.createElement("div"); root.appendChild(content);
  PAGES[name](content);
  content.appendChild(disclaimer(name));
  document.title = NAV.find(n => n.id === name).label + " - Ticket Count Dashboard";
}
function initMenu() {
  const btn = $("#menu-btn"), panel = $("#menu-panel"), nav = $("#menu-nav");
  nav.innerHTML = NAV.map(n => `<a href="#${n.id}" data-page="${n.id}">${icon(n.icon)}<span>${esc(n.label)}</span></a>`).join("");
  const set = open => { panel.hidden = !open; btn.setAttribute("aria-expanded", open); btn.setAttribute("aria-label", open ? "Close menu" : "Open menu"); $("#menu-ic").innerHTML = icon(open ? "close" : "menu", 22); };
  set(false);
  btn.onclick = e => { e.stopPropagation(); set(panel.hidden); };
  nav.addEventListener("click", e => { if (e.target.closest("a")) set(false); });
  document.addEventListener("click", e => { if (!panel.hidden && !e.target.closest(".menu")) set(false); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !panel.hidden) { set(false); btn.focus(); } });
}

(async function init() {
  initMenu();
  try { D = await loadData(); }
  catch (e) { $("#page").innerHTML = `<div class="card"><h3>Couldn't load the data files</h3><p class="note">${esc(e.message)}. If you opened index.html straight from disk, serve the folder instead (for example: <code>python -m http.server</code>) so the browser can read the CSV files.</p></div>`; return; }
  addEventListener("hashchange", route); route();
})();
