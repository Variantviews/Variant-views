/* AI trade page: what the page draws over the art.
   Marks: hovering traces a bright outline round the whole object, buildings included, and the selected object glows
   softly. Both follow the object's full silhouette (the smallest convex shape holding everything it draws) and sit on
   top of the art, so no part of the object crosses them.
   Labels: one button per clickable object at its label point, the same size on screen at every zoom, placed in order
   of importance (the selected object, the ends of its lines, districts and groups, the rest). A label that would
   overlap one already placed tries just above or below its point, then waits until zooming in makes room.
   Lines: only those joined to the selected object itself (an area of several layers shows only its group lines),
   each glowing in the colour of its starting district with
   its few words. A link whose other end is not in this scene becomes an arrow off the map, towards where that end
   lives, with a tag naming the place; several links to one place share one arrow. */
(function () {
  'use strict';
  const A = window.AIT;
  const O = (A.overlay = {});
  const SVGNS = 'http://www.w3.org/2000/svg';
  let labelLayer, lineLayer, scene = null, svg = null;
  let labels = [];
  let selected = null, hovered = null, selectedLine = null, linesOn = true;
  let shown = [], exitGroups = [];
  let route = null;          // a power route shown on the map: {lines, objects}
  const hulls = new Map();

  O.init = function () {
    O.watchPresses();
    labelLayer = document.getElementById('labels');
    lineLayer = document.getElementById('lines');
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { sizes.clear(); planFor = ''; measure(); O.update(); });
  };
  /* Arrows, their words and tags are drawn afresh whenever the map changes. If that happens between pressing and
     releasing the mouse, the browser sends no click, so the press is remembered and answered here instead */
  const keyAt = (e) => { const t = e && e.closest && e.closest('.ll, .xt, .ln-hit'); return t ? t.dataset.key || (t.parentNode.dataset && t.parentNode.dataset.key) || null : null; };
  let press = null, onName = null;
  O.watchPresses = function () {
    // A name shown only while the mouse is over its part can go as the button is pressed, and the click would land on the
    // ground behind it and clear the selection: a press on a name is that name's, wherever the name is by the release
    document.addEventListener('mousedown', (e) => { const l = e.button === 0 && e.target.closest && e.target.closest('.lbl:not(.is-stage)'); onName = l ? { el: l, x: e.clientX, y: e.clientY } : null; }, true);
    document.addEventListener('mouseup', (e) => {
      const n = onName;
      onName = null;
      if (!n || e.detail > 1 || A.camera.lastPointer === 'touch' || Math.hypot(e.clientX - n.x, e.clientY - n.y) > 6 || !document.contains(n.el)) return;
      if (e.target.closest && e.target.closest('.lbl') === n.el) return;        // still there: the browser sends its click
      const swallow = (c) => { if (c.isTrusted) { c.stopPropagation(); c.preventDefault(); } };
      document.addEventListener('click', swallow, true);
      setTimeout(() => document.removeEventListener('click', swallow, true), 60);
      n.el.click();
    }, true);
    document.addEventListener('mousedown', (e) => { press = e.button === 0 && keyAt(e.target) ? { el: e.target, key: keyAt(e.target) } : null; }, true);
    document.addEventListener('mouseup', (e) => {
      const p = press;
      press = null;
      if (!p || document.contains(p.el) || A.camera.lastPointer === 'touch' || keyAt(document.elementFromPoint(e.clientX, e.clientY)) !== p.key) return;
      const grp = p.key.startsWith('x:') && exitGroups.find((g) => 'x:' + g.key === p.key);
      A.stage.arrowClick(p.key, () => (grp ? openExit(grp) : A.app.openLine(p.key)));
    }, true);
  };
  O.hideAll = function () { labelLayer.classList.add('is-hidden'); lineLayer.classList.add('is-hidden'); };
  O.showAll = function () { labelLayer.classList.remove('is-hidden'); lineLayer.classList.remove('is-hidden'); O.update(); };

  /* ---------- labels */
  /* Outlines are traced in the background once a scene is shown, areas and districts first, one at a time while the
     browser is idle, so the first hover or selection does not wait for a big area to be traced */
  let traceJob = 0;
  function traceInBackground(sid) {
    const job = ++traceJob;
    const ids = Object.entries(A.D.objects).filter(([, o]) => o.scene === sid)
      .sort((a, b) => (b[1].kind !== 'object') - (a[1].kind !== 'object')).map(([id]) => id);
    const idle = window.requestIdleCallback || ((fn) => setTimeout(() => fn({ timeRemaining: () => 8 }), 60));
    const next = (deadline) => {
      if (job !== traceJob || scene !== sid) return;
      while (ids.length && deadline.timeRemaining() > 4) hull(ids.shift());
      if (ids.length) idle(next, { timeout: 1500 });
    };
    setTimeout(() => { if (job === traceJob && scene === sid && svg) traceDrawing(svg); idle(next, { timeout: 1500 }); }, 700);      // after the scene has settled
  }
  O.setScene = function (sid, el) {
    scene = sid;
    svg = el;
    uiCache = null;
    traceInBackground(sid);
    selected = hovered = selectedLine = route = null;
    plan = null; planFor = '';
    labelLayer.replaceChildren();
    labels = []; namedAs = null;
    const D = A.D;
    const point = (id) => { const c = svg.querySelector('#' + CSS.escape(id)); return c ? [+c.getAttribute('cx'), +c.getAttribute('cy')] : null; };
    for (const [id, o] of Object.entries(D.objects)) {
      if (o.scene !== sid) continue;
      // a name placed outside its object (the landscape's districts) has its own point and side
      const fixed = (D.strings.labelPoints || {})[id];
      const p = fixed ? fixed.at : point(id + '-lbl');
      if (!p) continue;
      const kind = o.kind === 'district' ? 'district' : o.kind === 'group' ? 'group' : 'object';
      const inside = A.stage.canEnter(id);
      const el = A.h('button', {
        type: 'button', class: 'lbl is-' + kind, dataset: { id, d: D.districtOfObject(id) },
        // the selected name of something with an inside reads "Go inside": pressing it goes in
        onclick: (e) => { e.stopPropagation(); if (inside && selected === id && !A.follow.isActive()) A.stage.enter(id); else A.stage.tap(id); },
      }, kind === 'district' ? A.h('span', { class: 'sw', 'aria-hidden': 'true' }) : null, A.h('span', { class: 'lbl-name' }, o.label), A.h('span', { class: 'lbl-in' }),
      inside ? A.h('span', { 'aria-hidden': 'true', class: 'lbl-look', html: '<svg class="lbl-ico" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5M10.5 8v5M8 10.5h5"/></svg>' }) : null,
      inside ? A.h('span', { 'aria-hidden': 'true', class: 'lbl-go', html: 'Go inside<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>' }) : null);
      if (inside) el.setAttribute('aria-label', o.label + ', has an inside');
      el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') A.stage.hover(id); });
      el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') A.stage.hover(null); });
      // reached by keyboard: the same bright outline as hovering, and the object brought into view
      el.addEventListener('focus', () => { if (el.matches(':focus-visible')) { A.stage.hover(id); A.app.keepVisible(id); } });
      el.addEventListener('blur', () => A.stage.hover(null));
      labelLayer.appendChild(el);
      // how big the object is drawn, so its name can wait until it is big enough on screen to read
      const g = svg.querySelector('#' + CSS.escape(id));
      const hit = g && g.querySelector(':scope > .hit');
      let size = 0;
      try { const bb = (hit || g).getBBox(); size = Math.max(bb.width, bb.height); } catch (err) { size = 0; }
      labels.push({ id, el, x: p[0], y: p[1], kind, w: 0, h: 0, size, opens: !!o.opens, side: fixed ? fixed.side : null });
    }
    // stage labels in a pop-up (the turbine's six steps): small, not clickable
    const stages = (D.strings.stageLabels || {})[sid] || {};
    for (const [id, text] of Object.entries(stages)) {
      const p = point(id);
      if (!p) continue;
      const el = A.h('span', { class: 'lbl is-stage' }, text);
      labelLayer.appendChild(el);
      labels.push({ id, el, x: p[0], y: p[1], kind: 'stage', w: 0, h: 0 });
    }
    measure();
    labelLayer.classList.remove('is-hidden');
    lineLayer.classList.remove('is-hidden');
    computeLines();
    hintIds = Object.keys(D.objects).filter((id) => D.objects[id].scene === sid && D.objects[id].opens);
    hintUntil = performance.now() + 2800;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { hintIds = []; O.update(); }, 2850);
    precompute(sid);
  };
  let hintIds = [], hintUntil = 0, hintTimer = 0;
  O.pulse = function (ids, ms) {
    hintIds = ids.slice();
    hintUntil = performance.now() + (ms || 1800);
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { hintIds = []; O.update(); }, (ms || 1800) + 50);
    O.update();
  };
  /* Outlines take a moment to work out; do it for the whole scene while the reader looks around */
  function precompute(sid) {
    const ids = Object.keys(A.D.objects).filter((id) => A.D.objects[id].scene === sid);
    const idle = window.requestIdleCallback || ((f) => setTimeout(() => f({ timeRemaining: () => 8 }), 60));
    const step = (dl) => {
      while (ids.length && scene === sid && dl.timeRemaining() > 4) hull(ids.shift());
      if (ids.length && scene === sid) idle(step);
    };
    idle(step);
  }
  function measure() { labels.forEach((L) => { L.w = L.el.offsetWidth; L.h = L.el.offsetHeight; }); }

  // with something selected, a name shown by pointing at its part stays a moment after the mouse leaves the part, so the
  // mouse can get to the name
  let linger = null, lingerEnd = 0, pointedAt = 0;
  const pointed = (id) => id === hovered || id === linger;
  O.setHover = function (id) {
    // (only one the mouse rested on: sweeping across the map does not leave a trail of names)
    const now = performance.now(), rested = now - pointedAt > 90;
    if (hovered !== id) pointedAt = now;
    if (hovered && hovered !== id && selected && hovered !== selected && rested) {
      linger = hovered;
      clearTimeout(lingerEnd);
      lingerEnd = setTimeout(() => { linger = null; O.update(); }, 450);
    }
    if (id === linger) linger = null;
    hovered = id;
    labels.forEach((L) => L.el.classList.toggle('is-hover', L.id === id));
    O.update();
  };
  O.setSelected = function (id) {
    selected = id;
    selectedLine = null;
    labels.forEach((L) => {
      const was = L.el.classList.contains('is-selected'), is = L.id === id;
      L.el.classList.toggle('is-selected', is);
      if (was === is || !A.stage.canEnter(L.id)) return;
      L.el.setAttribute('aria-label', is ? 'Go inside ' + A.D.obj(L.id).label : A.D.obj(L.id).label + ', has an inside');
      L.w = L.el.offsetWidth; L.h = L.el.offsetHeight;            // (the name is wider with Go inside on it)
    });
    computeLines();
    O.update();
  };
  /* A tag shows the open card's name when that differs from its own, with its own after it; null puts every tag back */
  let namedAs = null;
  O.nameAs = function (id, text) {
    const key = id ? id + '|' + text : null;
    if (key === namedAs) return;
    namedAs = key;
    labels.forEach((L) => {
      const own = A.D.obj(L.id), on = L.id === id;
      if (!own || (!on && !L.el.classList.contains('is-as'))) return;
      L.el.classList.toggle('is-as', on);
      L.el.querySelector('.lbl-name').textContent = on ? text : own.label;
      L.el.querySelector('.lbl-in').textContent = on ? '\u00b7 in ' + own.label : '';
      L.w = L.el.offsetWidth; L.h = L.el.offsetHeight;
    });
    plan = null; planFor = '';
    if (svg) O.update();
  };
  O.setLinesOn = function (on) { linesOn = on; computeLines(); O.update(); };
  O.setRoute = function (r) { route = r; computeLines(); O.update(); };
  /* A row of the card's Relationships list under the mouse: light its line (or arrow) and the thing at the other end */
  let emph = null;
  O.emphasise = function (e) {
    emph = e;
    O.update();
    const other = e ? (e.line ? (() => { const l = A.D.lines.find((x) => x.id === e.line); return l && (l.from === selected ? l.to : l.from); })()
      : (shown.find((l) => l.link === e.link) || {})) : null;
    const otherId = e && e.line ? other : other && (other.from === selected ? other.to : other.from);
    A.stage.hover(otherId && A.D.obj(otherId) ? otherId : null);
  };
  const lit = (l) => emph && ((emph.line && emph.line === l.id) || (emph.link && l.link === emph.link) ||
    (emph.line && l.between && false));
  const litExit = (grp) => emph && grp.items.some((it) => (emph.link && it.link === emph.link) || (emph.line && it.line === emph.line));
  O.setSelectedLine = function (key) { selectedLine = key; O.update(); };
  O.shownLines = () => shown.slice();
  O.outlinePath = (id) => hullPath(id);      // the traced outline on screen (for the checks)
  O.nearArt = function (x, y, margin) {        // x, y: page coordinates
    const els = [svg];
    const behind = A.stage.backSvg && A.stage.backSvg();
    if (behind && behind !== svg && !A.stage.inPanel()) els.push(behind);
    for (const el of els) {
      if (!el) continue;
      const ctm = el.getScreenCTM();
      if (!ctm) continue;
      const rings = traceDrawing(el);
      const inv = ctm.inverse(), sc = Math.hypot(ctm.a, ctm.b) || 1;
      const px = inv.a * x + inv.c * y + inv.e, py = inv.b * x + inv.d * y + inv.f, tol = margin / sc;
      if (!rings) {                              // not traced yet: its box will do
        const bb = el.getBBox ? el.getBBox() : null;
        if (bb && px > bb.x - tol && px < bb.x + bb.width + tol && py > bb.y - tol && py < bb.y + bb.height + tol) return true;
        continue;
      }
      for (const r of rings) {
        let inside = false;
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const [xi, yi] = r[i], [xj, yj] = r[j];
          if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
        }
        if (inside) return true;
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const [x1, y1] = r[j], [x2, y2] = r[i], vx = x2 - x1, vy = y2 - y1, l2 = vx * vx + vy * vy || 1;
          const tt = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / l2));
          if (Math.hypot(px - x1 - tt * vx, py - y1 - tt * vy) <= tol) return true;
        }
      }
    }
    return false;
  };
  O.isShadow = (el, root) => isShadow(el, root);
  O.shownExitLines = () => exitGroups.flatMap((g) => g.items.map((i) => i.line).filter(Boolean));   // lines drawn as arrows off the map
  O.shownExits = () => exitGroups.map((g) => ({ place: g.place, toward: g.toward, origin: g.origin || null, key: g.key, label: g.label || null, items: g.items.map((i) => Object.assign({}, i)) }));
  O.openExitFor = (toward) => { const g = exitGroups.find((x) => x.toward === toward); if (g) openExit(g); };
  O.exitGroups = () => exitGroups.slice();
  /* Where a part's own name stands, in the scene's units */
  O.namePoint = (id) => { const L = labels.find((x) => x.id === id); return L ? [L.x, L.y] : null; };
  /* Where the names of the parts joined to the selection stand, in the scene's units */
  O.partners = () => {
    const ids = new Set(shown.flatMap((l) => [l.from, l.to]));
    ids.delete(selected);
    return labels.filter((L) => ids.has(L.id)).map((L) => [L.x, L.y]);
  };

  /* ---------- the selected object's lines and exits */
  function computeLines() {
    shown = [];
    exitGroups = [];
    if (!linesOn || !scene) { focus(); return; }
    if (!selected && route) { routeLines(); focus(); return; }
    if (!selected) { focus(); return; }
    const r = linesFor(selected);
    shown = r.shown;
    exitGroups = r.exits;
    labelGroups(selected);
    // the five-arrow limit: arrows to other scenes the Grouped arrows tab marks as not shown are not drawn; their
    // relationships stay in the component's Relationships list
    const hidden = (A.D.strings.groupedArrows || []).filter((x) => x.object === selected && x.shown === false).map((x) => x.toward);
    if (hidden.length) exitGroups = exitGroups.filter((g) => !hidden.includes(g.toward));
    focus();
  }
  /* Objects not connected to the selection dim (stage.setFocus); nothing dims without lines to show the connections */
  function focus() {
    // (Follow a chip, whose arrows are off: everything but the stop's own part fades)
    if (!linesOn && selected && A.follow.isActive()) { A.stage.setFocus(new Set([selected])); return; }
    if (!linesOn || (!selected && !route)) { A.stage.setFocus(null); return; }
    const ids = new Set();
    if (selected) ids.add(selected);
    shown.forEach((l) => { ids.add(l.from); ids.add(l.to); });
    exitGroups.forEach((g) => { if (g.origin) ids.add(g.origin); });
    if (route && !selected) route.objects.forEach((id) => ids.add(id));
    A.stage.setFocus(ids);
  }
  /* The lines and exits for one object: those joined to it itself */
  function linesFor(selected) {
    const shown = [];
    const D = A.D;
    // an area made of several layers shows only its group lines; the links between its layers are one click away
    // in its panel, and drawing them all at once turns into a tangle
    const o = D.obj(selected);
    const g0 = o && o.kind === 'group' ? D.group(o.group) : null;
    const groupOnly = !!(g0 && !g0.reuseLayer && g0.layers.length > 1);
    const groups = new Map();
    const group = (key, base) => { if (!groups.has(key)) groups.set(key, Object.assign({ key, items: [] }, base)); return groups.get(key); };
    // The layer the selected object stands for: its own, or for a part with no layer of its own (the nuclear plant,
    // the fuel cells) the layer its description leads to. The data anchors each layer's lines and exits on one object
    // per scene, so lines of that layer anchored elsewhere (on a second copy, or on the area that lists the layer) are
    // drawn from the selected object instead.
    const layer = !groupOnly && o ? (o.layer || (o.kind === 'group' && D.group(o.group).reuseLayer) || o.lineLayer || null) : null;
    const anchors = new Set();
    if (layer) {
      for (const [id, x] of Object.entries(D.objects)) {
        if (id === selected || x.scene !== scene) continue;
        if ((x.layer === layer && x.kind !== 'group') || (x.kind === 'group' && D.group(x.group).layers.includes(layer))) anchors.add(id);
      }
    }
    const involves = (linkId) => { const k = D.layerLinks.get(linkId); return k.from === layer || k.to === layer; };
    const twin = (id) => anchors.has(id);
    const seenLine = new Set();
    for (const raw of D.linesByScene.get(scene) || []) {
      if (raw.shown === false) continue;       // not drawn (the Line display tab); still in the Relationships lists
      let l = raw;
      if (l.kind === 'layer' && layer) {
        // only the end standing for the selected object's layer moves to it: lithography's line to the Chip fab
        // (Foundries) keeps its Chip fab end, although the Chip fab area also lists lithography among its layers
        const k = D.layerLinks.get(l.link);
        const moveFrom = k.from === layer && twin(l.from), moveTo = k.to === layer && twin(l.to);
        if (moveFrom || moveTo) {
          l = Object.assign({}, l, { from: moveFrom ? selected : l.from, to: moveTo ? selected : l.to });
          if (l.from === l.to) continue;
        }
      }
      if (l.from !== selected && l.to !== selected) continue;
      if (groupOnly && l.kind === 'layer') continue;
      if (l.kind === 'layer') { if (seenLine.has(l.link)) continue; seenLine.add(l.link); }
      const other = l.from === selected ? l.to : l.from;
      if (D.endpoints[other]) {           // a line to a bare point at the scene's edge leaves the scene too
        const ep = D.endpoints[other];
        const g = group('d:' + ep.district, { toward: ep.district, place: D.district(ep.district).name });
        g.point = other;
        g.items.push({ dir: l.from === selected ? 'out' : 'in', line: l.id, label: l.label });
      } else {
        shown.push(l);
      }
    }
    const sceneExits = (D.exits || {})[scene] || {};
    const myExits = groupOnly ? [] : (sceneExits[selected] || []).concat(
      Object.keys(sceneExits).filter(twin).flatMap((id) => sceneExits[id]).filter((e) => involves(e.link)));
    const seenLinks = new Set();
    for (const e of myExits) {
      if (seenLinks.has(e.link)) continue;
      seenLinks.add(e.link);
      const key = e.toward ? 'd:' + e.toward : 'l:' + e.other;
      const place = e.toward ? D.district(e.toward).name : D.layerName(e.other);
      group(key, { toward: e.toward, other: e.toward ? null : e.other, place })
        .items.push({ dir: e.dir, link: e.link, label: D.layerLinks.get(e.link).label });
    }
    return { shown, exits: [...groups.values()] };
  }

  /* An arrow carrying two or more relationships takes its label, and the order its card lists them in, from the
     Grouped arrows tab (by the selected component and the destination scene); relationships the tab does not list
     keep their place after those it does */
  function labelGroups(sel) {
    const rows = A.D.strings.groupedArrows || [];
    for (const g of exitGroups) {
      if (g.items.length < 2) continue;
      const row = rows.find((x) => x.object === sel && x.toward === g.toward);
      if (!row) continue;
      g.label = row.label;
      const rank = (it) => { const i = row.order.findIndex((o) => (o.link !== undefined && o.link === it.link) || (o.line && o.line === it.line)); return i < 0 ? 999 : i; };
      g.items = g.items.slice().sort((a, b) => rank(a) - rank(b));
      g.chosen = g.items[0];
    }
  }

  /* A power route: its lines, with the end at the data centre drawn as an arrow off the map */
  function routeLines() {
    const D = A.D, groups = new Map();
    for (const id of route.lines) {
      const l = D.lines.find((x) => x.id === id);
      if (!l || l.shown === false) continue;
      const end = D.endpoints[l.to] ? l.to : D.endpoints[l.from] ? l.from : null;
      if (!end) { shown.push(l); continue; }
      const origin = end === l.to ? l.from : l.to, ep = D.endpoints[end];
      const key = 'd:' + ep.district + ':' + origin;
      if (!groups.has(key)) groups.set(key, { key, origin, point: end, toward: ep.district, place: D.district(ep.district).name, items: [] });
      groups.get(key).items.push({ dir: end === l.to ? 'out' : 'in', line: l.id, label: l.label });
    }
    exitGroups = [...groups.values()];
  }

  /* ---------- placing everything for the current camera */
  /* Areas names keep clear of: the buttons over the map and the card (laptops; on phones the sheet is separate). They
     are measured when something changes them (the card opening, growing or closing, a new scene, a resize) and once a
     second besides, not on every frame: measuring forces the browser to lay out the page again mid-frame. */
  let uiCache = null, uiAt = 0, uiCard = null, hidden = { top: 0, bottom: 0 };
  const cardArea = () => { uiRects(); return uiCard; };
  O.uiChanged = () => { uiCache = null; };
  function uiRects() {
    const now = performance.now();
    if (uiCache && now - uiAt < 1000) return uiCache;
    const vp = labelLayer.getBoundingClientRect(), out = [];
    // how much of the map lies above and below the window (on laptops the map is as tall as the window)
    hidden = A.sheet.isPhone() ? { top: 0, bottom: 0 } : { top: Math.max(0, Math.min(vp.height - 200, -vp.top)), bottom: Math.max(0, Math.min(vp.height - 200, vp.bottom - window.innerHeight)) };
    document.querySelectorAll('.ait-bar.is-over > button:not([hidden]), #stage .ait-back:not([hidden]), #stage .ait-reset').forEach((c) => {
      const r = c.getBoundingClientRect();
      if (r.width) out.push({ x: r.left - vp.left - 6, y: r.top - vp.top - 6, w: r.width + 12, h: r.height + 12 });
    });
    uiCard = null;
    if (!A.sheet.isPhone() && document.querySelector('.ait-body').classList.contains('has-card')) {
      const r = document.getElementById('panel').getBoundingClientRect();
      if (r.width) { uiCard = { x: r.left - vp.left, y: r.top - vp.top, w: r.width, h: r.height }; out.push({ x: uiCard.x - 4, y: uiCard.y - 4, w: uiCard.w + 8, h: uiCard.h + 8 }); }
    }
    uiCache = out; uiAt = now;
    return out;
  }
  O.update = function () {
    if (!svg) return;
    const cam = A.camera, size = cam.size();
    const placed = [];
    // the stage's own controls (zoom buttons, back button) are kept clear of labels and tags
    placed.push(...uiRects());
    const ends = new Set();
    shown.forEach((l) => { ends.add(l.from); ends.add(l.to); });
    exitGroups.forEach((g) => { if (g.origin && g.origin !== selected) ends.add(g.origin); });
    if (route && !selected) route.objects.forEach((id) => ends.add(id));
    if (linesOn && (selected || route)) ensurePlan();
    namesNow.clear();
    // order of importance: the selection, the ends of its lines, districts, things that open a close-up or pop-up
    // (the way into the next level), areas, then the rest
    const opens = (id) => { const o = A.D.obj(id); return !!(o && o.opens); };
    // with something selected and lines on, only the names that matter show: the selection, what its lines reach,
    // and whatever the mouse is on or the keyboard has reached. On a touch screen (no hover to bring a name back) the
    // rest show faded, after the others; elsewhere they wait until lines go off or the selection is cleared. (The
    // turbine's step labels stay: they explain the picture rather than name a part.)
    const touchOnly = window.matchMedia('(hover: none)').matches;
    const isQuiet = (L) => !!(selected && linesOn && L.kind !== 'stage' && L.id !== selected && !ends.has(L.id) &&
      !pointed(L.id) && L.el !== document.activeElement);
    // a name showing only because the mouse is on its part (or the keyboard has reached it) comes after everything else,
    // so pointing at things never moves the arrows, names and labels already there
    const isExtra = (L) => !!(selected && linesOn && L.kind !== 'stage' && L.id !== selected && !ends.has(L.id) && (pointed(L.id) || L.el === document.activeElement));
    const prio = (L) => (isQuiet(L) ? 10 : isExtra(L) ? 8 : 0) + (L.id === selected ? 0 : L.id === hovered ? 0.5 : ends.has(L.id) ? 1 : L.kind === 'district' ? 2 : opens(L.id) ? 2.5
      : L.kind === 'group' || L.kind === 'stage' ? 3 : 4);
    const fitsIn = (rects, r) => !rects.some((q) => r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y);
    const inset = A.stage.inset();          // a close-up's panel is inset from the stage's edge
    // names never overlap each other, line words or arrow tags: each tries the spot it had last time, then others
    // round its point; with no clear spot it waits, hidden (Tab can still reach it)
    const anchorIn = (px, py, L) => px > -L.w / 2 && px < size.w + L.w / 2 && py > -L.h && py < size.h + L.h;
    // the selection's name and the names its arrows reach show whenever their part is in view, even if the name's own
    // point (often just below the part) has slipped off the map: the name is brought into view and fits round the rest
    const partIn = (L) => {
      if (L.id !== selected && !ends.has(L.id)) return false;
      const b = A.stage.screenBox(L.id);
      return !!b && b.x + b.w > 0 && b.x < size.w && b.y + b.h > 0 && b.y < size.h;
    };
    const V = liveView();
    const placeOne = (L, rects) => {
      const [px, py] = cam.toScreen(L.x, L.y + A.chip.dy(L.id));
      let spot = null;
      // an object's name appears once the object is drawn big enough on screen to read; areas always show theirs
      // (a close-up or pop-up has only a handful of parts, each the point of it: their names always show)
      const nearEnough = L.kind !== 'object' || A.stage.inPanel() || L.opens || L.size * cam.get().k >= 46 || L.id === selected ||
        pointed(L.id) || ends.has(L.id) || L.el === document.activeElement;
      const quiet = isQuiet(L), extra = isExtra(L);
      L.el.classList.toggle('is-quiet', quiet && touchOnly);
      if (quiet && !touchOnly) {
        // nothing: hidden below like a name without room
      } else if (L.side || (nearEnough && (anchorIn(px, py, L) || partIn(L)))) {
        const sp = namePlaces(L, V, L.id === selected || extra);
        // its default place first (with something selected, the one its plan chose), then the place it had last, then the
        // rest in order; a faded name (touch screens) keeps its default place or waits
        const home = Math.min(sp.n - 1, (selected || route) && plan && plan.names.has(L.id) ? plan.names.get(L.id) : 0);
        const order = [home];
        if (!(quiet && touchOnly)) {
          if (L.lastTry > 0 && L.lastTry < sp.n && L.lastTry !== home) order.push(L.lastTry);
          for (let i = 0; i < sp.n; i++) if (i !== home && i !== L.lastTry) order.push(i);
        }
        for (const i of order) {
          const [x, y] = sp.at(i), r = { x: x - L.w / 2 - 3, y: y - L.h / 2 - 2, w: L.w + 6, h: L.h + 4 };
          if (fitsIn(rects, r)) { spot = { r, x, y }; if (L.lastTry !== undefined && L.lastTry !== i) { spotMoves++; moveLog.push('name ' + L.id + ' ' + L.lastTry + '>' + i); } L.lastTry = i; break; }
        }
        // the selected part's name always shows: with no clear place it keeps its default
        if (!spot && L.id === selected) {
          const [x, y] = sp.at(home);
          spot = { r: { x: x - L.w / 2 - 3, y: y - L.h / 2 - 2, w: L.w + 6, h: L.h + 4 }, x, y }; L.lastTry = home;
        }
      }
      L.el.classList.toggle('is-off', !spot);
      L.el.classList.toggle('is-end', ends.has(L.id) && L.id !== selected);
      if (spot) { rects.push(spot.r); namesNow.set(L.id, { x: Math.round(spot.x), y: Math.round(spot.y), w: L.w, h: L.h }); }
      // a label without room is invisible but keeps its place, so Tab can still reach it and show it
      const at = spot || { x: Math.min(Math.max(px, inset + L.w / 2 + 4), size.w - inset - L.w / 2 - 4), y: py };
      L.el.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px) translate(-50%, -50%)`;
    };
    lineLayer.replaceChildren();
    A.$$('.ll, .xt', labelLayer).forEach((n) => n.remove());
    lineLayer.setAttribute('viewBox', `0 0 ${size.w} ${size.h}`);
    const linesKey = (selected || '') + '|' + shown.map((l) => l.id).join(',') + '|' + exitGroups.map((g) => g.key).join(',') + '|' + linesOn;
    freshLines = linesKey !== lastLinesKey;
    lastLinesKey = linesKey;
    drawMarks();
    if (freshLines) { wordAt.clear(); tagAt.clear(); labels.forEach((L) => { L.lastTry = undefined; }); }    // a new selection starts from its plan
    // Order: the selection's name (its arrows start or end there), the other scenes' tags (they hold the scene's or the
    // screen's edge), the names the arrows reach, then the arrows between the tags as placed, their words, and last the
    // names that only matter for the moment (the one under the mouse; on touch screens, the faded ones)
    const taken = placed, sorted = labels.slice().sort((a, b) => prio(a) - prio(b));
    const selL = sorted.find((L) => L.id === selected), origins = new Set(exitGroups.map((g) => g.origin).filter(Boolean));
    const early = sorted.filter((L) => L === selL || origins.has(L.id)), later = [];
    early.forEach((L) => placeOne(L, taken));
    missing = 0;
    const tags = tagsNow = placeTags(taken, V);
    for (const L of sorted) {
      if (early.includes(L)) continue;
      if (isExtra(L) || (touchOnly && isQuiet(L))) later.push(L);
      else placeOne(L, taken);
    }
    drawArrows(taken, tags, V);
    later.forEach((L) => placeOne(L, taken));
  };
  const namesNow = new Map();                            // the names showing now, by part, with their boxes

  /* The places a name can take, in order, in a given view: its own point first, then steps round it. A district's name
     on the landscape sits outside its district, above or below, and slides along there. The selection's name searches
     wider, spiralling out, as it must show. Every place is held inside the map. */
  function namePlaces(L, V, wide) {
    const inset = A.stage.inset(), W = V.size.w, H = V.size.h, [px, py] = V.to(L.x, L.y + A.chip.dy(L.id));
    const X = (x) => Math.min(Math.max(x, inset + L.w / 2 + 4), W - inset - L.w / 2 - 4);
    const top = A.stage.insetTop(), seen = V.live || V.area ? hidden : { top: 0, bottom: 0 };
    // (the selected part's name keeps to the part of the map in the window, with room below it for other scenes' tags,
    // unless the part itself has left the window)
    const low = wide && py < H - seen.bottom + L.h ? seen.bottom + (L.id === selected && linesOn && !A.sheet.isPhone() && !A.stage.inPanel() ? 52 : 0) : 0;
    const Y = (y) => Math.min(Math.max(y, top + L.h / 2 + 4), H - low - inset - L.h / 2 - 4);
    if (L.side) {
      // (a district's name is always in the part of the map in the window)
      const cut = V.live || V.area ? hidden : { top: 0, bottom: 0 };
      const Y = (y) => Math.min(Math.max(y, cut.top + inset + L.h / 2 + 4), H - cut.bottom - inset - L.h / 2 - 4);
      const out = L.side === 'above' ? -1 : 1, step = L.h + 3, base = L.side === 'above' ? py - L.h / 2 - 2 : py + L.h / 2 + 2;
      const t = [[0, 0], [-0.55 * L.w, 0], [0.55 * L.w, 0], [0, out * step], [-1.1 * L.w, 0], [1.1 * L.w, 0], [-0.55 * L.w, out * step], [0.55 * L.w, out * step], [-1.7 * L.w, 0], [1.7 * L.w, 0]];
      return { n: t.length, at: (i) => [X(X(px) + t[i][0]), Y(Y(base) + t[i][1])] };
    }
    const up = L.h + 3, side = L.w * 0.55, sx = X(px), sy = Y(py);      // a point that has slipped off the map is brought in first
    let t = L.kind === 'object' || L.kind === 'stage' ? [[0, 0], [0, -up], [0, up], [-side, 0], [side, 0], [-side, -up], [side, -up], [-side, up], [side, up], [0, -2 * up], [0, 2 * up]]
      : [[0, 0], [0, -up], [-side, 0], [side, 0], [0, up], [-side, -up], [side, -up]];
    if (wide) {
      const more = [];
      for (const dy of [0, -1, 1, -2, 2, -3, 3, -4]) for (const dx of [0, -1, 1, -2, 2]) more.push([dx * side, dy * up]);
      more.sort((p, q) => Math.hypot(p[0] / side, p[1] / up) - Math.hypot(q[0] / side, q[1] / up));
      t = more;
    }
    return { n: t.length, at: (i) => [X(sx + t[i][0]), Y(sy + t[i][1])] };
  }

  /* The selection glow: a crisp white rim round the selected part's own drawing, so it follows every edge rather than
     an outline of a few points, with a faint grey shadow so it shows on light floors. Its width is set in screen pixels
     at every redraw, so it looks the same at any zoom. */
  let glowing = [];
  function glowArt(ids) {
    const els = svg ? ids.map((id) => svg.querySelector('#' + CSS.escape(id))).filter(Boolean) : [];
    glowing.forEach((el) => { if (!els.includes(el)) { el.style.filter = ''; el.__glowZoom = 0; el.classList.remove('is-glow'); } });
    els.forEach((el) => {
      el.classList.add('is-glow');
      // an area or a district is too big to filter cheaply: it gets its traced outline drawn as a glowing rim instead
      const o = A.D.obj(el.id);
      if (o && (o.kind === 'group' || o.kind === 'district')) { el.style.filter = ''; return; }
      // the rim's width is set again only when the zoom has changed noticeably
      const zoom = A.camera.get().k;
      if (el.style.filter && el.__glowZoom && Math.abs(zoom / el.__glowZoom - 1) < 0.03) return;
      el.__glowZoom = zoom;
      const m = el.getScreenCTM(), sc = m ? Math.hypot(m.a, m.b) || 1 : 1;     // screen pixels per drawing unit
      const k = (n) => (n / sc).toFixed(3);
      // a crisp white rim, a soft white glow round it, and a faint grey edge so it shows on the pale floors too
      el.style.filter = `drop-shadow(0 0 ${k(0.9)}px #fff) drop-shadow(0 0 ${k(0.9)}px #fff) drop-shadow(0 0 ${k(6)}px rgba(255, 255, 255, 1)) ` +
        `drop-shadow(0 0 ${k(12)}px rgba(255, 255, 255, 0.75)) drop-shadow(0 0 ${k(3)}px rgba(22, 32, 44, 0.35))`;
    });
    glowing = els;
  }

  /* ---------- marks: the hover outline and the selection glow */
  /* The outline follows the object's real shape. Its shapes (leaving out shadows, its tap area and its points) are
     drawn into a small offscreen mask, grown by a few pixels, and traced round; each separate piece gets its own loop.
     Worked out once per object and kept. */
  // ground shadows only (plaza-shadow, floor-shadow); sh and metal-sh are the shaded sides of buildings and machines
  const SHADOW = /shadow/;
  function isShadow(el, root) {
    for (let e = el; e && e !== root; e = e.parentElement) {
      if (e.classList) for (const c of e.classList) if (SHADOW.test(c) || c === 'hit' || c === 'outline' || c === 'pt') return true;
    }
    return false;
  }
  function hull(id) {
    const key = scene + ':' + id;
    if (hulls.has(key)) return hulls.get(key);
    const g = svg.querySelector('#' + CSS.escape(id));
    const root = svg.getScreenCTM();
    if (!g || !root) return null;
    // not while the picture has no size on screen (arriving in a scene): everything would measure as one point
    const shown = svg.getBoundingClientRect();
    if (!shown.width || !shown.height || !Math.hypot(root.a, root.b)) return null;
    const inv = root.inverse();
    /* What is drawn, as it is drawn: each shape's own geometry (curves, separate pieces and holes included), filled
       only if it has a fill and outlined only if it has a line, at its own line width. Tap areas (transparent), shapes
       that are hidden or fully transparent, and ground shadows are left out. */
    const shapes = [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const none = (v) => !v || v === 'none' || v === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(v);
    // each layer's answer is kept for this trace, so a big area's parent layers are looked up once, not per shape
    const seen = new Map();
    const visible = (el) => {
      if (!el || el === g.parentNode) return true;
      if (seen.has(el)) return seen.get(el);
      let ok = !(el.classList && (el.classList.contains('hit') || el.classList.contains('outline')));
      if (ok) { const cs = getComputedStyle(el); ok = cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) >= 0.05; }
      if (ok) ok = visible(el.parentNode);
      seen.set(el, ok);
      return ok;
    };
    g.querySelectorAll('path, rect, circle, ellipse, polygon, polyline, line, use').forEach((el) => {
      if (isShadow(el, g) || !visible(el)) return;
      const cs = getComputedStyle(el);
      const fill = !none(cs.fill) && parseFloat(cs.fillOpacity) > 0.05;
      const sw = parseFloat(cs.strokeWidth) || 0, stroke = !none(cs.stroke) && sw > 0 && parseFloat(cs.strokeOpacity) > 0.05;
      const tag = el.tagName.toLowerCase();
      if (!fill && !stroke && tag !== 'use') return;
      let bb;
      try { bb = el.getBBox(); } catch (err) { return; }
      if (!bb || (!bb.width && !bb.height)) return;
      const sc = el.getScreenCTM();
      if (!sc) return;
      const m = inv.multiply(sc), pad0 = stroke ? sw / 2 : 0;
      [[bb.x - pad0, bb.y - pad0], [bb.x + bb.width + pad0, bb.y - pad0], [bb.x - pad0, bb.y + bb.height + pad0], [bb.x + bb.width + pad0, bb.y + bb.height + pad0]].forEach(([x, y]) => {
        const X = m.a * x + m.c * y + m.e, Y = m.b * x + m.d * y + m.f;
        if (X < x0) x0 = X; if (Y < y0) y0 = Y; if (X > x1) x1 = X; if (Y > y1) y1 = Y;
      });
      let path;
      if (tag === 'path') path = new Path2D(el.getAttribute('d') || '');
      else if (tag === 'rect') { path = new Path2D(); path.rect(+el.getAttribute('x') || 0, +el.getAttribute('y') || 0, bb.width, bb.height); }
      else if (tag === 'circle' || tag === 'ellipse') { path = new Path2D(); path.ellipse(bb.x + bb.width / 2, bb.y + bb.height / 2, bb.width / 2, bb.height / 2, 0, 0, 2 * Math.PI); }
      else if (tag === 'polygon' || tag === 'polyline') { path = new Path2D(); [...el.points].forEach((q, i) => (i ? path.lineTo(q.x, q.y) : path.moveTo(q.x, q.y))); if (tag === 'polygon') path.closePath(); }
      else if (tag === 'line') { path = new Path2D(); path.moveTo(+el.getAttribute('x1'), +el.getAttribute('y1')); path.lineTo(+el.getAttribute('x2'), +el.getAttribute('y2')); }
      else { path = new Path2D(); path.rect(bb.x, bb.y, bb.width, bb.height); }          // a reused symbol: its box
      shapes.push({ m, path, fill: fill || tag === 'use', stroke, sw, rule: cs.fillRule === 'evenodd' ? 'evenodd' : 'nonzero' });
    });
    if (!shapes.length) { hulls.set(key, null); return null; }
    const bw = x1 - x0, bh = y1 - y0, s = Math.min(4, 640 / Math.max(bw, bh, 1)), pad = 10, grow = 3;
    const W = Math.ceil(bw * s) + 2 * pad, H = Math.ceil(bh * s) + 2 * pad;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = ctx.strokeStyle = '#000'; ctx.lineJoin = ctx.lineCap = 'round';
    shapes.forEach((sh) => {
      ctx.setTransform(s * sh.m.a, s * sh.m.b, s * sh.m.c, s * sh.m.d, s * (sh.m.e - x0) + pad, s * (sh.m.f - y0) + pad);
      if (sh.fill) ctx.fill(sh.path, sh.rule);
      if (sh.stroke) { ctx.lineWidth = sh.sw; ctx.stroke(sh.path); }
    });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const px = ctx.getImageData(0, 0, W, H).data, on = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) on[i] = px[i * 4 + 3] > 60 ? 1 : 0;
    grown(on, W, H, Math.max(1, Math.round(grow * Math.min(1.5, s))));      // the outline sits a few pixels clear of the drawing
    const rings = traceRings(on, W, H).map((r) => simplifyRing(r, 0.9).map(([a, b]) => [(a - pad) / s + x0, (b - pad) / s + y0 - A.chip.dy(id)]))
      .filter((r) => r.length >= 3);
    // a trace that came out as a dot is not kept: the next frame tries again
    if (!rings.length || bw < 2 || bh < 2) return null;
    hulls.set(key, rings);
    return rings;
  }
  /* The outline of a whole scene's drawing, traced once like a part's (for telling whether the pointer is near the art) */
  function traceDrawing(svgEl) {
    const key = 'drawing:' + (svgEl.getAttribute('data-scene') || '');
    if (hulls.has(key)) return hulls.get(key);
    const g = svgEl, svg = svgEl, id = null;
    const root = svgEl.getScreenCTM();
    if (!g || !root) return null;
    // not while the picture has no size on screen (arriving in a scene): everything would measure as one point
    const shown = svg.getBoundingClientRect();
    if (!shown.width || !shown.height || !Math.hypot(root.a, root.b)) return null;
    const inv = root.inverse();
    /* What is drawn, as it is drawn: each shape's own geometry (curves, separate pieces and holes included), filled
       only if it has a fill and outlined only if it has a line, at its own line width. Tap areas (transparent), shapes
       that are hidden or fully transparent, and ground shadows are left out. */
    const shapes = [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const none = (v) => !v || v === 'none' || v === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(v);
    // each layer's answer is kept for this trace, so a big area's parent layers are looked up once, not per shape
    const seen = new Map();
    const visible = (el) => {
      if (!el || el === g.parentNode) return true;
      if (seen.has(el)) return seen.get(el);
      let ok = !(el.classList && (el.classList.contains('hit') || el.classList.contains('outline')));
      if (ok) { const cs = getComputedStyle(el); ok = cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) >= 0.05; }
      if (ok) ok = visible(el.parentNode);
      seen.set(el, ok);
      return ok;
    };
    g.querySelectorAll('path, rect, circle, ellipse, polygon, polyline, line, use').forEach((el) => {
      if (isShadow(el, g) || !visible(el)) return;
      const cs = getComputedStyle(el);
      const fill = !none(cs.fill) && parseFloat(cs.fillOpacity) > 0.05;
      const sw = parseFloat(cs.strokeWidth) || 0, stroke = !none(cs.stroke) && sw > 0 && parseFloat(cs.strokeOpacity) > 0.05;
      const tag = el.tagName.toLowerCase();
      if (!fill && !stroke && tag !== 'use') return;
      let bb;
      try { bb = el.getBBox(); } catch (err) { return; }
      if (!bb || (!bb.width && !bb.height)) return;
      const sc = el.getScreenCTM();
      if (!sc) return;
      const m = inv.multiply(sc), pad0 = stroke ? sw / 2 : 0;
      [[bb.x - pad0, bb.y - pad0], [bb.x + bb.width + pad0, bb.y - pad0], [bb.x - pad0, bb.y + bb.height + pad0], [bb.x + bb.width + pad0, bb.y + bb.height + pad0]].forEach(([x, y]) => {
        const X = m.a * x + m.c * y + m.e, Y = m.b * x + m.d * y + m.f;
        if (X < x0) x0 = X; if (Y < y0) y0 = Y; if (X > x1) x1 = X; if (Y > y1) y1 = Y;
      });
      let path;
      if (tag === 'path') path = new Path2D(el.getAttribute('d') || '');
      else if (tag === 'rect') { path = new Path2D(); path.rect(+el.getAttribute('x') || 0, +el.getAttribute('y') || 0, bb.width, bb.height); }
      else if (tag === 'circle' || tag === 'ellipse') { path = new Path2D(); path.ellipse(bb.x + bb.width / 2, bb.y + bb.height / 2, bb.width / 2, bb.height / 2, 0, 0, 2 * Math.PI); }
      else if (tag === 'polygon' || tag === 'polyline') { path = new Path2D(); [...el.points].forEach((q, i) => (i ? path.lineTo(q.x, q.y) : path.moveTo(q.x, q.y))); if (tag === 'polygon') path.closePath(); }
      else if (tag === 'line') { path = new Path2D(); path.moveTo(+el.getAttribute('x1'), +el.getAttribute('y1')); path.lineTo(+el.getAttribute('x2'), +el.getAttribute('y2')); }
      else { path = new Path2D(); path.rect(bb.x, bb.y, bb.width, bb.height); }          // a reused symbol: its box
      shapes.push({ m, path, fill: fill || tag === 'use', stroke, sw, rule: cs.fillRule === 'evenodd' ? 'evenodd' : 'nonzero' });
    });
    if (!shapes.length) { hulls.set(key, null); return null; }
    const bw = x1 - x0, bh = y1 - y0, s = Math.min(4, 640 / Math.max(bw, bh, 1)), pad = 10, grow = 3;
    const W = Math.ceil(bw * s) + 2 * pad, H = Math.ceil(bh * s) + 2 * pad;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = ctx.strokeStyle = '#000'; ctx.lineJoin = ctx.lineCap = 'round';
    shapes.forEach((sh) => {
      ctx.setTransform(s * sh.m.a, s * sh.m.b, s * sh.m.c, s * sh.m.d, s * (sh.m.e - x0) + pad, s * (sh.m.f - y0) + pad);
      if (sh.fill) ctx.fill(sh.path, sh.rule);
      if (sh.stroke) { ctx.lineWidth = sh.sw; ctx.stroke(sh.path); }
    });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const px = ctx.getImageData(0, 0, W, H).data, on = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) on[i] = px[i * 4 + 3] > 60 ? 1 : 0;
    grown(on, W, H, Math.max(1, Math.round(grow * Math.min(1.5, s))));      // the outline sits a few pixels clear of the drawing
    const rings = traceRings(on, W, H).map((r) => simplifyRing(r, 0.9).map(([a, b]) => [(a - pad) / s + x0, (b - pad) / s + y0 - 0]))
      .filter((r) => r.length >= 3);
    // a trace that came out as a dot is not kept: the next frame tries again
    if (!rings.length || bw < 2 || bh < 2) return null;
    hulls.set(key, rings);
    return rings;
  }
  /* The outer edge of each separate piece of a mask (Moore-neighbour tracing), largest pieces only */
  function traceRings(on, W, H) {
    const lab = new Int32Array(W * H), sizes = [0], starts = [0];
    let n = 0;
    for (let i = 0; i < W * H; i++) {
      if (!on[i] || lab[i]) continue;
      n++; let size = 0; const st = [i]; lab[i] = n; starts.push(i);
      while (st.length) {
        const j = st.pop(); size++;
        const x = j % W, y = (j - x) / W;
        if (x > 0 && on[j - 1] && !lab[j - 1]) { lab[j - 1] = n; st.push(j - 1); }
        if (x < W - 1 && on[j + 1] && !lab[j + 1]) { lab[j + 1] = n; st.push(j + 1); }
        if (y > 0 && on[j - W] && !lab[j - W]) { lab[j - W] = n; st.push(j - W); }
        if (y < H - 1 && on[j + W] && !lab[j + W]) { lab[j + W] = n; st.push(j + W); }
      }
      sizes.push(size);
    }
    const biggest = Math.max(...sizes);
    const D8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
    const rings = [];
    for (let c = 1; c <= n; c++) {
      if (sizes[c] < Math.max(40, biggest * 0.02)) continue;
      const s0 = starts[c], sx = s0 % W, sy = (s0 - sx) / W;     // topmost, then leftmost pixel of the piece
      const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H && lab[y * W + x] === c;
      let x = sx, y = sy, back = 4;                                 // came in from the west
      const ring = [[x, y]];
      let firstMove = -1;
      for (let guard = 0; guard < 4 * W * H; guard++) {
        let moved = false;
        for (let k = 1; k <= 8; k++) {
          const d = (back + k) % 8, nx = x + D8[d][0], ny = y + D8[d][1];
          if (inside(nx, ny)) {
            if (x === sx && y === sy) { if (firstMove === -1) firstMove = d; else if (d === firstMove && ring.length > 2) { moved = false; k = 9; break; } }
            const prev = (d + 7) % 8, bx = x + D8[prev][0], by = y + D8[prev][1];
            x = nx; y = ny;
            back = D8.findIndex((v) => v[0] === bx - x && v[1] === by - y);
            if (back < 0) back = (d + 4) % 8;
            ring.push([x, y]);
            moved = true;
            break;
          }
        }
        if (!moved) break;
      }
      if (ring.length > 3) rings.push(ring);
    }
    return rings;
  }
  /* Grow a mask by r pixels in every direction (a disc, approximated by a horizontal then a vertical pass with the
     corners trimmed), so the outline sits evenly clear of the drawing */
  function grown(on, W, H, r) {
    const tmp = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
      let run = -1e9;
      for (let x = 0; x < W; x++) { if (on[y * W + x]) run = x; tmp[y * W + x] = x - run <= r ? 1 : 0; }
      run = 1e9;
      for (let x = W - 1; x >= 0; x--) { if (on[y * W + x]) run = x; if (run - x <= r) tmp[y * W + x] = 1; }
    }
    for (let x = 0; x < W; x++) {
      let run = -1e9;
      for (let y = 0; y < H; y++) { if (tmp[y * W + x]) run = y; on[y * W + x] = y - run <= r ? 1 : 0; }
      run = 1e9;
      for (let y = H - 1; y >= 0; y--) { if (tmp[y * W + x]) run = y; if (run - y <= r) on[y * W + x] = 1; }
    }
  }
  /* A closed loop ends where it starts, so thinning it as one line (whose two ends are the same point) would throw
     away every point: split it at the point farthest from the start and thin the two halves */
  function simplifyRing(pts, eps) {
    if (pts.length < 4) return pts;
    let far = 0, fd = -1;
    for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]); if (d > fd) { fd = d; far = i; } }
    const a = simplify(pts.slice(0, far + 1), eps), b = simplify(pts.slice(far), eps);
    return a.concat(b.slice(1));
  }
  function simplify(pts, eps) {                                     // Ramer-Douglas-Peucker
    if (pts.length < 4) return pts;
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      let best = 0, at = -1;
      const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
      for (let i = a + 1; i < b; i++) {
        const dd = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / L;
        if (dd > best) { best = dd; at = i; }
      }
      if (best > eps && at > 0) { keep[at] = 1; stack.push([a, at], [at, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  }
  /* The outline on screen: one closed loop per piece of the object */
  function hullPath(id) {
    const rings = hull(id);
    if (!rings) return null;
    const dy = A.chip.dy(id);
    return rings.map((r) => 'M' + r.map(([x, y]) => { const [a, b] = A.camera.toScreen(x, y + dy); return a.toFixed(1) + ' ' + b.toFixed(1); }).join(' L') + ' Z').join(' ');
  }
  O.hullBox = function (id) {
    const rings = hull(id);
    if (!rings) return null;
    const all = rings.flat(), xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
    return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  };
  function drawMarks() {
    const add = (d, cls, district) => {
      const p = document.createElementNS(SVGNS, 'path');
      p.setAttribute('d', d);
      p.setAttribute('class', cls);
      p.setAttribute('fill-rule', 'evenodd');
      p.style.setProperty('--lc', `var(--d-${district || 'design'})`);
      lineLayer.appendChild(p);
    };
    if (hintIds.length && performance.now() < hintUntil) {
      hintIds.forEach((id) => { if (id !== selected) { const d = hullPath(id); if (d) add(d, 'mk-hint', A.D.districtOfObject(id)); } });
    }
    // what is selected (or a power route's parts) glows white, following every edge of its drawing; an area or a
    // district gets its traced outline (the same tracing as the hover outline, hundreds of points) as a glowing rim
    // Follow a chip: the stop's part also keeps the coloured outline that pointing at it would draw
    if (selected && A.follow.isActive() && selected !== hovered) {
      const d = hullPath(selected);
      if (d) { add(d, 'mk-walk-halo', A.D.districtOfObject(selected)); add(d, 'mk-walk', A.D.districtOfObject(selected)); }
    }
    const lit = selected && A.D.obj(selected) ? [selected] : route ? route.objects : [];
    glowArt(lit);
    lit.forEach((id) => {
      const o = A.D.obj(id);
      if (!o || (o.kind !== 'group' && o.kind !== 'district')) return;
      const d = hullPath(id);
      if (d) ['mk-sel-shade', 'mk-sel-glow', 'mk-sel-mid', 'mk-sel'].forEach((c) => add(d, c, A.D.districtOfObject(id)));
    });
    if (hovered && A.D.obj(hovered)) {
      const d = hullPath(hovered);
      if (d) {
        const dist = A.D.districtOfObject(hovered);
        const fresh = hovered !== lastMarked ? ' is-fresh' : '';    // fades in when it moves to something new
        add(d, 'mk-hover-halo' + fresh, dist);
        add(d, 'mk-hover' + fresh, dist);
      }
    }
    lastMarked = hovered;
  }
  let lastMarked = null;

  /* ---------- lines inside the scene */
  function pointOf(id) {
    const c = svg.querySelector('#' + CSS.escape(A.D.endpoints[id] ? id : id + '-pt'));
    return c ? [+c.getAttribute('cx'), +c.getAttribute('cy') + A.chip.dy(id)] : null;
  }
  // lines are redrawn on every camera frame; they fade in only when the set of lines changes (a new selection),
  // so zooming, panning and hovering leave them steady
  let freshLines = false, lastLinesKey = '';
  function lineGroup(cls, district, selectedNow) {
    const g = document.createElementNS(SVGNS, 'g');
    g.setAttribute('class', 'ln-g ' + cls + (selectedNow ? ' is-selected' : '') + (freshLines ? ' is-new' : ''));
    g.style.setProperty('--lc', `var(--d-${district || 'users'})`);
    lineLayer.appendChild(g);
    return g;
  }
  function pathIn(g, d, cls) {
    const p = document.createElementNS(SVGNS, 'path');
    p.setAttribute('d', d);
    p.setAttribute('class', cls);
    g.appendChild(p);
    return p;
  }
  function head(g, x, y, ux, uy) {
    pathIn(g, `M${x - ux * 2} ${y - uy * 2} L${x - ux * 13 + uy * 6} ${y - uy * 13 - ux * 6} L${x - ux * 13 - uy * 6} ${y - uy * 13 + ux * 6} Z`, 'ln-head');
  }

  /* ---------- The layout plan. Selecting something decides, once, a default place for everything that comes with it:
     the names, each arrow's shape, the side each other scene's tag sits on and where along its arrow each label goes.
     All of it is chosen together, scored for what makes a clear picture: nothing overlapping, labels at the middle of
     arrows long enough to carry them, arrows not crossing or running through names. It is worked out at the scene's
     widest view, where names and labels take the most room compared with the map: zooming in only spreads things apart,
     so the same places keep working. Arrows run from name tag to name tag and are drawn to wherever the tags are, so an
     arrow always starts at the tag it comes from. */
  const BENDS = [0.32, -0.32, 0.18, -0.18, 0.5, -0.5, 0.05, -0.05, 0.75, -0.75, 1.1, -1.1, 1.6, -1.6];
  const BEND_COST = [0, 0.05, 0.1, 0.15, 0.5, 0.55, 0.5, 0.55, 1.4, 1.45, 2.6, 2.65, 5, 5.05];
  const TILTS = [0, 0.14, -0.14, 0.28, -0.28, 0.42, -0.42, 0.56, -0.56, 0.68, -0.68, 0.78, -0.78, 0.9, -0.9, 1.05, -1.05, 1.25, -1.25, 1.6, -1.6];
  const WORDS_AT = [0.5, 0.43, 0.57, 0.36, 0.64];
  const HEAD_ROOM = 36, HEAD_MORE = 22;                   // the arrow that must show besides its words, in pixels, and more for a second head
  const twoWay = (g) => g.items.some((i) => i.dir === 'out') && g.items.some((i) => i.dir === 'in');
  let plan = null;                                        // { names, bends, tilts, turns, at }
  let untangleOn = true;
  O.setUntangle = (on) => { untangleOn = on; computeLines(); O.update(); };   // (for the checks: before and after)
  const rot = (u, t) => (t ? { x: u.x * Math.cos(t) - u.y * Math.sin(t), y: u.x * Math.sin(t) + u.y * Math.cos(t) } : u);
  const liveView = () => ({ k: A.camera.get().k, size: A.camera.size(), to: A.camera.toScreen, live: true });

  /* The view the plan is made for: the scene's widest, and the whole of it even where the map shows only part */
  function widestView() {
    const box = A.stage.contentBox(scene), size = A.camera.size(), fit = A.camera.fitScene();
    const k = fit.k * (A.sheet.isPhone() && !A.stage.inPanel() ? 1.6 : 1);
    const w = Math.max(size.w, box.w * k + 28), h = Math.max(size.h, box.h * k + 28);
    const cx = w > size.w ? box.x + box.w / 2 : fit.cx, cy = h > size.h ? box.y + box.h / 2 : fit.cy;
    const corners = A.sheet.isPhone() || scene === 'landscape' ? [] : [{ x: 0, y: 0, w: Math.min(300, w * 0.24), h: 64 }, { x: w - Math.min(300, w * 0.24), y: 0, w: Math.min(300, w * 0.24), h: 64 }];
    // and for the Reset view button at the bottom right
    const fw = A.sheet.isPhone() ? 62 : 142, foot = [{ x: w - fw, y: h - 62, w: fw, h: 62 }];
    return { k, size: { w, h }, corners, foot, to: (x, y) => [(x - cx) * k + w / 2, (y - cy) * k + h / 2] };
  }

  /* Pills: how far a point is outside a tag (negative inside), and how much of a line a tag covers */
  const outside = (x, y, b) => { const r = b.h / 2, half = Math.max(0, b.w / 2 - r); return Math.hypot(Math.max(0, Math.abs(x - b.x) - half), y - b.y) - r; };
  const cover = (w, h, dx, dy) => Math.min(Math.abs(dx) > 1e-6 ? w / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-6 ? h / Math.abs(dy) : Infinity);
  const rectOf = (b, m) => ({ x: b.x - b.w / 2 - m, y: b.y - b.h / 2 - m, w: b.w + 2 * m, h: b.h + 2 * m });
  const hits = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

  /* One arrow between two tags: the curve from middle to middle, cut to the part between their edges */
  function between(A0, B0, bend, gapA, gapB) {
    const dx = B0.x - A0.x, dy = B0.y - A0.y;
    const cx = (A0.x + B0.x) / 2 - dy * bend, cy = (A0.y + B0.y) / 2 + dx * bend;
    const p = (t) => [(1 - t) * (1 - t) * A0.x + 2 * (1 - t) * t * cx + t * t * B0.x, (1 - t) * (1 - t) * A0.y + 2 * (1 - t) * t * cy + t * t * B0.y];
    const edge = (box, gap, from, to) => {                // walk from a tag's middle until outside it, then refine
      let lo = from;
      for (let i = 1; i <= 40; i++) {
        const t = from + ((to - from) * i) / 40, q = p(t);
        if (outside(q[0], q[1], box) >= gap) { let a = lo, b = t; for (let j = 0; j < 12; j++) { const m = (a + b) / 2, z = p(m); if (outside(z[0], z[1], box) >= gap) b = m; else a = m; } return b; }
        lo = t;
      }
      return null;
    };
    const t0 = edge(A0, gapA, 0, 1), t1 = edge(B0, gapB, 1, 0);
    if (t0 === null || t1 === null || t1 - t0 < 0.01) return null;
    const s = p(t0), e = p(t1);
    // the control point of the cut piece
    const w = (u, v) => [(1 - u) * (1 - v) * A0.x + ((1 - u) * v + u * (1 - v)) * cx + u * v * B0.x, (1 - u) * (1 - v) * A0.y + ((1 - u) * v + u * (1 - v)) * cy + u * v * B0.y];
    const c = w(t0, t1);
    const at = (f) => p(t0 + (t1 - t0) * f);              // 0 at one tag's edge, 1 at the other's
    return { s, e, c, at, len: (2 * Math.hypot(e[0] - s[0], e[1] - s[1]) + Math.hypot(c[0] - s[0], c[1] - s[1]) + Math.hypot(e[0] - c[0], e[1] - c[1])) / 3 };
  }

  /* The box an arrow joins: the name as placed, or, with no name showing, the part's own name point */
  function boxFor(id, V, names) {
    const b = names.get(id);
    if (b) return b;
    const L = labels.find((q) => q.id === id), raw = L ? [L.x, L.y + A.chip.dy(id)] : pointOf(id);
    if (!raw) return null;
    const [x, y] = V.to(raw[0], raw[1]);
    return { x, y, w: 10, h: 10, bare: true };
  }

  /* Where another scene really is: the outline of its district on the landscape behind, in this scene's units */
  const plots = new Map();
  function plotOf(district) {
    const key = scene + ':' + district;
    if (!plots.has(key)) {
      const plot = district && !A.stage.inPanel() && A.stage.fromLand(0, 0) ? A.stage.plots()[district] : null;
      let out = null;
      if (plot) {
        const pts = plot.pts.map((q) => A.stage.fromLand(q[0], q[1]));
        out = { pts, c: pts.reduce((t, q) => [t[0] + q[0] / pts.length, t[1] + q[1] / pts.length], [0, 0]) };
      }
      plots.set(key, out);
    }
    return plots.get(key);
  }
  /* What an arrow to another scene aims at, on screen: the corner of its district nearest the selected part, just inside
     it, where the tag's own place is. Where no landscape lies behind (the close-ups) it is out past the scene's
     edge in the district's general direction */
  function aimAt(grp, V, S, tw, th) {
    const id = grp.origin || selected, L = labels.find((q) => q.id === id), a = L ? [L.x, L.y + A.chip.dy(id)] : pointOf(id);
    const plot = plotOf(grp.toward), ext = (u) => cover(tw, th, u.x, u.y) / 2;
    if (plot) {
      let near = plot.pts[0], least = Infinity;
      for (const q of plot.pts) { const d = Math.hypot(q[0] - a[0], q[1] - a[1]); if (d < least) { least = d; near = q; } }
      const p = V.to(near[0], near[1]), c = V.to(plot.c[0], plot.c[1]), v = norm(c[0] - p[0], c[1] - p[1]), e = ext(v) + 10;
      const x = p[0] + v.x * e, y = p[1] + v.y * e;
      return { x, y, u: norm(x - S.x, y - S.y), d: Math.hypot(x - S.x, y - S.y), real: true };
    }
    const u = direction(grp), box = A.stage.contentBox(scene);
    let edge = Infinity;
    if (u.x > 1e-6) edge = Math.min(edge, (box.x + box.w - a[0]) / u.x); else if (u.x < -1e-6) edge = Math.min(edge, (box.x - a[0]) / u.x);
    if (u.y > 1e-6) edge = Math.min(edge, (box.y + box.h - a[1]) / u.y); else if (u.y < -1e-6) edge = Math.min(edge, (box.y - a[1]) / u.y);
    if (!isFinite(edge) || edge < 0) edge = 0;
    const d = edge * V.k + 18 + ext(u), at = V.to(a[0], a[1]);
    return { x: at[0] + u.x * d, y: at[1] + u.y * d, u, d, real: !!grp.toward };
  }

  /* Another scene's tag: at the place it aims at, or, where that is out of view, held at the edge of the map in that
     direction. If that leaves the arrow too short for its words, the tag moves on along the map's edge until it is long
     enough. (tilt: turned a little from its true direction, to make room for something else) */
  function tagPoint(grp, V, S, tilt, turn, tw, th, ww, wh, R) {
    const corners = V.live ? topRects() : V.corners;
    const below = (x, y) => { let m = y; for (const q of corners) { const off = Math.max(0, q.x - tw / 2 - 4 - x, x - (q.x + q.w + tw / 2 + 4)); m = Math.max(m, q.y + q.h + th / 2 + 4 - off * 1.5); } return [x, m]; };
    const aim = aimAt(grp, V, S, tw, th), u = rot(aim.u, tilt);
    const ext = (w, h, x, y) => cover(w, h, x, y) / 2;
    const room = HEAD_ROOM + (twoWay(grp) ? HEAD_MORE : 0);
    const need = (x, y) => ext(S.w, S.h, x, y) + ext(tw, th, x, y) + cover(ww, wh, x, y) + room;
    const d = Math.max(aim.d, need(u.x, u.y));
    let [x, y] = below(...toEdge(S.x, S.y, S.x + u.x * d, S.y + u.y * d, R));
    const low = (q) => below(q[0], q[1]);
    const short = (px, py) => { const vx = px - S.x, vy = py - S.y, l = Math.hypot(vx, vy) || 1; return l < need(vx / l, vy / l); };
    if (!(S.x >= R.x0 - S.w && S.x <= R.x1 + S.w && S.y >= R.y0 - S.h && S.y <= R.y1 + S.h) || !short(x, y)) return [x, y];
    // walk round the edge of the visible area, then settle exactly where the arrow becomes long enough
    const walk = (px, py, step) => {
      const top = py <= Math.max(R.y0, below(px, R.y0)[1]) + 0.5, bottom = py >= R.y1 - 0.5, left = px <= R.x0 + 0.5, right = px >= R.x1 - 0.5;
      const cw = turn > 0;                                // clockwise or the other way
      if (top && !(cw ? right : left)) return [Math.min(Math.max(px + (cw ? step : -step), R.x0), R.x1), py];
      if (bottom && !(cw ? left : right)) return [Math.min(Math.max(px + (cw ? -step : step), R.x0), R.x1), py];
      if (right && !(cw ? bottom : top)) return [px, Math.min(Math.max(py + (cw ? step : -step), R.y0), R.y1)];
      if (left && !(cw ? top : bottom)) return [px, Math.min(Math.max(py + (cw ? -step : step), R.y0), R.y1)];
      return [px + (cw ? step : -step), py];
    };
    for (let i = 0; i < 90; i++) {
      const n = low(walk(x, y, 8));
      if (!short(n[0], n[1])) { let lo = 0, hi = 8; for (let j = 0; j < 6; j++) { const m = (lo + hi) / 2, q = low(walk(x, y, m)); if (short(q[0], q[1])) lo = m; else hi = m; } return low(walk(x, y, hi)); }
      x = n[0]; y = n[1];
    }
    return [x, y];
  }
  const wordsOf = (g) => (g.items.length > 1 ? g.label : g.items.length === 1 ? g.items[0].label : null) || '';
  const wordsOfLine = (l) => l.label || (l.kind === 'layer' ? A.D.layerLinks.get(l.link).label : '');
  /* Sizes of words and tags, measured once each */
  function sizeOfWords(text, group) {
    const key = 'w:' + text;
    if (text && !sizes.has(key)) { const el = fixedWords(text, 'users', false, null, 0, 0); if (group) el.classList.add('is-group'); sizeOf(el, key); el.remove(); }
    return sizes.get(key) || [0, 0];
  }
  function sizeOfTag(place) {
    const key = 't:' + place;
    if (!sizes.has(key)) { const el = A.h('button', { type: 'button', class: 'xt' }, A.h('span', { class: 'sw' }), place); labelLayer.appendChild(el); sizeOf(el, key); el.remove(); }
    return sizes.get(key);
  }

  /* The view on the map now (or, inside withView, the one it is gliding to), for planning there */
  function thisView() {
    const c = A.camera.get(), size = A.camera.size();
    const shows = (id) => { const L = labels.find((q) => q.id === id); if (!L) return false; const [x, y] = A.camera.toScreen(L.x, L.y + A.chip.dy(id)); if (L.side || (x > -L.w / 2 && x < size.w + L.w / 2 && y > -L.h && y < size.h + L.h)) return true; const b = A.stage.screenBox(id); return !!b && b.x + b.w > 0 && b.x < size.w && b.y + b.h > 0 && b.y < size.h; };
    return { k: c.k, size, area: visibleArea(0, 0), corners: topRects(), foot: uiRects().filter((q) => q.y >= 130 && q.h < 120), shows,
      to: (x, y) => [(x - c.cx) * c.k + size.w / 2, (y - c.cy) * c.k + size.h / 2] };
  }

  /* The map's own things along its top: the card's chip and the Back button (which steps down under a chip on its side) */
  function topRects() { return uiRects().filter((q) => q.y < 130 && q.h < 120); }

  function makePlan(where) {
    plan = { names: new Map(), bends: new Map(), tilts: new Map(), turns: new Map(), at: new Map(), cost: 0, worst: 0 };
    labels.forEach((L) => { L.lastTry = undefined; });
    if (!untangleOn || (!shown.length && !exitGroups.length)) return;
    const V = where || widestView(), inset = A.stage.inset(), NW = WORDS_AT.length;

    /* names: the selection's, then those its arrows reach, each in the first of its places that is clear */
    const ids = [], want = (id) => { if (id && !ids.includes(id)) ids.push(id); };
    want(selected); exitGroups.forEach((g) => want(g.origin)); shown.forEach((l) => { want(l.from); want(l.to); });
    const L4 = new Map(ids.map((id) => [id, labels.find((q) => q.id === id)]).filter(([id, L]) => L && (!V.shows || V.shows(id))));
    const places = new Map([...L4].map(([id, L]) => [id, namePlaces(L, V, id === selected)])), boxes = new Map();
    const boxAt = (id, i) => { const key = id + ':' + i; if (!boxes.has(key)) { const L = L4.get(id), [x, y] = places.get(id).at(i); boxes.set(key, { x, y, w: L.w, h: L.h }); } return boxes.get(key); };
    const clearOf = (id, i, picks) => { const r = rectOf(boxAt(id, i), 5); return ![...picks].some(([o, j]) => o !== id && hits(rectOf(boxAt(o, j), 0), r)); };
    const start = new Map();
    for (const id of L4.keys()) { let pick = 0; for (let i = 0; i < places.get(id).n; i++) if (clearOf(id, i, start)) { pick = i; break; } start.set(id, pick); }

    /* geometry helpers */
    const E = V.area ? { x0: V.area.x0, y0: V.area.y0, x1: V.area.x1, y1: V.area.y1 } : { x0: inset + 4, y0: inset + 4, x1: V.size.w - inset - 4, y1: V.size.h - inset - 4 };
    const inside = (x, y, w, h) => x - w / 2 >= E.x0 - 0.5 && y - h / 2 >= E.y0 - 0.5 && x + w / 2 <= E.x1 + 0.5 && y + h / 2 <= E.y1 + 0.5;
    const cuts = (p, q, r) => {                            // does the stretch p-q pass through the box r?
      let a = 0, b = 1;
      const dx = q[0] - p[0], dy = q[1] - p[1];
      if (Math.abs(dx) < 1e-9) { if (p[0] < r.x || p[0] > r.x + r.w) return false; } else { const t1 = (r.x - p[0]) / dx, t2 = (r.x + r.w - p[0]) / dx; a = Math.max(a, Math.min(t1, t2)); b = Math.min(b, Math.max(t1, t2)); }
      if (Math.abs(dy) < 1e-9) { if (p[1] < r.y || p[1] > r.y + r.h) return false; } else { const t1 = (r.y - p[1]) / dy, t2 = (r.y + r.h - p[1]) / dy; a = Math.max(a, Math.min(t1, t2)); b = Math.min(b, Math.max(t1, t2)); }
      return a < b;
    };
    const through = (g, r) => { if (!hits(g.bb, r)) return false; for (let i = 1; i < g.pts.length; i++) if (cuts(g.pts[i - 1], g.pts[i], r)) return true; return false; };
    const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const crossings = (P, Q) => { let n = 0; for (let i = 1; i < P.length; i++) for (let j = 1; j < Q.length; j++) { const u = side(P[i - 1], P[i], Q[j - 1]), v = side(P[i - 1], P[i], Q[j]); if (u * v < 0 && side(Q[j - 1], Q[j], P[i - 1]) * side(Q[j - 1], Q[j], P[i]) < 0) n++; } return n; };
    const tip = (cv, atEnd) => { const e = atEnd ? cv.e : cv.s, q = cv.at(atEnd ? 0.97 : 0.03), l = Math.hypot(e[0] - q[0], e[1] - q[1]) || 1; return { x: e[0] - ((e[0] - q[0]) / l) * 7 - 8, y: e[1] - ((e[1] - q[1]) / l) * 7 - 8, w: 16, h: 16 }; };

    /* one shape an arrow could take: its line, its words' places and what it costs by itself */
    const finish = (g, cv, ww, wh, headA, headB) => {
      if (!cv) { g.dead = true; g.base += 60; g.pts = []; g.tips = []; g.words = WORDS_AT.map(() => null); return g; }
      g.pts = [];
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const whole = inside(cv.s[0], cv.s[1], 0, 0) && inside(cv.e[0], cv.e[1], 0, 0);
      let from = -1, run = null;                          // the longest stretch where its words would be in view
      for (let i = 0; i <= 12; i++) {
        const q = cv.at(i / 12); g.pts.push(q);
        if (!whole) { const on = inside(q[0], q[1], ww, wh); if (on && from < 0) from = i; if (from >= 0 && (!on || i === 12)) { const to = on ? i : i - 1; if (!run || to - from > run[1] - run[0]) run = [from, to]; from = -1; } }
        x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]);
        if (whole && !inside(q[0], q[1], 0, 0)) g.base += 5;        // an arrow stays on the map
      }
      g.bb = { x: x0 - 1, y: y0 - 1, w: x1 - x0 + 2, h: y1 - y0 + 2 };
      g.tips = [headB && tip(cv, true), headA && tip(cv, false)].filter(Boolean);
      g.words = WORDS_AT.map((f0, i) => {
        if (!whole && !run) return { r: null, cost: i ? 0.1 : 0 };        // this end of the arrow is all that shows
        const f = whole ? f0 : (run[0] + (run[1] - run[0]) * f0) / 12;
        const [x, y] = cv.at(f), q = cv.at(f + 0.02), l = Math.hypot(q[0] - x, q[1] - y) || 1;
        const spare = cv.len - cover(ww, wh, (q[0] - x) / l, (q[1] - y) / l) - HEAD_ROOM - (headA && headB ? HEAD_MORE : 0), r = { x: x - ww / 2, y: y - wh / 2, w: ww, h: wh };
        let c = [0, 0.45, 0.45, 1, 1][i];
        if (ww) c += (spare < 0 ? Math.min(12, -spare / 4) : 0) + (inside(x, y, ww, wh) ? 0 : 20) + (g.tips.some((t) => hits(t, grow(r, 2))) ? 22 : 0) + (V.corners.some((q2) => hits(q2, r)) || V.foot.some((q2) => hits(q2, r)) ? 9 : 0);
        return { r, cost: c };
      });
      return g;
    };
    const grow = (r, m) => ({ x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m });

    /* the arrows, and every shape each could take for names in given places (kept, as most don't change between tries) */
    const items = shown.filter((l) => boxFor(l.from, V, new Map()) && boxFor(l.to, V, new Map())).map((l) => ({ l, ends: [l.from, l.to], size: sizeOfWords(wordsOfLine(l)) }))
      .concat(exitGroups.filter((g) => boxFor(g.origin || selected, V, new Map())).map((grp) => ({ grp, ends: [grp.origin || selected], size: sizeOfWords(wordsOf(grp), grp.items.length > 1), tag: sizeOfTag(grp.place) })));
    if (!items.length) { start.forEach((i, id) => plan.names.set(id, i)); return; }
    const sets = new Map();
    let setCount = 0;
    const shapesFor = (n, picks) => {
      const it = items[n], key = n + '|' + it.ends.map((e) => picks.get(e)).join(',');
      if (sets.has(key)) return sets.get(key);
      const at = new Map(it.ends.filter((e) => picks.has(e)).map((e) => [e, boxAt(e, picks.get(e))])), [ww, wh] = it.size;
      let shapes = [];
      if (it.l) {
        const P = boxFor(it.l.from, V, at), Q = boxFor(it.l.to, V, at);
        shapes = BENDS.map((bend, i) => finish({ bend, base: BEND_COST[i] }, between(P, Q, bend, -1, 2), ww, wh, false, true));
      } else {
        const grp = it.grp, S = boxFor(it.ends[0], V, at), [tw, th] = it.tag, m = 6;
        const R = V.area ? visibleArea(tw, th) : { x0: inset + tw / 2 + m, y0: inset + th / 2 + m, x1: V.size.w - inset - tw / 2 - m, y1: V.size.h - inset - th / 2 - m };
        const outward = grp.items.some((i) => i.dir === 'out'), inward = grp.items.some((i) => i.dir === 'in');
        const aim = aimAt(grp, V, S, tw, th), ideal = toEdge(S.x, S.y, aim.x, aim.y, R);
        TILTS.forEach((tilt, i) => [1, -1].forEach((turn) => {
          const [x, y] = tagPoint(grp, V, S, tilt, turn, tw, th, ww, wh, R), tag = { x, y, w: tw, h: th };
          if (shapes.some((o) => Math.hypot(o.tag.x - x, o.tag.y - y) < 4)) return;       // the same place reached another way
          // what counts against it: how far it is from where it belongs (its true place, or that direction's point on the
          // map's edge), and pointing well away from the true direction
          const blocked = V.foot.some((q) => hits(q, rectOf(tag, 4))) ? 26 : 0;
          const l = Math.hypot(x - S.x, y - S.y) || 1, off = Math.acos(Math.max(-1, Math.min(1, ((x - S.x) * aim.u.x + (y - S.y) * aim.u.y) / l)));
          const away = Math.hypot(x - ideal[0], y - ideal[1]) / Math.max(700, Math.min(V.size.w, 1500));
          shapes.push(finish({ tilt, turn, tag, tr: rectOf(tag, 3), base: blocked + (away * 24 + off * 1.2 + Math.max(0, off - 1.2) * 16) * (!aim.real ? 0.2 : plotOf(grp.toward) ? 1 : A.stage.inPanel() ? 0.3 : 0.7) + i * 0.01 }, between(S, tag, 0, inward ? 2 : -1, outward ? 2 : -1), ww, wh, inward, outward));
        }));
        shapes.forEach((g) => { if (!g.dead) g.words.forEach((w) => { if (ww && w.r && hits(grow(w.r, 2), g.tr)) w.cost += 24; }); });
      }
      const set = { id: setCount++, n, shapes, against: new Map() };
      sets.set(key, set);
      return set;
    };
    /* what each shape costs against one name in one place */
    const againstName = (set, id, i) => {
      const key = id + ':' + i;
      if (set.against.has(key)) return set.against.get(key);
      const r = rectOf(boxAt(id, i), 3), own = items[set.n].ends.includes(id), W = items[set.n].size[0];
      const out = set.shapes.map((g) => ({ base: g.dead ? 0 : (g.tag && hits(g.tr, r) ? 30 : 0) + (!own && through(g, r) ? 8 : 0), words: g.words.map((w) => (w && w.r && W && hits(grow(w.r, 2), r) ? 24 : 0)) }));
      set.against.set(key, out);
      return out;
    };
    /* what two arrows cost together, for a shape and a place for the words of each */
    const pairs = new Map();
    const pairOf = (P, Q) => {
      const key = P.id * 100003 + Q.id;
      if (!pairs.has(key)) pairs.set(key, { s: new Float32Array(P.shapes.length * Q.shapes.length).fill(-1), w: new Float32Array(P.shapes.length * Q.shapes.length * NW * NW).fill(-1) });
      return pairs.get(key);
    };
    const shapeCost = (g, h) => {
      if (g.dead || h.dead) return 0;
      let c = 0;
      if (hits(grow(g.bb, 14), h.bb)) {
        c += 7 * crossings(g.pts, h.pts);
        for (let n = 3; n < g.pts.length - 3; n++) {        // running close alongside, away from a tag they share
          const p = g.pts[n];
          for (const q of h.pts) if ((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 < 196) { c += 0.7; break; }
        }
      }
      if (g.tag && h.tag && hits(g.tr, grow(h.tr, 2))) c += 30;
      if (g.tag && through(h, g.tr)) c += 8;
      if (h.tag && through(g, h.tr)) c += 8;
      return c;
    };
    const wordCost = (g, w, h, x, hasW, hasX) => {
      if (g.dead || h.dead) return 0;
      const W = g.words[w].r, X = h.words[x].r;
      hasW = hasW && !!W; hasX = hasX && !!X;
      let c = 0;
      if (hasW && hasX && hits(grow(W, 4), grow(X, 4))) c += 24;
      if (hasW) c += (h.tips.some((t) => hits(t, grow(W, 2))) ? 22 : 0) + (through(h, grow(W, 1)) ? 5 : 0) + (h.tag && hits(grow(W, 2), h.tr) ? 24 : 0);
      if (hasX) c += (g.tips.some((t) => hits(t, grow(X, 2))) ? 22 : 0) + (through(g, grow(X, 1)) ? 5 : 0) + (g.tag && hits(grow(X, 2), g.tr) ? 24 : 0);
      return c;
    };
    const together = (P, a, w, Q, b, x) => {
      if (P.id > Q.id) return together(Q, b, x, P, a, w);
      const c = pairOf(P, Q), i = a * Q.shapes.length + b, j = (i * NW + w) * NW + x;
      if (c.s[i] < 0) c.s[i] = shapeCost(P.shapes[a], Q.shapes[b]);
      if (c.w[j] < 0) c.w[j] = wordCost(P.shapes[a], w, Q.shapes[b], x, items[P.n].size[0] > 0, items[Q.n].size[0] > 0);
      return c.s[i] + c.w[j];
    };

    /* the best arrangement of every arrow, tag and label for names in given places */
    const score = (picks, quick) => {
      const S = items.map((it, n) => shapesFor(n, picks));
      const own = S.map((set) => {
        const extra = [...picks].map(([id, i]) => againstName(set, id, i));
        return set.shapes.map((g, a) => { const base = g.base + extra.reduce((n, e) => n + e[a].base, 0); return g.words.map((w, k) => base + (w ? w.cost : 0) + extra.reduce((n, e) => n + e[a].words[k], 0)); });
      });
      const cost = (pick, i, a, w) => { let c = own[i][a][w]; for (let j = 0; j < S.length; j++) if (j !== i) c += together(S[i], a, w, S[j], pick[j][0], pick[j][1]); return c; };
      const solve = (order) => {
        const pick = own.map((sh) => { let b = [0, 0]; sh.forEach((ws, a) => { if (ws[0] < sh[b[0]][0]) b = [a, 0]; }); return b; });
        for (let pass = 0; pass < 6; pass++) {
          let changed = false;
          for (const i of order) {
            let best = pick[i], least = cost(pick, i, pick[i][0], pick[i][1]);
            for (let a = 0; a < own[i].length; a++) for (let w = 0; w < NW; w++) { if (own[i][a][w] >= least) continue; const c = cost(pick, i, a, w); if (c < least - 1e-6) { least = c; best = [a, w]; } }
            if (best !== pick[i]) { pick[i] = best; changed = true; }
          }
          if (!changed) break;
        }
        let total = 0;
        for (let i = 0; i < S.length; i++) { total += own[i][pick[i][0]][pick[i][1]]; for (let j = i + 1; j < S.length; j++) total += together(S[i], pick[i][0], pick[i][1], S[j], pick[j][0], pick[j][1]); }
        return { pick, total };
      };
      const idx = items.map((x, i) => i), orders = [idx, idx.slice().reverse()];
      if (!quick) for (let r = 1; r < items.length; r++) orders.push(idx.slice(r).concat(idx.slice(0, r)));
      let best = null;
      for (const o of orders) { const r = solve(o); if (!best || r.total < best.total - 1e-6) best = r; }
      const each = items.map((it, i) => cost(best.pick, i, best.pick[i][0], best.pick[i][1])), trouble = new Set();
      each.forEach((c, i) => { if (c > 5) items[i].ends.forEach((id) => trouble.add(id)); });
      return { S, pick: best.pick, cost: best.total, worst: Math.max(...each), trouble };
    };

    /* Crowded (some words with no room, or something overlapping): a name may move to another of its places if that
       clears things up by more than the move is worth, one name at a time */
    const moved = (id, i) => { const p = boxAt(id, 0), q = boxAt(id, i); return i ? Math.hypot(q.x - p.x, q.y - p.y) * 0.035 + 1.2 : 0; };
    let picks = start, best = score(picks, false);
    for (let round = 0; round < 3 && best.worst > 7; round++) {
      let better = null;
      for (const id of L4.keys()) {
        if (!best.trouble.has(id)) continue;
        const most = Math.min(places.get(id).n, id === selected ? 20 : 11);
        for (let i = 0; i < most; i++) {
          if (i === picks.get(id) || !clearOf(id, i, picks)) continue;
          const next = new Map(picks); next.set(id, i);
          const r = score(next, true), gain = best.cost + moved(id, picks.get(id)) - r.cost - moved(id, i);
          if (gain > 3 && (!better || gain > better.gain + 1e-6)) better = { gain, next };
        }
      }
      if (!better) break;
      picks = better.next; best = score(picks, false);
    }
    picks.forEach((i, id) => plan.names.set(id, i));
    items.forEach((it, i) => {
      const g = best.S[i].shapes[best.pick[i][0]], key = it.l ? it.l.id : 'x:' + it.grp.key;
      plan.at.set(key, WORDS_AT[best.pick[i][1]]);
      if (it.l) plan.bends.set(it.l.id, g.bend); else { plan.tilts.set(it.grp.key, g.tilt); plan.turns.set(it.grp.key, g.turn); }
    });
    plan.cost = best.cost; plan.worst = best.worst;
  }
  /* Called as a selection is made, before anything is drawn, with the view the map is about to glide to: if the default
     places leave some words or a tag without room there, the plan is made for that view instead, when that is better */
  /* Everything remembered about where names, words and tags stood */
  O.forget = function () {
    plan = null; planFor = '';
    [wordAt, tagAt, sizes, namesNow].forEach((m) => m.clear());
    uiCache = null; lastLinesKey = '';
    O.uiChanged && O.uiChanged();
    O.update();
  };
  O.settleFor = function (target) {
    if (!linesOn || !(selected || route) || !untangleOn || (!shown.length && !exitGroups.length)) return;
    const look = () => {
      uiCache = null; ensurePlan(); O.update();
      const before = missing;
      if (!before) return;
      const usual = plan;
      makePlan(thisView()); wordAt.clear(); tagAt.clear(); O.update();
      if (missing >= before) plan = usual;
    };
    if (target) A.camera.withView(target, look); else look();
    lastLinesKey = '';                                    // drawn afresh, from the chosen places
    O.update();
  };
  let missing = 0;                                        // words and tags with no room at the last redraw
  O.missing = () => missing;
  /* For the checks: where each other scene's tag belongs, and where it is */
  O.aims = () => { const V = liveView(), S = boxFor(selected, V, namesNow); return S ? exitGroups.map((g) => { const [tw, th] = sizeOfTag(g.place), a = aimAt(g, V, S, tw, th), R = visibleArea(tw, th), t = tagsNow.get(g.key); return { place: g.place, real: !!plotOf(g.toward), S: [S.x, S.y], aim: [a.x, a.y], held: toEdge(S.x, S.y, a.x, a.y, R), tag: t && [t.x, t.y] }; }) : []; };
  let tagsNow = new Map();
  O.untangled = () => ({ bends: Object.fromEntries(plan ? plan.bends : []), tilts: Object.fromEntries(plan ? plan.tilts : []), at: Object.fromEntries(plan ? plan.at : []), cost: plan ? plan.cost : 0, worst: plan ? plan.worst : 0, names: Object.fromEntries(plan ? plan.names : []), ms: planMs });   // (for the checks)
  /* The plan belongs to a selection at a map size: made again when either changes, never while the map moves */
  let planFor = '', planMs = 0;
  function ensurePlan() {
    const s = A.camera.size(), key = [scene, linesKeyNow(), s.w, s.h, Math.round(A.camera.fitScene().k * 1e4), untangleOn].join('|');
    if (key !== planFor || !plan) { planFor = key; const t = performance.now(); makePlan(); planMs = performance.now() - t; }
  }
  const linesKeyNow = () => (selected || '') + '|' + shown.map((l) => l.id).join(',') + '|' + exitGroups.map((g) => g.key).join(',') + '|' + linesOn;

  // Which of its places each arrow's words and each tag took last, so nothing flicks between two as the map moves
  const wordAt = new Map(), tagAt = new Map();
  const clashes = (r, taken) => taken.some((q) => r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y);
  const sizes = new Map();          // word boxes and tags keep their size: measured once, not on every frame
  function sizeOf(el, key) {
    if (!sizes.has(key)) sizes.set(key, [el.offsetWidth, el.offsetHeight]);
    return sizes.get(key);
  }
  function fixedWords(text, district, isSel, onclick, x, y) {
    const ll = A.h('button', { type: 'button', class: 'll' + (isSel ? ' is-selected' : ''), dataset: { d: district }, onclick }, text);
    ll.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -50%)`;
    labelLayer.appendChild(ll);
    return ll;
  }
  /* Every frame, words and tags take the spot they had last time if it is still clear, otherwise the first clear one;
     with none clear a tag (mustShow) takes the one overlapping least, and words are hidden until there is room.
     Returns the point, or null. */
  let spotMoves = 0, moveLog = [];   // how often something switched spot, and what (for the checks)
  O.spotMoves = (reset) => { const n = spotMoves; if (reset) { spotMoves = 0; moveLog = []; } return n; };
  O.moveLog = () => moveLog.slice(-40);
  const overlapArea = (r, taken) => taken.reduce((sum, q) => sum + Math.max(0, Math.min(r.x + r.w, q.x + q.w) - Math.max(r.x, q.x)) * Math.max(0, Math.min(r.y + r.h, q.y + q.h) - Math.max(r.y, q.y)), 0);
  function chooseSpot(store, key, spots, w, h, taken, mustShow) {
    const box = ([x, y]) => ({ x: x - w / 2 - 2, y: y - h / 2 - 2, w: w + 4, h: h + 4 });
    // always the same order, the spots' own (the default first, then outwards from it), so a given view always gives
    // the same layout and words and tags return to their default as soon as they can; each spot's position is worked
    // out only when it is tried, as most find room in the first few
    const last = store.get(key);
    let pick = -1, pickPt = null, least = Infinity, leastAt = 0, leastPt = null;
    // the default first, whenever it is clear; while it is blocked, the spot used last before the others, so a word or
    // tag does not flick between alternatives as the map moves
    const order = last > 0 && last < spots.length ? [0, last].concat(spots.map((f, i) => i).filter((i) => i !== 0 && i !== last)) : spots.map((f, i) => i);
    for (const i of order) {
      const pt = spots[i](), r = box(pt);
      let area = 0;
      for (const q of taken) {
        const w = Math.min(r.x + r.w, q.x + q.w) - Math.max(r.x, q.x);
        if (w <= 0) continue;
        const h = Math.min(r.y + r.h, q.y + q.h) - Math.max(r.y, q.y);
        if (h > 0) { area += w * h; if (!mustShow) break; }       // (for words, any overlap rules a spot out)
      }
      if (area === 0) { pick = i; pickPt = pt; break; }
      if (area < least) { least = area; leastAt = i; leastPt = pt; }
    }
    if (pick < 0) { if (!mustShow) return null; pick = leastAt; pickPt = leastPt; }
    if (last !== undefined && last !== pick) { spotMoves++; moveLog.push(key + ' ' + last + '>' + pick); }
    store.set(key, pick);
    taken.push(box(pickPt));
    return pickPt;
  }

  /* ---------- exits: arrows off the map, towards where the other end lives */
  function direction(grp) {
    const D = A.D, sc = D.scene(scene);
    const a = pointOf(grp.origin || selected);
    if (grp.point) {                                   // a bare point drawn at the scene's edge
      const b = pointOf(grp.point);
      if (a && b) return norm(b[0] - a[0], b[1] - a[1]);
    }
    const here = sc.district;
    if (!grp.toward || grp.toward === here) return { x: 0, y: 1 };
    const L = A.stage.svg('landscape');
    const target = L && L.querySelector('#land-' + CSS.escape(grp.toward) + '-pt');
    if (!target) return { x: 0, y: 1 };
    const tx = +target.getAttribute('cx'), ty = +target.getAttribute('cy');
    let ox, oy;
    if (sc.kind === 'district' && sc.zoomBox && a) {    // this scene sits exactly over its district
      const s = sc.zoomBox[2] / sc.viewBox[2];
      ox = sc.zoomBox[0] + a[0] * s; oy = sc.zoomBox[1] + a[1] * s;
    } else {
      const o = L.querySelector('#land-' + CSS.escape(here) + '-pt');
      ox = +o.getAttribute('cx'); oy = +o.getAttribute('cy');
    }
    let vx = tx - ox, vy = ty - oy;
    return norm(vx, vy);
  }
  function norm(x, y) { const d = Math.hypot(x, y) || 1; return { x: x / d, y: y / d }; }

  /* The part of the map a tag can sit in: the stage less a margin, less an expanded card on its side, less a phone's
     sheet at the bottom (a tag's centre, so its size is allowed for) */
  function visibleArea(tw, th) {
    const size = cam0().size(), inset = A.stage.inset(), m = 6;
    const R = { x0: inset + tw / 2 + m, y0: A.stage.insetTop() + th / 2 + m, x1: size.w - inset - tw / 2 - m, y1: size.h - inset - th / 2 - m };
    uiRects();
    R.y0 += hidden.top; R.y1 -= hidden.bottom;              // only the part of the map in the window
    if (A.sheet.isPhone()) R.y1 = Math.min(R.y1, size.h - (A.sheet.peekHeight ? A.sheet.peekHeight() : 76) - th / 2 - m);
    const pnl = cardArea();
    if (pnl && !A.panel.isCompact()) {
      if (document.querySelector('.ait-body').classList.contains('card-left')) R.x0 = Math.max(R.x0, pnl.x + pnl.w + tw / 2 + m);
      else R.x1 = Math.min(R.x1, pnl.x - tw / 2 - m);
    }
    return R;
  }
  const cam0 = () => A.camera;
  /* A point outside the area is brought back along the line from (ox, oy) to it, to where that line crosses the
     area's edge; if the line's start is itself outside, the point is simply held inside */
  function toEdge(ox, oy, x, y, R) {
    if (x >= R.x0 && x <= R.x1 && y >= R.y0 && y <= R.y1) return [x, y];
    if (!(ox >= R.x0 && ox <= R.x1 && oy >= R.y0 && oy <= R.y1)) return [Math.min(Math.max(x, R.x0), R.x1), Math.min(Math.max(y, R.y0), R.y1)];
    const dx = x - ox, dy = y - oy;
    let t = 1;
    if (dx > 0) t = Math.min(t, (R.x1 - ox) / dx); else if (dx < 0) t = Math.min(t, (R.x0 - ox) / dx);
    if (dy > 0) t = Math.min(t, (R.y1 - oy) / dy); else if (dy < 0) t = Math.min(t, (R.y0 - oy) / dy);
    return [ox + dx * Math.max(0, t), oy + dy * Math.max(0, t)];
  }

  /* A tag that would sit under the map's own buttons or the card's chip stops on its arrow just short of it, as it
     does at the screen's edge (the point is brought back along the line from (ox, oy) to the obstacle's near side) */
  function clearOfUi(ox, oy, x, y, tw, th) {
    for (const q of uiRects()) {
      const r = { x0: q.x - tw / 2 - 4, y0: q.y - th / 2 - 4, x1: q.x + q.w + tw / 2 + 4, y1: q.y + q.h + th / 2 + 4 };
      if (!(x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1)) continue;
      if (ox > r.x0 && ox < r.x1 && oy > r.y0 && oy < r.y1) continue;      // the arrow starts under it: nothing to do
      const dx = x - ox, dy = y - oy;
      let tIn = 0;
      for (const [p0, d, lo, hi] of [[ox, dx, r.x0, r.x1], [oy, dy, r.y0, r.y1]]) {
        if (Math.abs(d) < 1e-9) continue;
        tIn = Math.max(tIn, Math.min((lo - p0) / d, (hi - p0) / d));
      }
      const t = Math.max(0, tIn - 0.002);
      x = ox + dx * t; y = oy + dy * t;
    }
    return [x, y];
  }

  /* The other scenes' tags, each where the plan puts it: out along its direction, past the scene's edge or held at the
     map's edge. If something is in the way it steps along or further out; its arrow follows it wherever it goes */
  function placeTags(taken, V) {
    const out = new Map();
    for (const grp of exitGroups) {
      const id = grp.origin || selected, S = boxFor(id, V, namesNow);
      if (!S) continue;
      const [tw, th] = sizeOfTag(grp.place), [ww, wh] = sizeOfWords(wordsOf(grp), grp.items.length > 1), R = visibleArea(tw, th);
      const tilt = (plan && plan.tilts.get(grp.key)) || 0, turn = (plan && plan.turns.get(grp.key)) || 1;
      const place = (t, w) => () => tagPoint(grp, V, S, t, w, tw, th, ww, wh, R);
      const fns = [place(tilt, turn)];
      for (const d of [0.2, -0.2, 0.4, -0.4, 0.65, -0.65, 0.95, -0.95]) fns.push(place(tilt + d, d > 0 ? 1 : -1));
      const pt = chooseSpot(tagAt, grp.key, fns, tw, th, taken, false);
      const [x, y] = pt || fns[0]();
      if (!pt) missing += 2;
      out.set(grp.key, { x: Math.round(x), y: Math.round(y), w: tw, h: th, shown: !!pt });
    }
    return out;
  }

  /* Every arrow, from the edge of one tag to the edge of the other, then the words on them */
  function drawArrows(taken, tags, V) {
    const D = A.D, jobs = [], heads = [];
    const arrow = (key, g, cv, both, back, open, make) => {
      // the head's tip touches the tag it reaches; the line stops inside the head
      const { s, e, c } = cv, tipDir = norm(e[0] - c[0] || e[0] - s[0], e[1] - c[1] || e[1] - s[1]), tailDir = norm(s[0] - c[0] || s[0] - e[0], s[1] - c[1] || s[1] - e[1]);
      const p0 = back ? [s[0] - tailDir.x * 9, s[1] - tailDir.y * 9] : s, p1 = both ? [e[0] - tipDir.x * 9, e[1] - tipDir.y * 9] : e;
      const d = `M${p0[0].toFixed(1)} ${p0[1].toFixed(1)} Q${c[0].toFixed(1)} ${c[1].toFixed(1)} ${p1[0].toFixed(1)} ${p1[1].toFixed(1)}`;
      g.dataset.key = key;
      pathIn(g, d, 'ln-glow');
      pathIn(g, d, 'ln');
      if (both) { head(g, e[0], e[1], tipDir.x, tipDir.y); heads.push({ x: e[0] - tipDir.x * 7 - 8, y: e[1] - tipDir.y * 7 - 8, w: 16, h: 16 }); }
      if (back) { head(g, s[0], s[1], tailDir.x, tailDir.y); heads.push({ x: s[0] - tailDir.x * 7 - 8, y: s[1] - tailDir.y * 7 - 8, w: 16, h: 16 }); }
      const hit = pathIn(g, d, 'ln-hit');
      hit.addEventListener('click', open);
      hit.addEventListener('pointerenter', () => g.classList.add('is-hover'));
      hit.addEventListener('pointerleave', () => g.classList.remove('is-hover'));
      jobs.push(() => placeWords(key, cv, make, taken));
    };
    for (const grp of exitGroups) {
      const tag = tags.get(grp.key), S = boxFor(grp.origin || selected, V, namesNow);
      if (!tag || !S) continue;
      const mine = D.districtOfObject(grp.origin || selected), isSel = selectedLine === 'x:' + grp.key;
      // one arrow per place: its head at the place's end if relationships go out, at this end if they come in, at both
      // ends if they run both ways; its card lists them all
      const outward = grp.items.some((i) => i.dir === 'out'), inward = grp.items.some((i) => i.dir === 'in');
      const open = (e) => { e.stopPropagation(); A.stage.arrowClick('x:' + grp.key, () => openExit(grp)); };
      const cv = between(S, tag, 0, inward ? 2 : -1, outward ? 2 : -1);
      const el = A.h('button', { type: 'button', class: 'xt' + (isSel ? ' is-selected' : ''), dataset: { d: grp.toward || mine }, onclick: open },
        A.h('span', { class: 'sw', 'aria-hidden': 'true' }), grp.place);
      el.dataset.key = 'x:' + grp.key;
      el.style.transform = `translate(${tag.x}px, ${tag.y}px) translate(-50%, -50%)`;
      if (tag.shown) labelLayer.appendChild(el);
      if (!cv) continue;
      const g = lineGroup('is-exit' + (outward && inward ? ' is-both' : '') + (litExit(grp) ? ' is-hover' : ''), outward ? mine : (grp.toward || mine), isSel);
      const text = wordsOf(grp), first = grp.items.length > 1 ? (grp.chosen || grp.items[0]) : grp.items[0];
      arrow('x:' + grp.key, g, cv, outward, inward, open, text ? { text, group: grp.items.length > 1, el: () => {
        const ll = fixedWords(text, first.dir === 'out' ? mine : (grp.toward || mine), isSel, open, 0, 0);
        if (grp.items.length > 1) ll.classList.add('is-group');
        return ll;
      } } : null);
    }
    const list = shown.slice().sort((p, q) => (p.id === selectedLine) - (q.id === selectedLine));
    for (const l of list) {
      const P = boxFor(l.from, V, namesNow), Q = boxFor(l.to, V, namesNow);
      if (!P || !Q) continue;
      const bend = plan && plan.bends.has(l.id) ? plan.bends.get(l.id) : 0.32, cv = between(P, Q, bend, -1, 2);
      if (!cv) continue;
      const district = D.districtOfObject(l.from), isSel = l.id === selectedLine, text = wordsOfLine(l);
      const open = (e) => { e.stopPropagation(); A.stage.arrowClick(l.id, () => A.app.openLine(l.id)); };
      const g = lineGroup((l.kind === 'layer' ? 'is-layer' : '') + (lit(l) ? ' is-hover' : ''), district, isSel);
      arrow(l.id, g, cv, true, false, open, text ? { text, el: () => fixedWords(text, district, isSel, open, 0, 0) } : null);
    }
    taken.push(...heads);                                 // words keep off the arrowheads
    jobs.forEach((job) => job());
  }

  /* An arrow's words: always on the arrow. Their default place is the one the plan chose (its middle, or close to it) on
     the part of the arrow in view, so they glide along it as the map moves; if that is taken they slide along the arrow
     to the nearest clear place, and with none they wait, hidden, until there is room */
  function placeWords(key, cv, make, taken) {
    if (!make) return;
    const [w, h] = sizeOfWords(make.text, make.group), R = visibleArea(w, h);
    const seen = (f) => { const [x, y] = cv.at(f); return x >= R.x0 && x <= R.x1 && y >= R.y0 && y <= R.y1; };
    // the longest stretch in view
    let from = null, best = null;
    const N = 24;
    for (let i = 0; i <= N; i++) {
      const on = seen(i / N);
      if (on && from === null) from = i;
      if (from !== null && (!on || i === N)) { const to = on ? i : i - 1; if (!best || to - from > best[1] - best[0]) best = [from, to]; from = null; }
    }
    if (!best) return;
    const refine = (a, b) => { for (let j = 0; j < 7; j++) { const m = (a + b) / 2; if (seen(m)) a = m; else b = m; } return a; };   // a in view, b not
    const f0 = best[0] > 0 ? refine(best[0] / N, (best[0] - 1) / N) : 0, f1 = best[1] < N ? refine(best[1] / N, (best[1] + 1) / N) : 1;
    const mid = f0 + (f1 - f0) * ((plan && plan.at.get(key)) || 0.5), step = Math.min(0.06, 9 / Math.max(cv.len, 1)), spots = [() => cv.at(mid)];
    for (let i = 1; i * step < 1; i++) for (const f of [mid - i * step, mid + i * step]) if (f >= f0 && f <= f1) spots.push(() => cv.at(f));
    const pt = chooseSpot(wordAt, key, spots, w, h, taken, false);
    if (!pt) { missing++; return; }
    const el = make.el();
    el.dataset.key = key;
    el.style.transform = `translate(${Math.round(pt[0])}px, ${Math.round(pt[1])}px) translate(-50%, -50%)`;
  }
  function openExit(grp) {
    if (grp.items.length === 1) {
      const it = grp.items[0];
      if (it.line) A.app.openLine(it.line, 'x:' + grp.key);
      else A.app.openLink(it.link, 'x:' + grp.key);
    } else {
      A.app.openExits({ type: 'exits', obj: selected, place: grp.place, toward: grp.toward, items: grp.items }, 'x:' + grp.key);
    }
  }
})();
