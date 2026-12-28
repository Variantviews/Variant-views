/* AI trade page: the stage, where scenes are drawn.
   One landscape element is kept for the whole visit. Opening a district zooms the landscape until the district's
   zoom box fills the view, then lays the district scene over it; the landscape stays behind, dimmed, with that
   district's own buildings hidden, so the move feels continuous. Power's scene shows its
   district turned a quarter turn, so a turned picture of the landscape lies behind it (js/backdrop.js), and it opens
   with a fade from the one to the other rather than any turning. Close-ups and pop-ups fill the stage
   for now; they become panels over the dimmed scene in a later step. */
(function () {
  'use strict';
  const A = window.AIT;
  const St = (A.stage = {});
  let viewport, world, msg, frame;
  let under = null;           // the district scene dimmed behind an open close-up or pop-up
  let path = ['landscape'];   // the scenes from the landscape to the one shown
  const svgs = {};            // scene id -> its <svg>, kept once loaded
  const saved = {};           // scene id -> the camera last used there
  let active = null;          // scene id now in front
  let behind = null;          // district scene whose landscape is shown behind it, if any
  let hovered = null, selected = null, busy = false;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  St.init = function () {
    viewport = document.getElementById('viewport');
    world = document.getElementById('world');
    msg = document.getElementById('stage-msg');
    frame = A.h('div', { class: 'ait-cframe', 'aria-hidden': 'true' });
    world.appendChild(frame);
    document.getElementById('closeup-close').addEventListener('click', (e) => { e.stopPropagation(); St.up(); });
    // the map's foot fades out while there is more below, and is clear once the scene is scrolled to its end, so the
    // island's bottom edge is not washed out
    const art = viewport.querySelector('.ait-art') || document.querySelector('.ait-art');
    let foot = 24;
    A.camera.init(viewport, (cam, live) => {
      draw(cam, live);
      const f = Math.round(Math.min(24, A.camera.leftBelow()));
      if (art && f !== foot) { foot = f; art.style.setProperty('--foot-fade', f + 'px'); }
    }, settled);
    // zooming on past full zoom over a district goes inside; zooming out past the whole scene steps up a level
    A.camera.onPush((wx, wy) => {
      if (busy || active !== 'landscape') return;
      const g = A.$$('.hot[data-district]', svgs.landscape).find((el) => {
        const hit = el.querySelector(':scope > .hit');
        return hit && hit.isPointInFill && hit.isPointInFill(new DOMPoint(wx, wy));
      });
      if (g && A.D.district(g.dataset.district).scene) A.app.go(A.D.district(g.dataset.district).scene);
    }, () => { if (!busy && path.length > 1) St.up(); });
    // on phones, moving the map lowers the sheet so the map has the room
    A.camera.onGestureStart(() => { if (A.sheet.isPhone() && A.sheet.state() === 'half') A.sheet.set('peek'); });
    viewport.addEventListener('click', onClick);
    // (the second release of the mouse button, wherever it lands, rather than the browser's own double-click: the first
    // click draws arrows and opens a card, and one appearing under the mouse would stop the browser counting it)
    document.addEventListener('mouseup', (e) => { if (e.button === 0 && e.detail === 2 && A.camera.lastPointer !== 'touch') onDouble(e); }, true);
    watchTaps();
    A.camera.setReach(St.overArt);
    // the grab hand only over the art: elsewhere the map is just part of the page
    let cursorFrame = 0, lastXY = null;
    viewport.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      lastXY = [e.clientX, e.clientY];
      if (cursorFrame) return;
      cursorFrame = requestAnimationFrame(() => { cursorFrame = 0; viewport.classList.toggle('is-art', St.overArt(lastXY[0], lastXY[1])); });
    });
    viewport.addEventListener('pointerover', onOver);
    viewport.addEventListener('pointerleave', () => St.hover(null));
  };

  St.active = () => active;
  St.svg = (sid) => svgs[sid || active] || null;
  St.busy = () => busy;

  /* ---------- drawing: every camera change lands here
     Redrawing a big scene's art on every frame is slow on phones, so while a gesture or glide is under way the page
     moves and scales the picture it last drew (cheap for the browser), and redraws the art sharply once it stops.
     The art is drawn a quarter of the view beyond each edge, so panning does not uncover blank space before the
     redraw. Labels and lines are placed afresh on every frame, so they stay sharp. Close-ups are small and simply
     redraw on every frame. */
  const OVER = 0.25;
  let drawn = null;               // the camera the art was last drawn for
  function overscan() { return St.inPanel() ? 0 : OVER; }
  function rectString(cam, over) {
    const r = A.camera.rect(cam);
    return [r.x - r.w * over, r.y - r.h * over, r.w * (1 + 2 * over), r.h * (1 + 2 * over)];
  }
  function commit(cam) {
    const s = svgs[active];
    if (!s) return;
    const over = overscan();
    const r = rectString(cam, over);
    s.setAttribute('viewBox', r.join(' '));
    if (behind) {
      const m = toLandMatrix(behind);
      if (m.turn) turnedLand.setAttribute('viewBox', r.join(' '));       // (made in the scene's own units)
      else svgs.landscape.setAttribute('viewBox', `${m.x + r[0] * m.s} ${m.y + r[1] * m.s} ${r[2] * m.s} ${r[3] * m.s}`);
    }
    world.style.transform = '';
    world.style.willChange = '';
    drawn = { cx: cam.cx, cy: cam.cy, k: cam.k };
    drawnRect = r;
  }
  let drawnRect = null;           // the part of the scene the last drawing covers, margin included
  function beyondDrawn(cam) {     // would this view show ground the last drawing does not cover?
    if (!drawnRect) return true;
    const v = A.camera.rect(cam), [x, y, w, h] = drawnRect;
    return v.x < x || v.y < y || v.x + v.w > x + w || v.y + v.h > y + h;
  }
  function draw(cam, live) {
    if (!svgs[active]) return;
    if (live && drawn && !St.inPanel() && !beyondDrawn(cam)) {
      // slide and scale the last drawing so it matches the moving camera
      const size = A.camera.size(), s = cam.k / drawn.k;
      const tx = size.w / 2 - (size.w / 2) * s + (drawn.cx - cam.cx) * cam.k;
      const ty = size.h / 2 - (size.h / 2) * s + (drawn.cy - cam.cy) * cam.k;
      world.style.willChange = 'transform';
      world.style.transformOrigin = `${size.w * OVER}px ${size.h * OVER}px`;
      world.style.transform = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${s.toFixed(5)})`;
    } else {
      commit(cam);
    }
    A.overlay.update();
  }
  function settled() { commit(A.camera.get()); A.overlay.update(); }

  /* A district scene's frame placed on the landscape: scale and offset from its zoom box */
  function toLandMatrix(sid) {
    const sc = A.D.scene(sid), zb = sc.zoomBox;
    if (sc.turn) return { turn: sc.turn, s: 1 / Math.sqrt(Math.abs(sc.turn[0] * sc.turn[3] - sc.turn[1] * sc.turn[2])) };
    return { s: zb[2] / sc.viewBox[2], x: zb[0], y: zb[1] };
  }
  function camToLand(sid, c) {
    const m = toLandMatrix(sid);
    if (m.turn) return plotCam(A.D.scene(sid).district);
    return { cx: m.x + c.cx * m.s, cy: m.y + c.cy * m.s, k: c.k / m.s };
  }
  /* A point of the landscape, in the units of the district scene lying over it (null where no landscape lies behind) */
  St.fromLand = function (x, y) {
    if (!behind || active !== behind) return null;
    return landTo(toLandMatrix(behind), x, y);
  };
  const landTo = (m, x, y) => (m.turn ? [m.turn[0] * x + m.turn[2] * y + m.turn[4], m.turn[1] * x + m.turn[3] * y + m.turn[5]] : [(x - m.x) / m.s, (y - m.y) / m.s]);
  /* The landscape zoomed onto one district */
  function plotCam(district) { const q = survey().plots[district].box; return A.camera.fitFor({ x: q.x, y: q.y, w: q.w, h: q.h }, 30, 0); }
  /* Where each district's plot lies on the landscape and how big the island is, measured once while it is on screen
     (a hidden picture measures as nothing) */
  let surveyed = null;
  function survey() {
    if (surveyed) return surveyed;
    const L = svgs.landscape;
    if (!L) return null;
    const off = L.classList.contains('is-off');
    if (off) L.classList.remove('is-off');
    const plots = {}, isle = L.getBBox();
    A.$$('[id^="land-"] > .hit', L).forEach((h) => {
      const n = h.getTotalLength(), pts = [], q = h.getBBox();
      for (let i = 0; i < 72; i++) { const e = h.getPointAtLength((n * i) / 72); pts.push([e.x, e.y]); }
      plots[h.parentNode.id.slice(5)] = { pts, box: { x: q.x, y: q.y, w: q.width, h: q.height } };
    });
    if (off) L.classList.add('is-off');
    surveyed = { plots, isle: { x: isle.x, y: isle.y, w: isle.width, h: isle.height } };
    return surveyed;
  }
  St.plots = () => (survey() || { plots: {} }).plots;
  /* The picture lying behind the scene on screen: the landscape, or for Power its turned one */
  let turnedLand = null;
  St.backSvg = () => (behind ? (A.D.scene(behind).turn ? turnedLand : svgs.landscape) : null);
  function makeTurned(sc) {
    if (turnedLand || !sc.turn || !svgs.landscape) return;
    turnedLand = A.backdrop.make(svgs.landscape, sc.turn, sc.district);
    turnedLand.classList.add('ait-scene', 'is-behind', 'is-off');
    world.insertBefore(turnedLand, world.firstChild);
  }
  St.landCam = function () {           // where the camera stands on the landscape, in any scene
    if (active === 'landscape') return A.camera.get();
    if (behind) return camToLand(behind, A.camera.get());
    return saved.landscape || null;
  };

  /* ---------- loading */
  const coming = {};                                        // scenes being made ready: asked for twice, made once
  const ensure = (sid) => (svgs[sid] ? Promise.resolve(svgs[sid]) : coming[sid] || (coming[sid] = make(sid).finally(() => { delete coming[sid]; })));
  async function make(sid) {
    const el = await A.loadArt(sid);
    el.removeAttribute('width');
    el.removeAttribute('height');
    el.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    el.setAttribute('focusable', 'false');
    el.classList.add('ait-scene', 'is-off');
    world.appendChild(el);
    svgs[sid] = el;
    return el;
  }
  /* The drawn content of a scene, measured once: its ground and objects, leaving out sky decoration */
  const boxes = {};
  function contentBox(sid) {
    if (boxes[sid]) return boxes[sid];
    const s = svgs[sid];
    let b = null;
    ['-base', '-objects'].forEach((p) => {
      const g = s.querySelector('#' + CSS.escape(sid + p));
      if (!g) return;
      const bb = g.getBBox();
      if (!bb.width) return;
      b = b ? union(b, bb) : { x: bb.x, y: bb.y, w: bb.width, h: bb.height };
    });
    if (!b) { const bb = s.getBBox(); b = { x: bb.x, y: bb.y, w: bb.width, h: bb.height }; }
    // the chip's layers slide apart by 60 units each way when a part is chosen: leave room for that
    if (sid === 'chip') b = { x: b.x, y: b.y - 70, w: b.w, h: b.h + 140 };
    // labels sit on the roads in front of the art, so their points count as content too
    // (a name placed outside its object counts at its own point, with room for the name on its side)
    const fixed = A.D.strings.labelPoints || {};
    const grow = (x, y, up, down) => {
      const nx = Math.min(b.x, x - 40), ny = Math.min(b.y, y - up);
      b = { x: nx, y: ny, w: Math.max(b.x + b.w, x + 40) - nx, h: Math.max(b.y + b.h, y + down) - ny };
    };
    s.querySelectorAll('circle[id$="-lbl"]').forEach((c) => {
      if (fixed[c.id.slice(0, -4)]) return;
      grow(+c.getAttribute('cx'), +c.getAttribute('cy'), 14, 14);
    });
    // on laptops a name above its object gets extra room above it, a band where the small card sits clear of it
    const above = A.sheet.isPhone() ? 34 : 120;
    Object.entries(fixed).forEach(([oid, v]) => {
      if (A.D.obj(oid) && A.D.obj(oid).scene === sid) grow(v.at[0], v.at[1], v.side === 'above' ? above : 4, v.side === 'below' ? 34 : 4);
    });
    boxes[sid] = b;
    return b;
  }
  function union(a, bb) {
    const x = Math.min(a.x, bb.x), y = Math.min(a.y, bb.y);
    return { x, y, w: Math.max(a.x + a.w, bb.x + bb.width) - x, h: Math.max(a.y + a.h, bb.y + bb.height) - y };
  }
  St.contentBox = (sid) => contentBox(sid || active);
  const ZOOM = { landscape: 2.4, district: 4, closeup: 3, popup: 3 };
  /* The landscape on laptops: its drawing across the full width, with 60 pixels at the sides and bottom and 12 at the
     top, the same as its walls: the widest view (Kai's picture, 22 December); used for its fit whichever scene is showing */
  function landFit() {
    const L = svgs.landscape;
    if (!L || A.sheet.isPhone()) return null;
    const lb = L.getBBox(), m = { top: 12, right: 60, bottom: 60, left: 60 }, z = A.camera.size();
    // zooming in still stops where it did when the whole island was the widest view
    const whole = Math.min(1, Math.max(0.6, ((z.h - 100) / lb.height) / ((z.w - 120) / lb.width)));
    return { box: { x: lb.x, y: lb.y, w: lb.width, h: lb.height }, opts: { margins: m, walls: m, restLow: true, fillWidth: true, maxZoom: ZOOM.landscape * whole,
      // it opens filling the width, and can be zoomed out past that until the whole island is in view with room round it
      minZoom: Math.max(0.55, Math.min(0.8, whole * 0.95)) } };
  }
  /* How far past a district scene the map may be moved, in the scene's own units, so its limits are places on the map:
     towards a neighbouring district far enough to see its nearest buildings, elsewhere just past the island's edge */
  const NEAR = { side: 160, level: 110, shore: 45 };          // in the landscape's units
  function frameOf(sid) {
    const b = contentBox(sid), L = svgs.landscape;
    if (A.sheet.isPhone()) return null;
    if (!L || !(A.D.scene(sid).zoomBox || A.D.scene(sid).turn)) { const u = 60 / A.camera.fitFor(b, 14).k; return { left: u, right: u, top: u / 2, bottom: u }; }      // (only if the landscape is missing)
    const m = toLandMatrix(sid), me = A.D.scene(sid).district, map = survey(), u = 1 / m.s;
    // everything in the scene's units, from its own side
    const boxOf = (pts) => { const q = pts.map((p) => landTo(m, p[0], p[1])), xs = q.map((p) => p[0]), ys = q.map((p) => p[1]); return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }; };
    const S = { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h }, plots = Object.entries(map.plots).filter(([d]) => d !== me).map(([, q]) => boxOf(q.pts));
    const i = map.isle, isle = boxOf([[i.x, i.y], [i.x + i.w, i.y], [i.x + i.w, i.y + i.h], [i.x, i.y + i.h]]);
    const level = (q) => Math.min(q.y1, S.y1) - Math.max(q.y0, S.y0) > 0.4 * Math.min(q.y1 - q.y0, S.y1 - S.y0);       // side by side with this scene
    const lined = (q) => Math.min(q.x1, S.x1) - Math.max(q.x0, S.x0) > 60 * u;                                          // above or below it
    const midX = (S.x0 + S.x1) / 2, midY = (S.y0 + S.y1) / 2, mid = (q) => [(q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2];
    const left = plots.some((q) => level(q) && mid(q)[0] < midX), right = plots.some((q) => level(q) && mid(q)[0] > midX);
    const above = plots.some((q) => lined(q) && mid(q)[1] < midY), under = plots.some((q) => lined(q) && mid(q)[1] > midY);
    const shore = isle.y1 - S.y1 + 22 * u;
    return { left: (left ? NEAR.side : NEAR.shore) * u, right: (right ? NEAR.side : NEAR.shore) * u,
      top: (above ? NEAR.level : NEAR.shore) * u, bottom: under ? NEAR.level * u : Math.max(NEAR.shore * u, m.turn ? 0 : shore) };
  }
  let landing = null;
  St.landOn = (ids) => { landing = ids || null; };
  /* What a stop of Follow a chip is about: the ground of its part or parts with their name points (not the whole
     drawing: the grid's lines run right across Power) */
  St.subjectBox = function (ids, sid) {
    const s = svgs[sid || active];
    let u = null;
    [].concat(ids).forEach((id) => {
      const g = s && s.querySelector('#' + CSS.escape(id)), l = s && s.querySelector('#' + CSS.escape(id + '-lbl'));
      if (!g) return;
      const q = (g.querySelector(':scope > .hit') || g).getBBox(), x0 = l ? +l.getAttribute('cx') : q.x, y0 = l ? +l.getAttribute('cy') : q.y;
      const b = { x: Math.min(q.x, x0), y: Math.min(q.y, y0), x1: Math.max(q.x + q.width, x0), y1: Math.max(q.y + q.height, y0) };
      u = u ? { x: Math.min(u.x, b.x), y: Math.min(u.y, b.y), x1: Math.max(u.x1, b.x1), y1: Math.max(u.y1, b.y1) } : b;
    });
    return u && { x: u.x, y: u.y, width: u.x1 - u.x, height: u.y1 - u.y };
  };
  /* The view a stop of Follow a chip ends at, worked out before its scene is shown */
  function landingCam(sid) {
    const sc = A.D.scene(sid), panel = sc.kind === 'closeup' || sc.kind === 'popup', s = svgs[sid], b = contentBox(sid);
    const open = A.camera.fitFor(b, panel ? 62 : undefined, roomAbove(sid)).k;
    if (panel) return A.app.viewOf({ x: b.x, y: b.y, width: b.w, height: b.h }, { maxK: open, pad: 24, ahead: true, inset: 40 });
    const u = St.subjectBox(landing, sid);
    return u && A.app.viewOf(u, { maxK: open * (ZOOM[sc.kind] || 4), ahead: true });
  }
  function startCam(sid) {
    const kind = A.D.scene(sid).kind;
    const lf = sid === 'landscape' ? landFit() : null;
    const fit = lf ? A.camera.fitBox(lf.box, lf.opts)
      : A.camera.fitFor(contentBox(sid), kind === 'closeup' || kind === 'popup' ? St.inset() + 22 : undefined, roomAbove(sid));
    // (Follow a chip: the scene opens straight at its subject, with nothing shown in between)
    if (landing && A.D.obj([].concat(landing)[0]).scene === sid) { const c = landingCam(sid); if (c) return c; }
    if (saved[sid]) return saved[sid];
    // phones open district scenes zoomed in too, filling more of the tall stage
    if (A.D.scene(sid).kind === 'district' && A.sheet.isPhone()) {
      const b = contentBox(sid), size = A.camera.size();
      const k = Math.min(fit.k * 1.6, (size.h - 110) / b.h);
      return { cx: fit.cx, cy: fit.cy + 30 / k, k };
    }
    // phones open the landscape zoomed in, filling the tall stage, so buildings and labels are big enough to tap;
    // the island sits in the space above the sheet's title bar
    if (sid === 'landscape' && A.sheet.isPhone()) {
      // as close as the stage allows while all six district names stay on screen, so every way in is visible
      const size = A.camera.size();
      const pts = A.$$('.hot[data-district]', svgs.landscape).map((g) => svgs.landscape.querySelector('#' + CSS.escape(g.id) + '-lbl'))
        .filter(Boolean).map((c) => [+c.getAttribute('cx'), +c.getAttribute('cy')]);
      const x0 = Math.min(...pts.map((q) => q[0])), x1 = Math.max(...pts.map((q) => q[0]));
      const k = Math.min(Math.max((size.w - 104) / Math.max(x1 - x0, 1), fit.k), fit.k * 2.3);
      return { cx: (x0 + x1) / 2, cy: fit.cy + 36 / k, k };
    }
    return fit;
  }
  St.fitCam = () => A.camera.fitScene();
  /* The view the scene on screen opens with (not one kept from an earlier visit) */
  St.forgetView = (sid) => { delete saved[sid]; };
  St.openCam = function () { const kept = saved[active]; delete saved[active]; const c = startCam(active); if (kept) saved[active] = kept; return c; };

  /* ---------- arranging the layers */
  function setClasses() {
    for (const [sid, el] of Object.entries(svgs)) {
      el.classList.toggle('is-off', !(sid === active || (sid === 'landscape' && behind && !A.D.scene(behind).turn) || sid === under));
      el.classList.toggle('is-behind', sid === 'landscape' && !!behind);
      el.classList.toggle('is-under', sid === under);
      el.classList.toggle('is-front', sid === active);
    }
    if (turnedLand) turnedLand.classList.toggle('is-off', !(behind && A.D.scene(behind).turn));
    const L = svgs.landscape;
    if (L) A.$$('.hot[data-district]', L).forEach((g) => {
      g.style.visibility = behind && !A.D.scene(behind).turn && g.dataset.district === A.D.scene(behind).district ? 'hidden' : '';
    });
  }
  /* How a scene is fitted and how far it can be moved. Phones and laptops differ, so this is set again if the window
     crosses from one layout to the other (St.relayout) */
  const roomAbove = (sid) => (A.sheet.isPhone() || sid === 'landscape' ? 0 : ['closeup', 'popup'].includes(A.D.scene(sid).kind) ? A.rowH() - 16 : A.rowH() + 4);      // for the buttons over the map
  function limitsOf(sid) {
    const sc = A.D.scene(sid), panel = sc.kind === 'closeup' || sc.kind === 'popup';
    A.camera.setBottomRoom(A.sheet.isPhone() ? A.camera.size().h * 0.5 : 0);      // on phones, room to lift things above the sheet
    const lf = sid === 'landscape' ? landFit() : null;                              // (laptops; phones keep their usual fit)
    A.camera.setScene(lf ? lf.box : contentBox(sid),
      lf ? { maxZoom: ZOOM[sc.kind] || 4, ...lf.opts } : { maxZoom: ZOOM[sc.kind] || 4, pad: panel ? St.inset() + 22 : 14, low: A.sheet.isPhone() ? 0 : 30, high: roomAbove(sid), keepScroll: panel, frame: sc.kind === 'district' ? frameOf(sid) : null,
        // on laptops a scene can be zoomed out past its opening view, to see all of it with its neighbours round it
        minZoom: sc.kind === 'district' && !A.sheet.isPhone() ? 0.68 : 1 });
  }
  St.relayout = function () {
    if (!active || busy) return false;
    limitsOf(active);
    for (const id of Object.keys(saved)) delete saved[id];      // views kept from the other layout no longer fit
    A.camera.set(startCam(active));
    return true;
  };
  function useScene(sid) {
    active = sid;
    const sc = A.D.scene(sid);
    if (sc.turn) makeTurned(sc);
    behind = sc.kind === 'district' && (sc.zoomBox || (sc.turn && turnedLand)) ? sid : null;
    const panel = sc.kind === 'closeup' || sc.kind === 'popup';
    under = panel ? [...path].reverse().find((x) => A.D.scene(x).kind === 'district') || null : null;
    viewport.classList.toggle('is-closeup', panel);
    if (panel && under && saved[under]) svgs[under].setAttribute('viewBox', rectString(saved[under], 0).join(' '));
    drawn = null;
    document.getElementById('stage').classList.toggle('is-closeup', panel);
    document.getElementById('closeup-close').hidden = !panel;
    St.setFocus(null);
    setClasses();
    limitsOf(sid);
    A.chip.setScene(sid, svgs[sid]);
    A.overlay.setScene(sid, svgs[sid]);
    hovered = null;
    St.select(null);
  }

  /* ---------- moving between scenes */
  St.show = async function (sid, newPath) {
    const loading = document.getElementById('loading');
    if (loading) loading.remove();
    if (busy) return;
    busy = true;
    viewport.classList.add('is-busy');
    St.hover(null);
    try {
      msg.hidden = false;
      msg.textContent = 'Loading…';
      try {
        await ensure('landscape');
        for (const x of newPath || [sid]) await ensure(x);
      } catch (err) {
        msg.textContent = 'This scene could not be loaded. ' + err.message;
        return;
      }
      msg.hidden = true;
      const from = active;
      const fromKind = from ? A.D.scene(from).kind : null;
      if (from === 'landscape' || fromKind === 'district') path = newPath || path;
      const to = A.D.scene(sid);
      if (from) saved[from] = A.camera.get();
      if (reduced.matches && from && from !== sid) {           // less motion: a quick fade in place of the zoom
        world.classList.remove('is-cut'); world.getBoundingClientRect(); world.classList.add('is-cut');
      }
      if (from === 'landscape' && to.kind === 'district') await enterDistrict(sid);
      else if (fromKind === 'district' && sid === 'landscape') await leaveDistrict(from);
      else if (fromKind === 'district' && to.kind === 'district' && from !== sid) {
        await leaveDistrict(from);
        await enterDistrict(sid);
      } else {
        path = newPath || path;
        const opening = (to.kind === 'closeup' || to.kind === 'popup');
        // a close-up being left folds away the way it opened, before the scene behind brightens
        if ((fromKind === 'closeup' || fromKind === 'popup') && !opening) {
          A.overlay.hideAll();
          frame.classList.add('is-out'); svgs[from].classList.add('is-out');
          await wait(170);
          frame.classList.remove('is-out', 'is-in'); svgs[from].classList.remove('is-out', 'is-in');
          A.overlay.showAll();
        }
        if (opening && !A.camera.quick) A.overlay.hideAll();
        useScene(sid);
        A.camera.now(startCam(sid));
        if (opening && !A.camera.quick) {
          // the panel and its picture grow in gently; the scene behind dims
          frame.classList.remove('is-in'); svgs[sid].classList.remove('is-in');
          frame.getBoundingClientRect();
          frame.classList.add('is-in'); svgs[sid].classList.add('is-in');
          await wait(200);
          A.overlay.showAll();
        }
      }
      path = newPath || path;
    } finally {
      busy = false;
      viewport.classList.remove('is-busy');
    }
  };

  /* The close-up and pop-up panels: inset from the stage's edge on desktop, filling it on phones */
  St.inset = () => (A.D.scene(active || 'landscape').kind === 'closeup' || A.D.scene(active || 'landscape').kind === 'popup')
    ? (A.sheet.isPhone() ? 0 : 40) : 0;
  St.insetTop = () => (St.inset() ? A.rowH() + 24 : 0);      // (below the buttons over the map)
  /* Whether a point on screen is over the map's art: a drawn shape of the scene on show, a name, a line's words or an
     arrow's tag, or an open close-up's panel. The empty page round the island, and the dimmed scene behind a close-up,
     are not. */
  St.overArt = function (x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el) return false;
    if (el.closest('.lbl, .ll, .xt, .ln-hit, .ait-cframe')) return true;
    if (!viewport.contains(el)) return false;
    // near the art: inside the outline of the scene's drawing (with the dimmed landscape behind a district scene) or a
    // little way outside it; further off, the page scrolls as if the map were not there
    return A.overlay.nearArt(x, y, 28);
  };

  /* A teleport (Follow a chip): scenes switch with no glides or fades of their own, just one quick fade of the whole map */
  St.teleporting = function (on) {
    world.classList.toggle('is-teleport', on);
    if (on && !reduced.matches) { world.classList.remove('is-cut'); world.getBoundingClientRect(); world.classList.add('is-cut'); }
  };
  St.inPanel = () => !!active && ['closeup', 'popup'].includes(A.D.scene(active).kind);
  /* Up one level: the close button, a click on the dimmed scene, Escape */
  St.up = function () {
    if (path.length > 1) A.app.go(path[path.length - 2]);
  };


  async function enterDistrict(sid) {
    const sc = A.D.scene(sid), S = svgs[sid];
    // measure the scene while it is still invisible, then fly the landscape to where it will sit
    S.classList.remove('is-off');
    S.classList.add('is-entering');
    const sceneCam = startCam(sid);
    A.overlay.hideAll();
    makeTurned(sc);                                // (Power, the first time)
    const on = camToLand(sid, sceneCam), L = svgs.landscape;
    await A.camera.fly(on, 560, true);
    if (sc.turn) commit(on);                       // the landscape drawn exactly there, as it stays while it fades away
    useScene(sid);
    if (sc.turn) { L.classList.remove('is-off'); turnedLand.classList.add('is-gone'); }
    A.camera.now(sceneCam);
    S.getBoundingClientRect();                     // let the browser see the hidden state before fading in
    S.classList.remove('is-entering');
    if (sc.turn) { turnedLand.classList.remove('is-gone'); L.classList.add('is-gone'); }
    await wait(sc.turn ? 340 : 280);
    if (sc.turn) { L.classList.add('is-off'); L.classList.remove('is-gone'); }
  }

  async function leaveDistrict(sid) {
    const sc = A.D.scene(sid), S = svgs[sid];
    saved[sid] = A.camera.get();
    A.overlay.hideAll();
    const landCam = camToLand(sid, A.camera.get()), L = svgs.landscape;
    if (sc.turn) {                                 // back to the landscape as it is, zoomed onto the district
      const r = rectString(landCam, overscan());
      L.classList.add('is-gone'); L.classList.remove('is-off'); L.setAttribute('viewBox', r.join(' '));
      commit(A.camera.get()); L.setAttribute('viewBox', r.join(' '));
      L.getBoundingClientRect(); L.classList.remove('is-gone'); turnedLand.classList.add('is-gone');
    }
    S.classList.add('is-leaving');
    await wait(sc.turn ? 320 : 240);
    S.classList.remove('is-leaving');
    if (sc.turn) turnedLand.classList.remove('is-gone');
    useScene('landscape');
    if (sc.turn) { A.camera.set(landCam, true); commit(landCam); } else A.camera.now(landCam);
    await A.camera.fly(startCam('landscape'), 560);
  }

  const wait = (ms) => new Promise((r) => setTimeout(r, reduced.matches || A.camera.quick ? 0 : ms * A.camera.pace));

  /* ---------- selection and hover
     The art's own black outline is not used: the overlay draws a bright outline on hover and a soft glow for the
     selection, round the object's whole silhouette. Hovering also brightens the object a little (mouse only). */
  St.select = function (id) { selected = id || null; A.chip.spread(hovered || selected); };
  St.selected = () => selected;
  St.hover = function (g) {
    if (g && typeof g !== 'string') g = g.id;
    if (g === hovered) return;
    const el = (id) => (id && svgs[active] ? svgs[active].querySelector('#' + CSS.escape(id)) : null);
    if (el(hovered)) el(hovered).classList.remove('ait-hover');
    hovered = g || null;
    if (el(hovered)) el(hovered).classList.add('ait-hover');
    A.overlay.setHover(hovered);
    A.chip.spread(hovered || selected);
  };

  /* With something selected, objects not connected to it dim, so it and its partners stand out while the scene stays
     in view. An area holding a connected object stays bright; its other objects dim. */
  St.setFocus = function (ids) {
    const s = svgs[active];
    if (!s) return;
    s.querySelectorAll('.ait-dim').forEach((g) => g.classList.remove('ait-dim'));
    if (!ids || !ids.size) return;
    const lit = new Set();
    ids.forEach((id) => { const g = s.querySelector('#' + CSS.escape(id)); if (g) lit.add(g); });
    s.querySelectorAll('.hot').forEach((g) => {
      if (lit.has(g)) return;
      let inside = false, holds = false;
      lit.forEach((l) => { if (g.contains(l)) holds = true; if (l.contains(g)) inside = true; });
      if (!holds && !inside) g.classList.add('ait-dim');
    });
  };


  /* Where an object sits on screen, for keeping it in view */
  St.screenBox = function (id) {
    const g = svgs[active] && svgs[active].querySelector('#' + CSS.escape(id));
    if (!g) return null;
    // the object's whole silhouette, together with its label point
    let b = A.overlay.hullBox(id);
    if (!b || !b.width) { const hit = g.querySelector(':scope > .hit'); b = hit ? hit.getBBox() : g.getBBox(); }
    const lbl = svgs[active].querySelector('#' + CSS.escape(id + '-lbl'));
    if (lbl) {
      const lx = +lbl.getAttribute('cx'), ly = +lbl.getAttribute('cy');
      const x = Math.min(b.x, lx), y = Math.min(b.y, ly);
      b = { x, y, width: Math.max(b.x + b.width, lx) - x, height: Math.max(b.y + b.height, ly) - y };
    }
    const [x1, y1] = A.camera.toScreen(b.x, b.y);
    const [x2, y2] = A.camera.toScreen(b.x + b.width, b.y + b.height);
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1, cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, units: b };
  };

  function hotFrom(target) {
    const g = target && target.closest ? target.closest('.hot') : null;
    return g && svgs[active] && svgs[active].contains(g) ? g : null;
  }
  function onClick(e) {
    if (busy || e.target.closest('.lbl, .ll, .xt, .ln-hit, .ait-zoom')) return;
    if (St.inPanel() && St.inset()) {
      const r = frame.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) { St.up(); return; }
    }
    const g = hotFrom(e.target);
    if (g) St.tap(g.id);
    else { noteClick(null); A.app.emptyClick(); }
  }
  /* A tap or click on an object or its label. Phones have no double-click, so on a touch screen a tap on something
     that opens (a district, a part with a close-up) waits a moment: a second tap opens it, otherwise it is selected. */
  St.tap = function (id) {
    // a second click straight after the first belongs to it, even if names have moved and it lands on another part
    const was = clicks[clicks.length - 1];
    if (was && was.id && was.id !== id && performance.now() - was.t < 300) return;
    noteClick(id);
    // a tap opens the card at once, like a click; a second tap soon after goes inside (watchTaps)
    if (A.camera.lastPointer === 'touch') firstTap = lastUp && performance.now() - lastUp.t < 700 ? { id, x: lastUp.x, y: lastUp.y, t: lastUp.t } : null;
    clearTimeout(cardTimer);
    if (A.camera.lastPointer === 'touch' && St.canEnter(id)) {
      // it lights up at once, but the card waits for a possible second tap: it would jump up between the two
      A.app.select(id, { from: 'map', hold: true });
      const o = A.D.obj(id), sid = o.kind === 'district' ? A.D.district(o.district).scene : o.opens;
      setTimeout(() => ensure(sid).catch(() => {}), 30);       // made ready between the two taps
      cardTimer = setTimeout(() => { if (St.selected() === id && !busy) A.app.select(id, { from: 'map' }); }, 320);
      return;
    }
    A.app.select(id, { from: 'map' });
  };
  let cardTimer = 0;
  /* Double-taps are read from the fingers themselves, not from clicks: the first tap opens a card, which can move the map
     or put the card under the second one. Two taps in nearly the same place within half a second go inside what the first
     one landed on */
  let firstTap = null, lastUp = null;
  function watchTaps() {
    let down = null;
    document.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') down = e.isPrimary ? { x: e.clientX, y: e.clientY } : null; }, true);
    document.addEventListener('pointerup', (e) => {
      if (e.pointerType !== 'touch' || !down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 14) { down = null; return; }
      down = null;
      const now = e.timeStamp, f = firstTap;          // (when the finger lifted, however busy the phone was)
      lastUp = { x: e.clientX, y: e.clientY, t: now };
      firstTap = null;
      if (!f || busy || now - f.t > 500 || Math.hypot(e.clientX - f.x, e.clientY - f.y) > 48 || !St.canEnter(f.id)) return;
      clearTimeout(cardTimer);
      clicks = [];
      const swallow = (c) => { c.stopPropagation(); c.preventDefault(); };      // this tap's click is not for what is under it now
      document.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => document.removeEventListener('click', swallow, true), 400);
      St.enter(f.id);
    }, true);
  }
  /* A double-click goes inside a district, or a part with a close-up or pop-up; on anything else, a part or an arrow, it
     opens the whole card, where one click opens the small one. It goes by what its first click landed on, as selecting
     that can set the map gliding before the second click */
  let clicks = [];                                         // the last two clicks: what each landed on (null: nothing), and when
  const noteClick = (id, arrow) => { clicks = clicks.slice(-1).concat({ id, arrow: arrow || null, t: performance.now() }); };
  /* A click or tap on an arrow, its words or another scene's tag (show opens its card) */
  St.arrowClick = function (key, show) {
    const was = clicks[clicks.length - 1], again = A.camera.lastPointer === 'touch' && was && was.arrow === key && performance.now() - was.t < 400;
    noteClick(null, key);
    if (again) { clicks = []; A.app.expandCard(); return; }        // a double-tap
    show();
  };
  function onDouble() {
    if (busy) return;
    const now = performance.now(), first = clicks.find((c) => now - c.t < 700);
    clicks = [];
    if (!first || !(first.id || first.arrow)) return;
    if (!(first.id && St.enter(first.id))) A.app.expandCard();
    // the click that goes with this release is not for whatever is under the mouse now
    const swallow = (e) => { e.stopPropagation(); e.preventDefault(); };
    document.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => document.removeEventListener('click', swallow, true), 60);
  }
  /* Double-click or double-tap: a district opens its scene, an object with a close-up opens it */
  St.canEnter = (id) => { const o = A.D.obj(id); return !!(o && (o.opens || (o.kind === 'district' && A.D.district(o.district).scene))); };
  St.enter = function (id) {
    const o = A.D.obj(id);
    if (!o) return false;
    if (o.kind === 'district' && A.D.district(o.district).scene) { A.app.go(A.D.district(o.district).scene); return true; }
    if (o.opens) { A.app.go(o.opens); return true; }
    return false;
  };
  function onOver(e) {
    if (e.pointerType && e.pointerType !== 'mouse') return;   // phones have no hover: a tap selects
    if (viewport.classList.contains('is-dragging')) return;
    if (busy) return;                                                    // the map is travelling
    if (e.target.closest && e.target.closest('.lbl, .ll, .xt')) return;   // labels set the hover themselves
    const g = hotFrom(e.target);
    viewport.classList.toggle('is-pointer', !!g);
    St.hover(g);
  }
})();
