"use strict";

// Data is read straight from the repository, so the page shows the latest daily run.
const REPO = "Variantviews/Variant-views";
const RAW = `https://raw.githubusercontent.com/${REPO}/main/`;
const START_TEXT = "November 2, 2026";
const START_VALUE = 1000000;
const THESIS_COLORS = ["#6E9BF2", "#E3B65A", "#B48CF0", "#E38FC0", "#5FC7D6", "#CDB98A", "#A9BAD4", "#F2A97E"];

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const slug = (s) => "t-" + s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
const isNum = (x) => typeof x === "number" && !isNaN(x);
const round = (x, dp) => Math.round(x * 10 ** dp) / 10 ** dp;
const sign = (x) => (x > 0 ? "+" : x < 0 ? "\u2212" : "");
const pct = (x, dp = 1) => { if (!isNum(x)) return "–"; const r = round(x, dp); return `${sign(r)}${Math.abs(r).toFixed(dp)}%`; };
const dir = (x, dp = 1) => { if (!isNum(x)) return ""; const r = round(x, dp); return r > 0 ? "up" : r < 0 ? "down" : ""; };
const wpct = (x, dp) => `${(+x).toFixed(dp)}%`;
const weight0 = (x) => { const r = Math.round(+x * 10) / 10; return `${r.toFixed(r % 1 ? 1 : 0)}%`; };
const usd = (x) => "$" + Math.round(Math.abs(x)).toLocaleString("en-US");
const usdSigned = (x) => (isNum(x) ? `${sign(Math.round(x))}${usd(x)}` : "–");
const longDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const shortDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const shortName = (n) => n.replace(/\s*\(.*\)/, "");
const canHover = () => window.matchMedia("(hover: hover) and (pointer: fine)").matches;

async function load(path) {
  for (const base of [RAW, ""]) {
    try {
      const res = await fetch(`${base}${path}?t=${Date.now()}`, { cache: "no-store" });
      if (res.ok) return await res.text();
    } catch (e) { /* try the next source */ }
  }
  return null;
}

function parseCSV(text) {
  const lines = text.trim().split(/\r?\n/);
  const head = lines.shift().split(",").map((h) => h.trim());
  return lines.filter(Boolean).map((line) => {
    const cells = line.split(",");
    const row = {};
    head.forEach((h, i) => (row[h] = (cells[i] ?? "").trim()));
    return row;
  });
}

// ---- Model --------------------------------------------------------------------
function buildTheses(holdings, latest, perf) {
  const groups = new Map();
  holdings.forEach((h) => {
    const w = parseFloat(h.weight);
    if (!groups.has(h.thesis)) groups.set(h.thesis, { name: h.thesis, weight: 0, holdings: [] });
    const g = groups.get(h.thesis);
    g.weight += w;
    g.holdings.push({ ...h, weight: w });
  });
  const lt = latest ? Object.fromEntries(latest.theses.map((t) => [t.thesis, t])) : {};
  const lp = latest ? Object.fromEntries(latest.positions.map((p) => [p.symbol, p])) : {};
  const last = perf && perf.length > 1 ? perf[perf.length - 1] : null;
  const prev = perf && perf.length > 1 ? perf[perf.length - 2] : null;

  const theses = [...groups.values()].map((g) => {
    const d = lt[g.name];
    const ret = d ? d.return_pct : null;
    g.holdings.forEach((h) => {
      const p = lp[h.symbol] || null;
      h.live = p;
      // Money put into the position, and its value now (from the tracker, which handles trades)
      h.cost = p && isNum(p.cost_pct) ? (p.cost_pct / 100) * START_VALUE : (h.weight / 100) * START_VALUE;
      h.value = p && isNum(p.value_pct) ? (p.value_pct / 100) * START_VALUE
        : p && isNum(p.return_pct) ? h.cost * (1 + p.return_pct / 100) : null;
      h.sold = p && p.status === "sold" ? p.sold : null;
      h.bought = p && p.bought ? p.bought : null;
      h.current = p ? p.current_weight : null;
      h.day = p && isNum(p.day_return_pct) ? p.day_return_pct : null;
      h.dayGain = isNum(h.day) && isNum(h.value) ? h.value - h.value / (1 + h.day / 100) : null;
    });
    const col = `Thesis: ${g.name}`;
    // Prefer the tracker's figure (each stock's latest session); fall back to the daily history
    const day = d && isNum(d.day_return_pct) ? d.day_return_pct
      : last && prev && isNum(last[col]) && isNum(prev[col]) ? (last[col] / prev[col] - 1) * 100 : null;
    const cost = (g.weight / 100) * START_VALUE;
    const held = g.holdings.filter((h) => !h.sold && !(h.weight === 0 && !h.bought));
    // the companies' own values added up, so that a thesis always matches what is listed under it; else from its return
    const value = held.length && held.every((h) => isNum(h.value)) ? held.reduce((sum, h) => sum + h.value, 0)
      : isNum(ret) ? cost * (1 + ret / 100) : null;
    const dayGain = isNum(day) && isNum(value) ? value - value / (1 + day / 100) : null;
    const sold = g.holdings.filter((h) => h.sold);
    return {
      ...g, held, sold, id: slug(g.name), ret, day, cost, value, dayGain,
      current: d ? d.current_weight : null,
    };
  });
  // Rank by current weight (starting weight until data exists)
  theses.sort((a, b) => (b.current ?? b.weight) - (a.current ?? a.weight));
  return theses.map((t, i) => ({ ...t, color: THESIS_COLORS[i % THESIS_COLORS.length] }));
}

// ---- Quote header ---------------------------------------------------------------
function renderQuote(perf, latest) {
  const priceEl = $("#q-price"), dayEl = $("#q-day"), dateEl = $("#q-date"), changeEl = $("#q-change");
  dateEl.textContent = "";
  if (!perf || !perf.length || !latest) {
    priceEl.textContent = usd(START_VALUE);
    dayEl.textContent = "";
    changeEl.innerHTML = `<span class="asof">Tracking starts on ${START_TEXT}.</span>`;
    return;
  }
  const lastIdx = perf[perf.length - 1].Portfolio;
  const value = (START_VALUE * lastIdx) / 100;
  const change = value - START_VALUE;
  const changePct = (change / START_VALUE) * 100;
  priceEl.textContent = usd(value);
  if (isNum(latest.portfolio_day_return_pct) || perf.length > 1) {
    const day = isNum(latest.portfolio_day_return_pct) ? latest.portfolio_day_return_pct
      : (lastIdx / perf[perf.length - 2].Portfolio - 1) * 100;
    const dayGain = value - value / (1 + day / 100);
    dayEl.className = `quote-day num ${dir(day, 2)}`;
    dayEl.textContent = `${sign(round(dayGain, 0))}${usd(dayGain)} (${pct(day, 2)})`;
    const dayLabel = new Date(`${latest.as_of}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
    dateEl.textContent = dayLabel;
  } else {
    dayEl.textContent = "";
  }
  changeEl.className = `quote-change num ${dir(changePct, 2)}`;
  changeEl.innerHTML = `${sign(round(change, 0))}${usd(change)} (${pct(changePct, 2)}) <span class="asof">since inception</span>`;
}

// ---- Chart --------------------------------------------------------------------
const show = { SPY: true, QQQ: true };

function niceTicks(mn, mx, count) {
  const raw = (mx - mn) / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / mag;
  const step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag;
  const out = [];
  for (let v = Math.ceil(mn / step) * step; v <= mx + 1e-9; v += step) out.push(+v.toFixed(10));
  return { ticks: out, step };
}

function drawChart(perf) {
  const el = $("#chart");
  const rows = perf || [];
  if (!rows.length) {
    el.innerHTML = `<div class="chart-empty">The record starts on ${START_TEXT}. The chart fills in after each trading day, with no history added before that date.</div>`;
    return;
  }
  const css = getComputedStyle(document.documentElement);
  const v = (n) => css.getPropertyValue(n).trim();
  const rebase = (k) => rows.map((r) => (r[k] / rows[0][k] - 1) * 100);
  const port = rebase("Portfolio");
  const lineColor = v("--t-text");   // neutral line; green/red shading shows gains and losses
  const series = [{ name: "Portfolio", color: lineColor, width: 2.4, values: port }];
  if (show.SPY) series.push({ name: "SPY", color: v("--spy"), width: 1.5, dash: "6 4", values: rebase("SPY") });
  if (show.QQQ) series.push({ name: "QQQ", color: v("--qqq"), width: 1.5, dash: "2 3", values: rebase("QQQ") });

  const dates = rows.map((r) => r.date);
  const W = el.clientWidth, H = el.clientHeight;
  const legendOnTop = window.matchMedia("(max-width: 640px)").matches;
  const m = { l: 6, r: 52, t: legendOnTop ? 10 : 46, b: 28 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const all = series.flatMap((s) => s.values).filter(isNum);
  let mn = Math.min(0, ...all), mx = Math.max(0, ...all);
  if (mx - mn < 1) { mx += 0.5; mn -= 0.5; }
  const pad = (mx - mn) * 0.1; mn -= pad; mx += pad;
  const n = dates.length;
  const X = (i) => m.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
  const Y = (val) => m.t + ((mx - val) / (mx - mn)) * ih;
  const { ticks, step } = niceTicks(mn, mx, 6);
  const dp = step < 1 ? 1 : 0;

  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Portfolio return compared with benchmarks">
    <defs>
      <linearGradient id="fillUp" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${m.t}" y2="${Y(0)}">
        <stop offset="0" stop-color="${v("--up")}" stop-opacity="0.32"></stop>
        <stop offset="1" stop-color="${v("--up")}" stop-opacity="0.04"></stop></linearGradient>
      <linearGradient id="fillDown" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${Y(0)}" y2="${m.t + ih}">
        <stop offset="0" stop-color="${v("--down")}" stop-opacity="0.04"></stop>
        <stop offset="1" stop-color="${v("--down")}" stop-opacity="0.32"></stop></linearGradient>
      <clipPath id="clipUp"><rect x="0" y="0" width="${W}" height="${Y(0)}"></rect></clipPath>
      <clipPath id="clipDown"><rect x="0" y="${Y(0)}" width="${W}" height="${H}"></rect></clipPath>
    </defs>`;
  ticks.forEach((t) => {
    svg += `<line class="grid" x1="${m.l}" x2="${m.l + iw}" y1="${Y(t)}" y2="${Y(t)}"${Math.abs(t) < 1e-9 ? ' stroke-dasharray="3 3"' : ""}></line>`;
    svg += `<text class="ax" x="${W - 4}" y="${Y(t) + 4}" text-anchor="end">${sign(round(t, dp))}${Math.abs(t).toFixed(dp)}%</text>`;
  });
  const xi = n > 2 ? [0, Math.floor((n - 1) / 2), n - 1] : [...Array(n).keys()];
  xi.forEach((i, k) => {
    const a = n === 1 ? "middle" : k === 0 ? "start" : k === xi.length - 1 ? "end" : "middle";
    svg += `<text class="ax" x="${X(i)}" y="${H - 6}" text-anchor="${a}">${shortDate(dates[i])}</text>`;
  });
  if (n > 1) {
    const line = port.map((val, i) => `${X(i).toFixed(1)},${Y(val).toFixed(1)}`).join(" ");
    // Shade between the portfolio line and 0%: green above, red below
    const area = `${X(0)},${Y(0)} ${line} ${X(n - 1)},${Y(0)}`;
    svg += `<polygon points="${area}" fill="url(#fillUp)" clip-path="url(#clipUp)"></polygon>`;
    svg += `<polygon points="${area}" fill="url(#fillDown)" clip-path="url(#clipDown)"></polygon>`;
  }
  [...series].reverse().forEach((s) => {
    if (n === 1) {
      svg += `<circle cx="${X(0)}" cy="${Y(s.values[0])}" r="4" fill="${s.color}"></circle>`;
      return;
    }
    const p = s.values.map((val, i) => `${X(i).toFixed(1)},${Y(val).toFixed(1)}`).join(" ");
    svg += `<polyline points="${p}" fill="none" stroke="${s.color}" stroke-width="${s.width}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ""} stroke-linejoin="round"></polyline>`;
  });
  if (n > 1) {
    const endCol = port[n - 1] >= 0 ? v("--up") : v("--down");
    svg += `<circle cx="${X(n - 1)}" cy="${Y(port[n - 1])}" r="4" fill="${endCol}"></circle>`;
  }
  svg += `<line class="cursor" id="cursor" x1="0" x2="0" y1="${m.t}" y2="${m.t + ih}" visibility="hidden"></line>`;
  svg += `<rect id="hit" x="${m.l}" y="${m.t}" width="${iw}" height="${ih}" fill="transparent"></rect></svg>`;
  el.innerHTML = svg + `<div class="tooltip" id="tip"></div>`;

  const hit = $("#hit"), cursor = $("#cursor"), tip = $("#tip");
  const showTip = (e) => {
    const box = el.getBoundingClientRect();
    const i = n === 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((e.clientX - box.left - m.l) / iw) * (n - 1))));
    cursor.setAttribute("x1", X(i)); cursor.setAttribute("x2", X(i)); cursor.setAttribute("visibility", "visible");
    tip.innerHTML = `<strong>${esc(longDate(dates[i]))}</strong><br>Value <span class="num">${usd(START_VALUE * rows[i].Portfolio / 100)}</span><br>` +
      series.map((s) => `${s.name} <span class="num">${pct(s.values[i], 2)}</span>`).join("<br>");
    tip.style.display = "block";
    tip.style.top = `${m.t}px`;
    const tw = tip.offsetWidth;
    tip.style.left = `${X(i) + 12 + tw > W ? Math.max(0, X(i) - tw - 12) : X(i) + 12}px`;
  };
  const hide = () => { tip.style.display = "none"; cursor.setAttribute("visibility", "hidden"); };
  hit.addEventListener("pointermove", showTip);
  hit.addEventListener("pointerdown", showTip);
  hit.addEventListener("pointerleave", hide);
}

// ---- Heat map -------------------------------------------------------------------
function squarify(items, x, y, w, h) {
  const out = [];
  const total = items.reduce((s, i) => s + i.value, 0);
  const nodes = items.map((i) => ({ ...i, area: (i.value * w * h) / total }));
  const worst = (row, side) => {
    const s = row.reduce((a, n) => a + n.area, 0);
    const big = Math.max(...row.map((n) => n.area)), small = Math.min(...row.map((n) => n.area));
    return Math.max((side * side * big) / (s * s), (s * s) / (side * side * small));
  };
  const place = (row) => {
    const s = row.reduce((a, n) => a + n.area, 0);
    if (w >= h) {
      const cw = s / h; let cy = y;
      row.forEach((n) => { const ch = n.area / cw; out.push({ ...n, x, y: cy, w: cw, h: ch }); cy += ch; });
      x += cw; w -= cw;
    } else {
      const rh = s / w; let cx = x;
      row.forEach((n) => { const c = n.area / rh; out.push({ ...n, x: cx, y, w: c, h: rh }); cx += c; });
      y += rh; h -= rh;
    }
  };
  let row = [];
  while (nodes.length) {
    const side = Math.min(w, h);
    if (!row.length || worst(row.concat(nodes[0]), side) <= worst(row, side)) row.push(nodes.shift());
    else { place(row); row = []; }
  }
  if (row.length) place(row);
  return out;
}

function mix(a, b, t) {
  const pa = a.match(/\w\w/g).map((s) => parseInt(s, 16)), pb = b.match(/\w\w/g).map((s) => parseInt(s, 16));
  return "#" + pa.map((c, i) => Math.round(c + (pb[i] - c) * t).toString(16).padStart(2, "0")).join("");
}
// Today's return: light grey at 0%. Colour deepens quickly up to about 3%, which is already
// fairly dark, then keeps darkening more gradually towards ±7% (an ease-out curve).
const HEAT_ZERO = "#D3D7DD";
const HEAT_MAX = 7;
const HEAT_UP = [[0, "#D5E3DA"], [0.35, "#A2C6AF"], [0.7, "#2F7550"], [1, "#043A22"]];
const HEAT_DOWN = [[0, "#E9D7D9"], [0.35, "#D3A6AB"], [0.7, "#923C47"], [1, "#4F0A13"]];
const heatCurve = (x) => 1 - Math.pow(1 - Math.min(1, x / HEAT_MAX), 2.2);
function scale(stops, t) {
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, c0] = stops[i - 1], [t1, c1] = stops[i];
      return mix(c0, c1, (t - t0) / (t1 - t0));
    }
  }
  return stops[stops.length - 1][1];
}
function heat(dayReturn) {
  if (!isNum(dayReturn) || Math.abs(dayReturn) < 0.05) return HEAT_ZERO;
  return scale(dayReturn > 0 ? HEAT_UP : HEAT_DOWN, heatCurve(Math.abs(dayReturn)));
}
function textOn(hex) {
  const [r, g, b] = hex.match(/\w\w/g).map((x) => parseInt(x, 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? "#16202C" : "#FFFFFF";
}

function renderHeat(theses) {
  const el = $("#treemap");
  const W = el.clientWidth, H = el.clientHeight;
  if (!W || !H) return;
  const rects = squarify(theses.map((t) => ({ ...t, value: t.current ?? t.weight })), 0, 0, W, H);
  const charW = parseFloat(getComputedStyle(el).getPropertyValue("--tile-char")) || 0.5;  // average letter width
  el.innerHTML = rects.map((r) => {
    const small = r.w < 130 || r.h < 90, tiny = r.w < 84 || r.h < 60;
    // Text grows and shrinks with the block: limited by its width (name length) and its height
    const nameSize = Math.max(9, 0.68 * Math.min(52, (r.w - 16) / (Math.max(r.name.length, 4) * charW), r.h * 0.24));
    const daySize = Math.max(10.5, Math.min(21, nameSize * 0.62));
    const label = `${r.name}, ${isNum(r.day) ? `${pct(r.day)} today` : "no daily change yet"}`;
    return `<a class="tile${small ? " small" : ""}${tiny ? " tiny" : ""}" href="#row-${r.id}" data-row="row-${r.id}" data-id="${r.id}" aria-label="${esc(label)}"
      style="left:${(r.x / W) * 100}%;top:${(r.y / H) * 100}%;width:${(r.w / W) * 100}%;height:${(r.h / H) * 100}%">
      <span class="tile-in" style="background:${heat(r.day)};color:${textOn(heat(r.day))}">
        <span class="tile-name" style="font-size:${nameSize.toFixed(1)}px">${esc(r.name)}</span>
        <span class="tile-day num" style="font-size:${daySize.toFixed(1)}px">${pct(r.day)}</span>
      </span></a>`;
  }).join("");
}

function setupHeatTip(theses) {
  const tip = $("#heat-tip"), map = $("#treemap"), block = map.parentElement;
  const byId = Object.fromEntries(theses.map((t) => [t.id, t]));
  map.addEventListener("pointermove", (e) => {
    if (!canHover() || e.pointerType !== "mouse") return;
    const tile = e.target.closest(".tile");
    if (!tile) { tip.style.display = "none"; return; }
    const t = byId[tile.dataset.id];
    const weightNow = isNum(t.current) ? wpct(t.current, 1) : wpct(t.weight, 1);
    const names = t.held.length > 1 ? `<br><b>Holdings:</b> ${t.held.map((h) => esc(shortName(h.name))).join(", ")}` : "";
    const val = usd(isNum(t.value) ? t.value : t.cost);
    tip.innerHTML = `<b>Value:</b> <span class="num">${val}</span><br><b>Weight:</b> <span class="num">${weightNow}</span><br><b>Total return:</b> <span class="num">${pct(t.ret)}</span>${names}`;
    tip.style.display = "block";
    const box = block.getBoundingClientRect();
    let x = e.clientX - box.left + 14, y = e.clientY - box.top + 14;
    if (x + tip.offsetWidth > box.width) x = e.clientX - box.left - tip.offsetWidth - 14;
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  });
  map.addEventListener("pointerleave", () => (tip.style.display = "none"));
}

// ---- Theses table ----------------------------------------------------------------
// TLDR: from "tldr" in content/theses.json, a list of { "label": "Ads", "text": "..." } (label optional).
// Shown under the heading "The idea" at the top of an opened thesis. Each step is kept whole, so lines only break after an arrow.
function tldr(t, content) {
  const c = (content && content[t.name]) || {};
  const lines = (c.tldr || []).map((x) => (typeof x === "string" ? { text: x } : x)).filter((x) => x && x.text);
  if (!lines.length) return "";
  const labelled = lines.some((x) => x.label);
  const chain = (text) => text.split(/\s*\u2192\s*/).map((step, i, all) =>
    `<span class="tldr-step">${esc(step)}${i < all.length - 1 ? '&nbsp;<span class="tldr-arrow">\u2192</span>' : ""}</span>`).join(" ");
  return `<div class="idea"><h3 class="idea-h">The idea</h3><div class="tldr${labelled ? " labelled" : ""}">${lines.map((x) =>
    `${labelled ? `<span class="tldr-label-cell">${x.label ? `<span class="tldr-label">${esc(x.label)}</span>:` : ""}</span>` : ""}<span class="tldr-chain">${chain(x.text)}</span>`).join("")}</div></div>`;
}

function writeup(t, content) {
  const c = (content && content[t.name]) || {};
  const paras = String(c.summary || "").split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  const text = paras.length ? paras.map((x) => `<p>${esc(x)}</p>`).join("") : `<p class="placeholder">Write-up to come.</p>`;
  const ms = (c.milestones || []).filter((m) => m && m.label);
  const milestones = ms.length
    ? `<ul class="milestones">${ms.map((m) => `<li><span>${esc(m.label)}</span><span class="status">${esc(m.status || "Watching")}</span></li>`).join("")}</ul>` : "";
  // Sources: plain text, or { "text": "...", "url": "https://..." } to make an entry a link
  const src = (c.sources || []).map((x) => (typeof x === "string" ? { text: x } : x)).filter((x) => x && x.text);
  const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : null);
  const sources = src.length
    ? `<details class="sources"><summary>Sources (${src.length})<span class="chev" aria-hidden="true"></span></summary>
        <ol>${src.map((x) => {
          const u = safeUrl(x.url);
          return `<li>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(x.text)}</a>` : esc(x.text)}</li>`;
        }).join("")}</ol></details>`
    : "";
  return `<details class="writeup"><summary>Write-up<span class="chev" aria-hidden="true"></span></summary>
    <div class="writeup-text">${text}${milestones}${sources}</div></details>`;
}

function holdingRow(h) {
  const ret = h.live?.return_pct;
  const gain = isNum(h.value) ? h.value - h.cost : null;
  return `<tr>
    <td><span class="co" title="${esc(h.symbol)}" tabindex="0">${esc(shortName(h.name))}</span><span class="co-tick">${esc(h.symbol)}</span></td>
    <td class="r num"><span class="v">${usd(h.cost)}</span>${h.bought ? `<small>Bought ${shortDate(h.bought)}</small>` : ""}</td>
    <td class="r num"><span class="v ${dir(h.day, 2)}">${usdSigned(h.dayGain)}</span><small class="${dir(h.day, 2)}">${pct(h.day, 2)}</small></td>
    <td class="r num"><span class="v ${dir(ret)}">${usdSigned(gain)}</span><small class="${dir(ret)}">${pct(ret)}</small></td>
    <td class="r num"><span class="v">${isNum(h.value) ? usd(h.value) : "–"}</span><small>${isNum(h.current) ? wpct(h.current, 1) : "–"}</small></td>
  </tr>`;
}

// "Changes in holdings": for each change date, the reason (from content/theses.json),
// a table of the positions sold with their final results, and what the proceeds bought
function changesSection(t, content) {
  const c = (content && content[t.name]) || {};
  const notes = {};
  (c.changes || []).filter((x) => x && x.date).forEach((x) => (notes[x.date] = x.text || ""));
  const soldBy = {}, boughtBy = {};
  t.sold.forEach((h) => (soldBy[h.sold] = soldBy[h.sold] || []).push(h));
  t.held.filter((h) => h.bought).forEach((h) => (boughtBy[h.bought] = boughtBy[h.bought] || []).push(h));
  const dates = [...new Set([...Object.keys(notes), ...Object.keys(soldBy), ...Object.keys(boughtBy)])].sort().reverse();
  if (!dates.length) {
    return `<details class="writeup"><summary>Changes in holdings<span class="chev" aria-hidden="true"></span></summary>
      <div class="writeup-text"><p class="placeholder">No changes made so far.</p></div></details>`;
  }
  const body = dates.map((d) => {
    const sold = soldBy[d] || [], bought = boughtBy[d] || [];
    let table = "";
    if (sold.length) {
      const sum = (f) => sold.reduce((acc, h) => acc + (isNum(f(h)) ? f(h) : 0), 0);
      const cost = sum((h) => h.cost), value = sum((h) => h.value), gain = value - cost;
      const ret = cost ? (gain / cost) * 100 : null;
      const rows = sold.map((h) => {
        const g = isNum(h.value) ? h.value - h.cost : null;
        const r = h.live?.return_pct;
        return `<tr>
          <td><span class="co" title="${esc(h.symbol)}" tabindex="0">${esc(shortName(h.name))}</span><span class="co-tick">${esc(h.symbol)}</span></td>
          <td class="r num"><span class="v">${usd(h.cost)}</span>${h.bought ? `<small>Bought ${shortDate(h.bought)}</small>` : ""}</td>
          <td class="r num"><span class="v">${isNum(h.value) ? usd(h.value) : "–"}</span><small>Sold ${shortDate(d)}</small></td>
          <td class="r num"><span class="v ${dir(r)}">${usdSigned(g)}</span><small class="${dir(r)}">${pct(r)}</small></td>
        </tr>`;
      }).join("");
      const total = sold.length > 1 ? `<tr class="total"><td>Total</td>
          <td class="r num"><span class="v">${usd(cost)}</span></td>
          <td class="r num"><span class="v">${usd(value)}</span></td>
          <td class="r num"><span class="v ${dir(ret)}">${usdSigned(gain)}</span><small class="${dir(ret)}">${pct(ret)}</small></td></tr>` : "";
      table = `<div class="table-wrap"><table>
          <thead><tr><th>Sold</th><th class="r">Purchase value</th><th class="r">Sale proceeds<small>Date</small></th><th class="r">Total gain<small>Return</small></th></tr></thead>
          <tbody>${rows}${total}</tbody></table></div>`;
    }
    const names = bought.map((h) => esc(shortName(h.name)));
    const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names.join("");
    const boughtLine = bought.length
      ? `<p class="bought-line">${sold.length ? "Proceeds reinvested in" : "Added"}: ${list}${sold.length && bought.length > 1 ? ", split equally" : ""}.</p>` : "";
    return `<div class="change">
      <p><b>${esc(longDate(d))}:</b> ${esc(notes[d] || "")}</p>
      ${table}${boughtLine}
    </div>`;
  }).join("");
  return `<details class="writeup" id="chg-${t.id}"><summary>Changes in holdings<span class="chev" aria-hidden="true"></span></summary>
    <div class="writeup-text changes">${body}</div></details>`;
}

// One summary row for all sold positions, so the table's gains and values add up to the total
function soldRow(t) {
  if (!t.sold.length) return "";
  const cost = t.sold.reduce((a, h) => a + h.cost, 0);
  const value = t.sold.reduce((a, h) => a + (isNum(h.value) ? h.value : 0), 0);
  const gain = value - cost, ret = cost ? (gain / cost) * 100 : null;
  const dates = [...new Set(t.sold.map((h) => h.sold))].sort().map(shortDate).join(", ");
  return `<tr class="sold-row">
    <td><a class="sold-link" href="#chg-${t.id}">Sold positions</a><span class="sold-date">${esc(dates)}</span></td>
    <td class="r num"><span class="v">${usd(cost)}</span></td>
    <td class="r num"><span class="v">–</span></td>
    <td class="r num"><span class="v ${dir(ret)}">${usdSigned(gain)}</span><small class="${dir(ret)}">${pct(ret)}</small></td>
    <td class="r num"><span class="v">–</span></td>
  </tr>`;
}

// Quarterly check-ins: one expandable report per date, newest first, from content/checkins.json
function renderCheckins(list) {
  const box = document.getElementById("checkin-list");
  if (!box) return;
  const items = (Array.isArray(list) && list.length ? list : [{ date: "2027-02-02", text: "" }])
    .filter((x) => x && x.date).sort((a, b) => (a.date < b.date ? 1 : -1));
  box.innerHTML = items.map((x) => {
    const paras = String(x.text || "").split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean);
    const body = paras.length ? paras.map((t) => `<p>${esc(t)}</p>`).join("")
      : `<p class="placeholder">Coming soon.</p>`;
    return `<details class="writeup checkin" id="checkin-${esc(x.date)}">
      <summary>${esc(longDate(x.date))}<span class="chev" aria-hidden="true"></span></summary>
      <div class="writeup-text">${body}</div></details>`;
  }).join("");
}

function renderBook(theses, content) {
  $("#book").innerHTML = theses.map((t) => {
    const multi = t.held.length > 1;
    const sub = multi ? `<span class="b-sub">${t.held.length} holdings</span>` : "";
    const gain = isNum(t.value) ? t.value - t.cost : null;
    const weightNow = isNum(t.current) ? wpct(t.current, 1) : wpct(t.weight, 1);
    const total = multi ? `<tr class="total">
        <td>Total</td>
        <td class="r num"><span class="v">${usd(t.cost)}</span>${t.sold.length ? "<small>Starting capital</small>" : ""}</td>
        <td class="r num"><span class="v ${dir(t.day, 2)}">${usdSigned(t.dayGain)}</span><small class="${dir(t.day, 2)}">${pct(t.day, 2)}</small></td>
        <td class="r num"><span class="v ${dir(t.ret)}">${usdSigned(gain)}</span><small class="${dir(t.ret)}">${pct(t.ret)}</small></td>
        <td class="r num"><span class="v">${isNum(t.value) ? usd(t.value) : "–"}</span><small>${isNum(t.current) ? wpct(t.current, 1) : "–"}</small></td>
      </tr>` : "";
    const table = `<div class="table-wrap"><table>
        <thead><tr><th>Company</th><th class="r">Purchase value</th><th class="r">Day gain<small>Day return</small></th><th class="r">Total gain<small>Return</small></th><th class="r">Current value<small>Current weight</small></th></tr></thead>
        <tbody>${t.held.map(holdingRow).join("")}${soldRow(t)}${total}</tbody>
      </table></div>`;
    return `<details id="row-${t.id}" style="--tc:${t.color}">
      <summary class="row-sum">
        <span><span class="b-name">${esc(t.name)}</span>${sub}</span>
        <span class="b-weight num r"><span class="b-val">${usd(isNum(t.value) ? t.value : t.cost)}</span><span class="b-w">${weightNow}</span></span>
        <span class="chip num ${dir(t.ret)}"><span class="chip-usd">${usdSigned(gain)}</span><span class="chip-pct">${pct(t.ret)}</span></span>
        <span class="chev" aria-hidden="true"></span>
      </summary>
      <div class="row-body">
        ${tldr(t, content)}
        <p class="row-figs num"><span>Starting weight:<b>${weight0(t.weight)}</b></span></p>
        ${table}
        ${writeup(t, content)}
        ${changesSection(t, content)}
      </div>
    </details>`;
  }).join("");

  // Tickers: hover shows them on laptops; a tap on the name shows them on touch screens
  $$("#book .co").forEach((co) => co.addEventListener("click", () => {
    if (!canHover()) co.classList.toggle("show-tick");
  }));
}

// ---- Start ------------------------------------------------------------------------
async function init() {
  window.vvStarted = true;            // index.html shows its plain-text version if this never runs
  const [hText, lText, pText, cText, qText] = await Promise.all([
    load("portfolio/holdings.csv"), load("data/latest.json"), load("data/performance.csv"), load("content/theses.json"),
    load("content/checkins.json"),
  ]);
  let checkins = null;
  try { checkins = qText ? JSON.parse(qText) : null; } catch (e) { checkins = null; }
  renderCheckins(checkins);
  if (!hText) {
    $("#q-change").textContent = "The portfolio data couldn’t be loaded. Refresh the page to try again.";
    document.documentElement.classList.remove("js");            // the theses can still be read as text
    return;
  }
  const holdings = parseCSV(hText);
  let latest = null, content = null, perf = null;
  try { latest = lText ? JSON.parse(lText) : null; } catch (e) { latest = null; }
  try { content = cText ? JSON.parse(cText) : null; } catch (e) { content = null; }
  if (pText) {
    perf = parseCSV(pText).map((r) => {
      const o = { date: r.date };
      Object.keys(r).forEach((k) => { if (k !== "date") o[k] = parseFloat(r[k]); });
      return o;
    });
  }
  const theses = buildTheses(holdings, latest, perf);

  renderQuote(perf, latest);
  drawChart(perf);
  renderHeat(theses);
  setupHeatTip(theses);
  renderBook(theses, content);

  $$(".legend-btn").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.bench;
    show[k] = !show[k];
    b.setAttribute("aria-pressed", String(show[k]));
    drawChart(perf);
  }));

  // Clicking or tapping a heat-map block opens that thesis's row and scrolls to it
  const openRow = (id, smooth) => {
    const row = document.getElementById(id);
    if (!row) return;
    row.open = true;
    row.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
    row.querySelector("summary").focus({ preventScroll: true });
  };
  $("#treemap").addEventListener("click", (e) => {
    const tile = e.target.closest(".tile");
    if (!tile) return;
    e.preventDefault();
    $("#heat-tip").style.display = "none";
    openRow(tile.dataset.row, !matchMedia("(prefers-reduced-motion: reduce)").matches);
  });
  if (location.hash.startsWith("#row-")) openRow(location.hash.slice(1), false);
  else restoreReading();
  trackReading();

  // Keep the address bar at plain variantviews.com: links inside the page scroll without adding #… to the URL
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || e.defaultPrevented) return;
    e.preventDefault();
    const id = a.getAttribute("href").slice(1);
    const target = id === "main" && a.classList.contains("brand") ? null : document.getElementById(id);
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (target) {
      if (target.tagName === "DETAILS") target.open = true;
      target.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
      if (target.id === "main") target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
    } else {
      window.scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" });
    }
  });
  if (location.hash) history.replaceState(null, "", location.pathname + location.search);

  let timer;
  window.addEventListener("resize", () => {
    clearTimeout(timer);
    timer = setTimeout(() => { renderHeat(theses); drawChart(perf); }, 150);
  });
}

// Remember what was open and where the reader was, so a reload returns to the same place.
// Kept for this browser tab only (sessionStorage), so a fresh visit still starts at the top.
const READ_KEY = "vv-reading";
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
function detailsKey(d) {
  const row = d.closest('[id^="row-t-"]');
  if (!row) return d.id ? d.id : null;
  if (d === row) return row.id;
  return `${row.id}:${[...row.querySelectorAll("details")].indexOf(d)}`;
}
function saveReading() {
  try {
    const open = [...document.querySelectorAll("details[open]")].map(detailsKey).filter(Boolean);
    sessionStorage.setItem(READ_KEY, JSON.stringify({ open, y: Math.round(window.scrollY) }));
  } catch (e) { /* storage unavailable: nothing is remembered */ }
}
function restoreReading() {
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(READ_KEY) || "null"); } catch (e) { saved = null; }
  if (!saved) return;
  (saved.open || []).forEach((key) => {
    const [rowId, idx] = String(key).split(":");
    const row = document.getElementById(rowId);
    if (!row) return;
    const d = idx === undefined ? row : row.querySelectorAll("details")[Number(idx)];
    if (d) d.open = true;
  });
  requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, saved.y || 0)));
}
function trackReading() {
  document.addEventListener("toggle", saveReading, true);
  let t;
  window.addEventListener("scroll", () => { clearTimeout(t); t = setTimeout(saveReading, 200); }, { passive: true });
  window.addEventListener("pagehide", saveReading);
}

init();

/* The tabs, the logo and the map button on touch screens: iPhones can spend the first tap on a hover effect, so a short touch
   that does not move opens the link itself (the AI page does the same in ai/js/taps.js) */
(() => {
  let from = null;
  document.addEventListener("touchstart", (e) => {
    const t = e.touches[0], a = e.touches.length === 1 && e.target.closest && e.target.closest(".tabs a, .brand, .map-card");
    from = a ? { a, x: t.clientX, y: t.clientY, t: e.timeStamp } : null;
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (from && Math.hypot(e.touches[0].clientX - from.x, e.touches[0].clientY - from.y) > 10) from = null;
  }, { passive: true });
  document.addEventListener("touchend", (e) => {
    const f = from;
    from = null;
    if (!f || !e.cancelable || e.timeStamp - f.t > 700) return;       // (a long press is left to the phone)
    e.preventDefault();
    f.a.click();
  }, { passive: false });
})();
