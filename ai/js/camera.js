/* AI trade page: the camera over the current scene.
   The camera is a centre point and a scale (screen pixels per scene unit). Whenever it changes, the stage
   redraws through its onChange callback, at most once per animation frame: the SVGs get a new viewBox, so the art
   stays sharp at every zoom, and labels and lines are placed again on screen.
   Drag to pan, scroll or pinch to zoom. A drag never counts as a click. */
(function () {
  'use strict';
  const A = window.AIT;
  const C = (A.camera = {});
  let el, W = 1, H = 1;
  let cam = { cx: 800, cy: 500, k: 1 };
  let box = { x: 0, y: 0, w: 1600, h: 1000 };   // the scene's drawn content, in scene units
  let minK = 0.1, maxK = 10, fitK = 1;
  let onChange = () => {}, onSettle = () => {}, frame = 0, flight = null, liveNext = false, wheelTimer = 0;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* changed(cam, live): live is true while a gesture or a glide is under way; settled() follows when it stops */
  C.init = function (element, changed, settled) {
    el = element;
    onChange = changed;
    onSettle = settled || (() => {});
    measure();
    // when the map changes size (it fits the screen below the header), the limits follow, and a view that was
    // showing the whole scene is fitted again, so nothing is left cut off at an edge
    const refit = () => {
      const wasFit = box && fitK && Math.abs(cam.k - fitK) / fitK < 0.01;
      const fills = wasFit && sceneOpts && sceneOpts.fillWidth, lower = fills && cam.cy > C.fitScene().cy + 4 / cam.k, at = cam.cy;
      measure();
      if (box) limitsFor();
      const fit = wasFit ? C.fitFor(box, sceneOpts && sceneOpts.pad) : cam;
      C.set(lower ? { cx: fit.cx, cy: at, k: fit.k } : fit);
    };
    new ResizeObserver(refit).observe(el);
    // the browser may hold size notices back in an embedded frame: compare the map's real size with the camera's, and
    // fit again if they differ (called at the moments that matter, see the app)
    C.sync = () => { if (el.clientWidth !== W || el.clientHeight !== H) { refit(); return true; } return false; };
    gestures();
  };
  function measure() { W = Math.max(1, el.clientWidth); H = Math.max(1, el.clientHeight); }
  C.size = () => ({ w: W, h: H });

  /* A new scene: its content box, and how far readers may zoom in, as a multiple of the fitted view */
  let sceneOpts = null;
  C.setScene = function (contentBox, opts) {
    box = contentBox;
    sceneOpts = opts || null;
    limitsFor();
  };
  function limitsFor() {
    const o = sceneOpts;
    fitK = C.fitFor(box, o && o.pad).k;
    minK = fitK * ((o && o.minZoom) || 1);       // never smaller than the whole scene: no drifting in empty space
    maxK = fitK * ((o && o.maxZoom) || 5);
  }
  /* Pushing on past the limits: zooming in further at full zoom (pushIn, with the scene point under the gesture)
     or out further at the widest view (pushOut). Each fires once per gesture. */
  let onPushIn = () => {}, onPushOut = () => {}, onGesture = () => {}, pushed = false;
  C.onPush = function (inFn, outFn) { onPushIn = inFn; onPushOut = outFn; };
  C.onGestureStart = function (fn) { onGesture = fn; };
  function push(requestedK, wx, wy) {
    // only a reader already at full zoom (or the widest view) who keeps going: one big step that overshoots does not count
    if (pushed) return;
    if (cam.k >= maxK * 0.98 && requestedK > maxK * 1.12) { pushed = true; onPushIn(wx, wy); }
    else if (cam.k <= minK * 1.02 && requestedK < minK * 0.88) { pushed = true; onPushOut(); }
  }
  /* Room below the art for a phone's bottom sheet, so a selection near the bottom can be lifted above it */
  let bottomRoom = 0, leftRoom = 0, topRoom = 0, cardRoom = { left: 0, right: 0, top: 0 };
  /* how much of the map the card covers on each side, in pixels (set whenever the card changes) */
  C.setCardRoom = function (r) { cardRoom = { left: 0, right: 0, top: 0, free: 0, ...(r || {}) }; };
  C.setBottomRoom = function (px) { bottomRoom = px; };
  // room past the art's left and top edges, in screen pixels: during Follow a chip on a laptop, so a subject near
  // those edges can still be framed clear of the walk's card
  C.setRoom = function (left, top) { leftRoom = left || 0; topRoom = top || 0; };
  C.fitK = () => fitK;
  C.limits = () => ({ minK, maxK });

  /* The camera that shows a box whole, with a margin in pixels */
  /* The view that fits a box with its own per-side margins (the landscape), whichever scene is showing: more room at
     the top than below, and resting on the bottom margin when it is shorter than the map */
  C.fitBox = function (b, o) {
    const mg = o.margins, kW = (W - mg.left - mg.right) / b.w, kH = (H - mg.top - mg.bottom) / b.h;
    // fillWidth: the side margins decide, even if the scene is then taller than the map (it opens at its top, and the
    // reader scrolls down it); only in a very wide, short window does it stop at showing half its height
    const k = Math.max(o.fillWidth ? Math.min(kW, kH * 2) : Math.min(kW, kH), 0.01);
    if (o.fillWidth && k > kH) return { cx: b.x + b.w / 2 + (mg.left - mg.right) / 2 / k, cy: b.y - mg.top / k + H / 2 / k, k };
    const low = o.restLow && H - mg.top - mg.bottom - b.h * k < 140;      // (with much room to spare it stands in the middle)
    const cy = low ? b.y + b.h + mg.bottom / k - H / 2 / k : b.y + b.h / 2 - (mg.top - mg.bottom) / 2 / k;
    return { cx: b.x + b.w / 2 + (mg.left - mg.right) / 2 / k, cy, k };
  };
  C.fitFor = function (b, pad, above) {
    if (sceneOpts && sceneOpts.margins && b === box) return C.fitBox(b, sceneOpts);
    const p = pad === undefined ? 14 : pad;
    const up = above === undefined ? (sceneOpts && sceneOpts.high) || 0 : above;       // room above a scene for the buttons over the map (laptops)
    const k = Math.max(Math.min((W - 2 * p) / b.w, (H - 2 * p - up) / b.h), 0.01);
    return { cx: b.x + b.w / 2, cy: b.y + b.h / 2 - up / 2 / k, k };
  };

  /* how much further down the scene can still be scrolled, in pixels */
  C.leftBelow = () => (box ? Math.max(0, (clamp({ cx: cam.cx, cy: cam.cy + 1e6, k: cam.k }).cy - cam.cy) * cam.k) : 1e6);
  C.fitScene = () => C.fitFor(box, sceneOpts && sceneOpts.pad);   // the current scene's whole view, as it was fitted
  C.get = () => ({ cx: cam.cx, cy: cam.cy, k: cam.k });
  C.set = function (c, noClamp, live) {
    cam = noClamp ? { cx: c.cx, cy: c.cy, k: c.k } : clamp(c);
    if (live) liveNext = true;
    schedule();
  };
  C.now = function (c) { cam = clamp(c); cancel(); onChange(cam, false); };   // redraw at once, used between scenes
  function clamp(c) {
    const k = Math.min(Math.max(c.k, minK), maxK);
    // the view stays over the art: a small margin round it, and no further (a phone gets room below for its sheet)
    const m = 30 / k, vw = W / k, vh = H / k;
    const wl = sceneOpts && sceneOpts.walls;      // per-side walls (the landscape), else 30 pixels all round
    // A scene narrower than the map (most are) can be moved from side to side as soon as it is zoomed in, more the
    // further in, without ever showing more space beside it than when it is seen whole; once it is wider than the map,
    // its walls close in to 30 pixels past its edges. The same goes for up and down
    const slack = (view, len) => {
      const z = Math.max(1, k / fitK), all = Math.max(0, (view - len * fitK) / 2), now = (view - len * k) / 2;
      return Math.max(30, all - len * fitK * (z - 1) * 0.125 + Math.min(0, now)) / k;
    };
    const sx = wl ? 0 : slack(W, box.w), sy = wl ? 0 : slack(H, box.h);
    const mL = wl ? wl.left / k : sx, mR = wl ? wl.right / k : sx, mT = wl ? wl.top / k : sy, mB = wl ? wl.bottom / k : sy;
    const axis = (v, lo, hi, view) => (hi - lo <= view ? (lo + hi) / 2 : Math.min(Math.max(v, lo + view / 2), hi - view / 2));
    // walls a small margin past the scene's edges; only where the card covers part of the map may the scene be dragged
    // further, by as much as the card covers, so whatever is under it can be brought back into view. That is extra
    // room only: where the scene rests (centred, when it fits) does not change
    const axisRoom = (v, lo, hi, view, extraLo, extraHi) => {
      if (hi - lo <= view) { const mid = (lo + hi) / 2; return Math.min(Math.max(v, mid - extraLo), mid + extraHi); }
      return Math.min(Math.max(v, lo - extraLo + view / 2), hi + extraHi - view / 2);
    };
    // inside a scene with a card open there is more freedom besides, about 40% of the view every way, in case the card
    // covers a lot of the scene (the landscape keeps its natural walls)
    const fx = (cardRoom.free || 0) * W / k, fy = (cardRoom.free || 0) * H / k;
    const cx = cardRoom.left
      ? axisRoom(c.cx, box.x - mL - leftRoom / k, box.x + box.w + mR, vw, cardRoom.left / k + fx, fx)
      : axisRoom(c.cx, box.x - mL - leftRoom / k, box.x + box.w + mR, vw, fx, cardRoom.right / k + fx);
    // below a scene there are 30 pixels more than at its other walls, whether or not a card is open (cards never cover
    // the map's foot, so the card's extra freedom is for the sides and top); where the scene rests does not change
    const high = (sceneOpts && sceneOpts.high) || 0;
    const lowRoom = !bottomRoom && sceneOpts && sceneOpts.low ? sceneOpts.low / k : 0;
    let cy = axisRoom(c.cy, box.y - mT - (topRoom + high) / k, box.y + box.h + mB + bottomRoom / k, vh, cardRoom.top / k + fy, lowRoom);
    // the landscape rests on its bottom margin when it is shorter than the map: any spare height goes above it
    if (sceneOpts && sceneOpts.restLow && !bottomRoom && (box.h + mT + mB) * k <= H) cy = H - (box.h + mT + mB) * k < 140 ? box.y + box.h + mB - vh / 2 : box.y + box.h / 2 - (mT - mB) / 2;
    // A district scene has a fixed frame round it, drawn on the map: the same place at every zoom, with or without a card
    // open. Where the view is wider than the frame allows, the scene rests in the middle, as it opens
    const fr = sceneOpts && !bottomRoom && sceneOpts.frame;
    if (fr) {
      // (some: movement either way that is always allowed, however wide the view)
      const hold = (v, lo, hi, view, rest, some) => Math.min(Math.max(v, Math.min(lo + view / 2, rest - some)), Math.max(hi - view / 2, rest + some));
      // a scene much narrower than the window (AI and cloud) moves sideways too as soon as it is zoomed in, by as much as it has grown
      const grown = box.w * 0.5 * Math.min(0.4, Math.max(0, k / fitK - 1));
      return { cx: hold(c.cx, box.x - fr.left - (leftRoom + cardRoom.left) / k, box.x + box.w + fr.right + cardRoom.right / k, vw, box.x + box.w / 2, grown),
        cy: hold(c.cy, box.y - fr.top - (topRoom + high + cardRoom.top) / k, box.y + box.h + fr.bottom, vh, box.y + box.h / 2 - high / 2 / k, 0), k };
    }
    if (box.h + 2 * m <= vh && bottomRoom) cy = Math.min(Math.max(c.cy, box.y + box.h / 2 - vh * 0.1), box.y + box.h / 2 + bottomRoom / k);
    return { cx, cy, k };
  }
  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; const live = liveNext; liveNext = false; onChange(cam, live); });
  }
  function settleSoon(ms) { clearTimeout(wheelTimer); wheelTimer = setTimeout(() => { pushed = false; onSettle(); }, ms); }
  function cancel() { if (frame) { cancelAnimationFrame(frame); frame = 0; } }

  /* The visible rectangle in scene units, matching the stage's shape exactly */
  C.rect = function (c) {
    const v = c || cam;
    return { x: v.cx - W / 2 / v.k, y: v.cy - H / 2 / v.k, w: W / v.k, h: H / v.k };
  };
  C.toScreen = (x, y) => [(x - cam.cx) * cam.k + W / 2, (y - cam.cy) * cam.k + H / 2];
  C.toWorld = (px, py) => [(px - W / 2) / cam.k + cam.cx, (py - H / 2) / cam.k + cam.cy];

  C.zoomAt = function (px, py, factor, animate, live) {
    const [wx, wy] = C.toWorld(px, py);
    if (live) push(cam.k * factor, wx, wy);
    const k = Math.min(Math.max(cam.k * factor, minK), maxK);
    const target = { cx: wx - (px - W / 2) / k, cy: wy - (py - H / 2) / k, k };
    if (animate) C.fly(target, 260); else C.set(target, false, live);
  };

  /* Smooth move to another camera; resolves when it arrives */
  C.quick = false;          // set while the back button is being pressed quickly: no glides
  C.pace = 1;               // below 1 on a journey of several steps, so each step is a little quicker
  C.fly = function (target, ms, noClamp) {
    stopFlight();
    C.stopMoving();                      // a glide or a coast in progress gives way
    const from = C.get();
    const to = noClamp ? target : clamp(target);
    const dur = reduced.matches || C.quick ? 0 : (ms === undefined ? 480 : ms) * C.pace;
    return new Promise((resolve) => {
      if (!dur) { cam = to; cancel(); onChange(cam, false); onSettle(); resolve(); return; }
      const t0 = performance.now();
      // zoom in log space so big changes of scale feel even
      const lk0 = Math.log(from.k), lk1 = Math.log(to.k);
      flight = { resolve, raf: 0 };
      const step = (t) => {
        const u = Math.min(1, (t - t0) / dur);
        const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
        cam = { cx: from.cx + (to.cx - from.cx) * e, cy: from.cy + (to.cy - from.cy) * e, k: Math.exp(lk0 + (lk1 - lk0) * e) };
        onChange(cam, u < 1);
        if (u < 1) flight.raf = requestAnimationFrame(step);
        else { flight = null; onSettle(); resolve(); }
      };
      flight.raf = requestAnimationFrame(step);
    });
  };
  function stopFlight() {
    if (flight) { cancelAnimationFrame(flight.raf); const r = flight.resolve; flight = null; onSettle(); r(); }
  }
  C.flying = () => !!flight;
  /* Work something out as if the camera stood elsewhere (nothing is drawn or moved by this) */
  C.withView = function (target, fn) { const was = cam; cam = clamp(target); try { return fn(); } finally { cam = was; } };

  /* A mouse wheel moves in notches; rather than jump at each one, the view glides towards where the notches point */
  let glide = null;
  function glideZoom(px, py, f) {
    if (!glide) glide = { k: cam.k, px, py, raf: 0 };
    glide.k = Math.min(Math.max(glide.k * f, minK), maxK);
    glide.px = px; glide.py = py;
    if (reduced.matches) { C.zoomAt(px, py, glide.k / cam.k, false, false); glide = null; settleSoon(60); return; }
    if (glide.raf) return;
    const step = () => {
      const g = glide;
      if (!g) return;
      const next = cam.k + (g.k - cam.k) * 0.32;
      if (Math.abs(g.k - cam.k) / cam.k < 0.004) { C.zoomAt(g.px, g.py, g.k / cam.k, false, true); glide = null; settleSoon(30); return; }
      C.zoomAt(g.px, g.py, next / cam.k, false, true);
      g.raf = requestAnimationFrame(step);
    };
    glide.raf = requestAnimationFrame(step);
  }
  /* After a quick drag the map coasts on and slows to a stop */
  let coast = 0;
  function stopCoast() { if (coast) { cancelAnimationFrame(coast); coast = 0; } }
  function startCoast(vx, vy) {
    if (reduced.matches || Math.hypot(vx, vy) < 0.35) { settleSoon(30); return; }
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min(40, now - last); last = now;
      vx *= Math.pow(0.92, dt / 16); vy *= Math.pow(0.92, dt / 16);
      const before = C.get();
      C.set({ cx: before.cx - (vx * dt) / before.k, cy: before.cy - (vy * dt) / before.k, k: before.k }, false, true);
      if (Math.hypot(vx, vy) < 0.03) { coast = 0; settleSoon(30); return; }
      coast = requestAnimationFrame(step);
    };
    coast = requestAnimationFrame(step);
  }
  C.stopMoving = () => { stopCoast(); if (glide && glide.raf) cancelAnimationFrame(glide.raf); glide = null; };

  /* ---------- gestures */
  C.justMoved = false;      // true for a moment after a drag, so the click that follows is ignored
  C.lastPointer = 'mouse';
  /* Whether a point on screen is over the map's art (set by the stage). Off the art (the page around the island, the
     dimmed scene behind a close-up) the mouse wheel scrolls the page and a mouse drag does nothing, so the map sits in
     the page like part of it. Touch is unchanged: on a phone the map fills the width and a finger has no hover. */
  let reach = null, wheelOnArt = true;
  C.setReach = function (fn) { reach = fn; };
  const onArt = (e) => !reach || reach(e.clientX, e.clientY);

  function gestures() {
    const pts = new Map();
    let start = null, moved = false, pinch = null;
    const local = (e) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

    /* One finger, up or down: the map's or the page's? The page scrolls when the finger starts beside the art, or when the
       map has nothing further to show that way (as when it is zoomed out), so a phone is never stuck on the map. Sideways
       drags and two fingers are always the map's. Decided once per touch; the browser then does the scrolling itself. */
    let owner = null, touchAt = null, touchArt = true;
    const decide = (dx, dy) => {
      if (owner || !touchAt || (!dx && !dy)) return owner;
      if (Math.abs(dx) > Math.abs(dy)) return (owner = 'map');
      // (the spare room below the art is there to lift things above a phone's card: without a card it does not count)
      const spare = bottomRoom, way = -Math.sign(dy), card = A.panel && A.panel.isOpen();
      const y0 = box ? C.toScreen(box.x, box.y)[1] : 0, y1 = box ? C.toScreen(box.x, box.y + box.h)[1] : 0;
      if (!card && y0 > -12 && y1 < H + 12) return (owner = 'page');        // all of it is in view already
      if (!card) bottomRoom = 0;
      const to = clamp({ cx: cam.cx, cy: cam.cy + (way * 40) / cam.k, k: cam.k });
      bottomRoom = spare;
      return (owner = touchArt && (to.cy - cam.cy) * way * cam.k > 4 ? 'map' : 'page');
    };
    el.addEventListener('touchstart', (e) => {
      const f = e.touches[0];
      if (e.touches.length > 1) { owner = 'map'; return; }
      owner = null; touchAt = [f.clientX, f.clientY]; touchArt = onArt(f);
    }, { passive: true });
    el.addEventListener('touchmove', (e) => {
      const f = e.touches[0];
      if (e.touches.length > 1) owner = 'map';
      if (decide(f.clientX - touchAt[0], f.clientY - touchAt[1]) !== 'page' && e.cancelable) e.preventDefault();
    }, { passive: false });

    let samples = [];
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button > 0) return;
      if (e.pointerType === 'mouse' && !onArt(e)) return;      // a drag off the art does not move the map
      C.lastPointer = e.pointerType || 'mouse';
      stopFlight(); stopCoast(); samples = [];
      pts.set(e.pointerId, local(e));
      if (pts.size === 1) {
        start = { p: local(e), cam: C.get() };
        moved = false;
      } else if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], cam: C.get() };
        moved = true;
        onGesture();
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, local(e));
      if (pts.size >= 2 && pinch) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        // the scene point first under the fingers' midpoint stays under it
        const wx = (pinch.mid[0] - W / 2) / pinch.cam.k + pinch.cam.cx;
        const wy = (pinch.mid[1] - H / 2) / pinch.cam.k + pinch.cam.cy;
        // (fingers never go inside by zooming in: that is a double-tap, or Go inside; zooming out past the whole scene still leaves it)
        if (d < pinch.d) push(pinch.cam.k * d / Math.max(pinch.d, 1), wx, wy);
        const k = Math.min(Math.max(pinch.cam.k * d / Math.max(pinch.d, 1), minK), maxK);
        C.set({ cx: wx - (mid[0] - W / 2) / k, cy: wy - (mid[1] - H / 2) / k, k }, false, true);
        return;
      }
      if (!start) return;
      const p = local(e);
      const dx = p[0] - start.p[0], dy = p[1] - start.p[1];
      const slop = e.pointerType === 'touch' ? 10 : 5;
      if (e.pointerType === 'touch' && decide(dx, dy) === 'page') return;
      if (!moved && Math.hypot(dx, dy) < slop) return;
      if (!moved) { moved = true; onGesture(); el.classList.add('is-dragging'); try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } }
      C.set({ cx: start.cam.cx - dx / start.cam.k, cy: start.cam.cy - dy / start.cam.k, k: start.cam.k }, false, true);
      samples.push([e.timeStamp, p[0], p[1]]);
      if (samples.length > 6) samples.shift();
    });
    const end = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (pts.size === 1) {            // one finger lifted from a pinch: carry on panning with the other
        const p = [...pts.values()][0];
        start = { p, cam: C.get() };
        return;
      }
      if (pts.size === 0) {
        el.classList.remove('is-dragging');
        if (moved) {
          C.justMoved = true; setTimeout(() => { C.justMoved = false; }, 60);
          // the speed of the last few moves carries the map on
          const a = samples[0], b = samples[samples.length - 1];
          const dt = a && b ? b[0] - a[0] : 0;
          if (dt > 0 && e.timeStamp - b[0] < 60) startCoast((b[1] - a[1]) / dt, (b[2] - a[2]) / dt);
          else settleSoon(30);
        }
        start = null;
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    // a click straight after a drag is not a click
    el.addEventListener('click', (e) => { if (C.justMoved) { e.stopPropagation(); e.preventDefault(); } }, true);

    /* Wheel events come from mice and trackpads alike. A pinch on a trackpad arrives with ctrlKey set (Chrome, Edge,
       Firefox) and zooms. Otherwise each gesture is judged by its first event: a mouse wheel moves in big vertical
       steps, a two-finger trackpad scroll in small ones, often sideways too. Mouse wheels zoom; trackpad scrolls pan
       in both directions, like any map. */
    let wheelKind = null, lastWheel = -1e9;
    el.addEventListener('wheel', (e) => {
      // decided once per scroll: started off the art, the whole scroll goes to the page
      // (a sideways swipe is always the map's: the page never scrolls sideways)
      // (in a close-up or pop-up it never does: scrolling the page by accident there is a nuisance)
      const keep = !!(sceneOpts && sceneOpts.keepScroll) && !A.sheet.isPhone();
      if (e.timeStamp - lastWheel > 250) wheelOnArt = keep || onArt(e) || (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.2);
      if (!wheelOnArt) { lastWheel = e.timeStamp; return; }
      const [px, py] = local(e);
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? H : 1;
      const dx = e.deltaX * unit, dy = e.deltaY * unit;
      if (e.ctrlKey) {                       // a trackpad pinch: always the map's (and it can push into a district)
        e.preventDefault(); stopFlight(); settleSoon(160);
        C.zoomAt(px, py, Math.exp(-dy * 0.01), false, true);
        return;
      }
      if (e.timeStamp - lastWheel > 250) {
        wheelKind = e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50) ? 'mouse' : 'trackpad';
      }
      lastWheel = e.timeStamp;
      // at the map's limits the scroll goes on to the page, so the map never traps the reader
      if (wheelKind === 'mouse') {
        const f = Math.exp(-dy * 0.0022);
        if ((f < 1 && cam.k <= minK * 1.001) || (f > 1 && cam.k >= maxK * 0.999)) { if (keep) e.preventDefault(); return; }
        e.preventDefault(); stopFlight(); stopCoast();
        glideZoom(px, py, f);
        return;
      }
      // Up and down, the page and the map share the scroll: going down, the page first brings the whole map into the
      // window, then the map moves to its limit, then the page goes on to what follows; going up, the same in reverse.
      // (Done by hand, as a browser will not pass a scroll from the page to the map once it has started.)
      if (Math.abs(dy) >= Math.abs(dx) && !A.sheet.isPhone() && !keep && !document.fullscreenElement) {
        const r = el.getBoundingClientRect(), win = window.innerHeight;
        const first = dy > 0 ? Math.min(dy, Math.max(0, Math.min(r.top, r.bottom - win))) : Math.max(dy, Math.min(0, Math.max(r.bottom - win, r.top)));
        const to = clamp({ cx: cam.cx + dx / cam.k, cy: cam.cy + (dy - first) / cam.k, k: cam.k });
        const used = (to.cy - cam.cy) * cam.k, rest = dy - first - used;
        e.preventDefault(); stopFlight(); settleSoon(160);
        if (Math.abs(first + rest) > 0.01) window.scrollBy({ top: first + rest, behavior: 'instant' });
        if (Math.abs(used) > 0.01 || Math.abs(to.cx - cam.cx) * cam.k > 0.5) C.set(to, true, true);
        return;
      }
      const next = clamp({ cx: cam.cx + dx / cam.k, cy: cam.cy + dy / cam.k, k: cam.k });
      const moves = Math.abs(next.cx - cam.cx) * cam.k > 0.5 || Math.abs(next.cy - cam.cy) * cam.k > 0.5;
      if (!moves && Math.abs(dy) >= Math.abs(dx)) { if (keep) e.preventDefault(); return; }
      e.preventDefault(); stopFlight(); settleSoon(160);
      C.set(next, true, true);
    }, { passive: false });

    // Safari sends a trackpad pinch as gesture events instead (on phones, the touch pinch above handles it)
    let pinchStart = null;
    el.addEventListener('gesturestart', (e) => { if (pts.size >= 2) return; e.preventDefault(); pinchStart = { k: cam.k }; });
    el.addEventListener('gesturechange', (e) => {
      if (!pinchStart || pts.size >= 2) return;
      e.preventDefault();
      const [px, py] = local(e);
      C.zoomAt(px, py, (pinchStart.k * e.scale) / cam.k, false, true);
    });
    el.addEventListener('gestureend', (e) => { if (pinchStart) { e.preventDefault(); settleSoon(30); } pinchStart = null; });
  }
})();
