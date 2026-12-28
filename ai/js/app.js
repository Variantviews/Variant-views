/* AI trade page: state and navigation.
   path: the scenes from the landscape down to the one shown.
   selected: the clicked object, which the panel describes, the stage outlines and the lines start from. */
(function () {
  'use strict';
  const A = window.AIT;
  const app = (A.app = {});
  const state = { path: ['landscape'], selected: null, lines: true, 
    features: { ownership: 'own', routes: null } };
  app.state = state;

  app.start = async function () {
    try {
      await A.D.load();
    } catch (err) {
      document.getElementById('stage-msg').textContent = 'The map data could not be loaded. ' + err.message;
      document.documentElement.classList.add('no-map');        // show the text version below instead
      return;
    }
    A.sheet.init();
    A.overlay.init();
    A.stage.init();
    A.panel.init({ onChange: panelChanged });
    A.search.init();
    A.gloss.init();
    A.intro.init();
    fitStage();
    window.addEventListener('resize', fitStage);
    // anything above the map changing height re-fits it
    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(() => fitStage());
      ['.ait-bar', 'header'].forEach((q) => { const el = document.querySelector(q); if (el) ro.observe(el); });
    }
    A.follow.init();
    window.addEventListener('hashchange', fromAddress);
    controls();
    document.addEventListener('keydown', onKey);
    await A.stage.show('landscape', ['landscape']);
    A.panel.home();
    // the address names a scene, a part, a card or a stop; otherwise returning readers open on the scene they last looked at
    // A visit opens on the landscape, unless the address asks for something (#power, #company-tsmc). The address follows the
    // reader around, so a refresh keeps their place
    const asked = A.hash();
    const known = !!asked && (await applyAddress(asked)) !== false;        // (an address that means nothing counts as none)
    setTimeout(() => A.fetchAhead([...A.D.districts.values()].map((d) => d.scene).filter(Boolean)), 1200);
    if (!known) A.steps.maybeStart();              // not over something a link led to
  };

  /* On laptops the map takes the height of the screen below what sits above it (the header; on phones the buttons too, and the
     one-line introduction), so the whole scene is in view on arrival */
  /* On laptops the buttons lie over the top of the map, Back first among them, so they stay at hand while the map fills
     the screen; the search box opens just below them. On phones, where the map is small,
     the buttons and the search box stay above it, and Back sits on the map. */
  let barHome = null;
  function placeBar() {
    const get = (id) => document.getElementById(id), map = get('map-view'), bar = document.querySelector('.ait-bar'), search = get('search-box'), back = get('btn-back');
    if (!barHome) { barHome = document.createComment('buttons'); bar.before(barHome); }
    const over = !A.sheet.isPhone();
    if (over && bar.parentNode !== map) { map.prepend(bar, search); get('btn-follow').after(back); }             // (after the others, so that none of them moves when it comes and goes)
    if (!over && bar.parentNode === map) { barHome.after(bar, search); get('viewport').after(back); }
    bar.classList.toggle('is-over', over);
    search.classList.toggle('is-over', over);
  }
  let wasPhone = A.sheet.isPhone();
  function fitStage() {
    placeBar();
    A.overlay.uiChanged && A.overlay.uiChanged();
    const body = document.body;
    body.style.setProperty('--sbw', (window.innerWidth - document.documentElement.clientWidth) + 'px');   // a scrollbar's width
    if (document.fullscreenElement) { body.style.removeProperty('--stage-h'); return; }
    const top = document.getElementById('map-view').getBoundingClientRect().top + window.scrollY;
    const min = A.sheet.isPhone() ? 380 : tight() && !A.sheet.isPhone() ? 260 : 480;          // on phones the sheet sits over the bottom of the map
    // on laptops the map is as tall as the window: scrolled into place it fills the screen, and the footer comes after it
    // (a tablet held upright: only as tall as the map can use, or it would stand in a tall empty space)
    const upright = window.innerHeight > window.innerWidth ? Math.max(480, window.innerWidth * 0.85) : Infinity;
    const stageH = A.sheet.isPhone() ? Math.round(Math.max(min, Math.min(1200, window.innerHeight - top - 14))) : Math.round(Math.max(min, Math.min(1700, window.innerHeight, upright)));
    body.style.setProperty('--stage-h', stageH + 'px');
    cutCard(stageH);
    // Crossing between the phone and the laptop layout (a page opened in a narrow panel and then widened, say): what was
    // decided for the one is decided again for the other, once the map has its new size
    if (A.sheet.isPhone() !== wasPhone) {
      wasPhone = A.sheet.isPhone();
      const again = (n) => requestAnimationFrame(() => {
        A.camera.sync && A.camera.sync();
        if (!A.stage.relayout() && n) { setTimeout(() => again(n - 1), 200); return; }
        if (!wasPhone && A.sheet.state() === 'closed') A.sheet.set('peek');
        if (wasPhone && !A.panel.isOpen()) A.sheet.set('closed');
        cardRoom(); A.overlay.uiChanged(); A.overlay.update();
      });
      if (A.stage.active()) again(15);
    }
  }
  app.fitStage = fitStage;
  // over a close-up, a scroll that starts on the buttons or a card with nothing more to scroll stays there too
  document.addEventListener('wheel', (e) => {
    const map = document.getElementById('map-view'), t = e.target;
    if (e.ctrlKey || !map.contains(t) || A.sheet.isPhone() || !A.stage.active() || !A.stage.inPanel() || document.getElementById('viewport').contains(t)) return;
    const box = t.closest('.ait-panel-scroll, .ait-results, .ait-tour');
    if (!box || box.scrollHeight <= box.clientHeight + 1) e.preventDefault();
  }, { passive: false });
  /* Bring the whole map into the window (laptops), when it is partly above or below it */
  /* A phone held sideways: the map is as tall as the screen and no taller */
  const tight = () => window.innerHeight < 480 && window.matchMedia('(pointer: coarse)').matches;
  /* On a small screen a card leaves little of the map in sight below the site's header, so opening one first moves the page
     past it: up to the buttons on a phone held upright, to the map itself when held sideways */
  app.makeRoom = function () {
    if (!A.sheet.isPhone()) { if (tight()) app.bringMapIn(); return; }
    if (window.innerHeight >= (A.stage.active() === 'landscape' ? 900 : 740)) return;        // (the landscape needs the room for the whole island)
    const top = document.querySelector('.ait-bar').getBoundingClientRect().top - 8;
    if (top > 1) { window.scrollBy({ top, behavior: 'instant' }); A.overlay.uiChanged(); }
  };
  app.bringMapIn = function () {
    if (A.sheet.isPhone() || document.fullscreenElement) return;
    const top = document.getElementById('map-view').getBoundingClientRect().top;
    if (Math.abs(top) > 1) { window.scrollBy({ top, behavior: 'instant' }); cutCard(); A.overlay.uiChanged(); }
  };
  /* While part of the map is still below the window, the reading card stops at the window's edge, so its end can be read */
  let cut = -1;
  function cutCard(h) {
    const r = document.getElementById('map-view').getBoundingClientRect(), H = h || r.height;
    const c = A.sheet.isPhone() ? 0 : Math.max(0, Math.min(H - 240, Math.round(r.top + H + 10 - window.innerHeight)));
    if (c !== cut) { cut = c; document.body.style.setProperty('--card-cut', c + 'px'); }
  }
  // as the page scrolls, names and tags held at the map's edges keep to the part of it in the window
  let scrolled = false;
  window.addEventListener('scroll', () => {
    if (scrolled) return;
    scrolled = true;
    requestAnimationFrame(() => { scrolled = false; cutCard(); A.overlay.uiChanged(); A.overlay.update(); });
  }, { passive: true });
  /* The map's height and the camera's idea of it are checked again when the page has loaded, when fonts arrive, when
     the reader comes back to the tab, on scroll, click or movement over the map, and each second for the first ten:
     a browser may hold resize notices back in an embedded frame, which left the island fitted to an old height with
     a large empty space below it */
  let lastInner = 0;
  function checkSize() {
    if (window.innerHeight !== lastInner || window.innerWidth !== lastW) { lastInner = window.innerHeight; lastW = window.innerWidth; fitStage(); }
    A.camera.sync && A.camera.sync();
  }
  let lastW = 0;
  window.addEventListener('load', checkSize);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) requestAnimationFrame(checkSize); });
  window.addEventListener('pageshow', checkSize);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { fitStage(); checkSize(); });
  let moveQueued = false;
  const soon = () => { if (moveQueued) return; moveQueued = true; setTimeout(() => { moveQueued = false; checkSize(); }, 250); };
  for (const ev of ['scroll', 'pointerdown', 'pointermove', 'wheel', 'focus']) window.addEventListener(ev, soon, { passive: true, capture: true });
  let ticks = 0;
  const tick = () => { checkSize(); if (++ticks < 10) setTimeout(tick, 1000); };
  setTimeout(tick, 400);
  app.fitView = () => A.camera.fly(A.stage.fitCam(), 420);     // the whole scene (the 0 key, and the tests)

  /* ---------- the address and the browser's back button. Each scene gets a plain #name (#design), so Back steps out a
     level instead of leaving the page. What is selected or open replaces it in place, so a link can be shared:
     #mfg-memory-chips (a part), #company-tsmc, #layer-20, #line-power-3, #connection-75 (cards), #follow-6 (a stop). */
  function sceneFromAddress() {
    const id = A.hash();
    return A.D.scene(id) ? id : null;
  }
  function addressFor() {
    if (A.follow.isActive()) return 'follow-' + (A.follow.step() + 1);
    const v = A.panel.isOpen() ? A.panel.current() : null;
    if (v && v.type === 'company') return 'company-' + v.id;
    if (v && v.type === 'line') return 'line-' + v.id;
    if (v && v.type === 'link') return 'connection-' + v.id;
    if (v && v.type === 'layer' && !state.selected) return 'layer-' + v.id;
    if (state.selected) return state.selected;
    return app.current() === 'landscape' ? '' : app.current();
  }
  app.writeAddress = function () {
    if (A.steps.isOpen()) return;          // (the first steps leave no address: a refresh starts them again)
    if (state.applying) return;
    const want = addressFor();
    if (A.hash() === want) return;
    try { history.replaceState(null, '', want ? '#' + want : location.pathname + location.search); } catch (e) { /* not allowed here */ }
  };
  /* open what an address names; returns false if it names nothing */
  async function applyAddress(id) {
    const D = A.D;
    let m;
    state.applying = true;
    try {
      if (D.scene(id)) { if (id !== app.current()) await app.go(id, { fromAddress: true }); }
      else if (D.obj(id)) await app.select(id, { from: 'panel' });
      else if ((m = id.match(/^company-(.+)$/)) && D.companies.get((D.strings.renamed || {})[m[1]] || m[1])) {
        const cid = (D.strings.renamed || {})[m[1]] || m[1];              // (a company that changed name answers to its old address)
        await app.showCompany(cid, D.companies.get(cid).layers[0].layer);   // in its first area
      }
      else if ((m = id.match(/^layer-(\d+)$/)) && D.layers.get(+m[1])) app.showLayer(+m[1]);
      else if ((m = id.match(/^line-(.+)$/)) && D.lines.find((l) => l.id === m[1])) {
        const l = D.lines.find((x) => x.id === m[1]);
        if (l.scene !== app.current()) await app.go(l.scene, { fromAddress: true });
        A.panel.open({ type: 'line', id: l.id, key: l.id }, { full: true });
        A.overlay.setSelectedLine(l.id);
      } else if ((m = id.match(/^connection-(\d+)$/)) && D.layerLinks.get(+m[1])) A.panel.open({ type: 'link', id: +m[1] }, { full: true });
      else if ((m = id.match(/^follow-(\d+)$/))) { if (A.follow.isActive()) A.follow.jump(+m[1] - 1); else A.follow.start(+m[1] - 1); }
      else return false;
      return true;
    } finally { state.applying = false; }
  }
  function fromAddress() {
    const id = A.hash();
    // the page's own writes arrive here a moment later; an address that already matches what is shown is ignored, so
    // only a real change (the browser's Back, a pasted link) is acted on
    if (id === addressFor() || (A.D.scene(id) && id === app.current() && !state.selected)) return;
    if (!id) { if (app.current() !== 'landscape') app.go('landscape', { fromAddress: true }); return; }
    applyAddress(id);
  }
  function toAddress(sid) {
    if (A.steps.isOpen()) return;
    const want = sid === 'landscape' ? '' : sid;
    if (A.hash() === want) return;
    if (want) location.hash = want;
    else history.pushState(null, '', location.pathname + location.search);
  }

  /* ---------- navigation */
  app.current = () => state.path[state.path.length - 1];

  /* Go to a scene: down from the current one, or back up to one already on the path */
  /* The journey from one scene to another follows the map itself: out of a close-up into its district, out of the
     district to the landscape, across, into the next district and down to its close-up, one step at a time, so the
     reader always sees where they are going. On a journey of several steps each step is a little quicker. */
  function planHops(cur, tgt) {
    let c = 0;
    while (c < cur.length && c < tgt.length && cur[c] === tgt[c]) c++;
    const hops = [];
    if (cur.length > Math.max(c, 2)) hops.push(cur.slice(0, Math.max(c, 2)));     // fold away the close-ups
    if (c < 2 && cur.length >= 2) hops.push(['landscape']);                          // zoom out of the district
    if (tgt.length >= 2 && c < 2) hops.push(tgt.slice(0, 2));                        // zoom into the next district
    if (tgt.length > Math.max(c, 2)) hops.push(tgt);                                 // open its close-up
    return hops.filter((h, i) => h.join('/') !== cur.join('/') && (i === 0 || h.join('/') !== hops[i - 1].join('/')));
  }

  let pendingGo = null;     // a place asked for while the map was already travelling: gone to when it arrives
  app.go = async function (sceneId, how) {
    if (A.stage.busy()) { pendingGo = [sceneId, how]; return; }
    if (sceneId === app.current()) return;
    await goNow(sceneId, how);
    if (pendingGo) {
      const [next, nextHow] = pendingGo;
      pendingGo = null;
      if (next !== app.current()) await app.go(next, nextHow);
    }
  };
  async function goNow(sceneId, how) {
    A.camera.quick = !!(how && how.quick);
    const at = state.path.indexOf(sceneId);
    const path = at >= 0 ? state.path.slice(0, at + 1) : pathTo(sceneId);
    const leaving = app.current(), leavingPath = state.path.slice();
    state.selected = null;
    // a teleport (Follow a chip) goes straight there in one cut; any other journey follows the map step by step
    const teleport = !!(how && how.teleport);
    const hops = teleport ? [path] : planHops(state.path, path);
    if (!hops.length || hops[hops.length - 1].join('/') !== path.join('/')) hops.push(path);
    if (teleport) { A.camera.quick = true; A.stage.teleporting(true); }
    if (['closeup', 'popup'].includes(A.D.scene(sceneId).kind)) app.bringMapIn();      // (the page does not scroll from inside one)
    A.camera.pace = hops.length > 1 ? 0.7 : 1;
    if (hops.length > 1 && !teleport && A.panel.isOpen()) A.panel.travelling(s0name(sceneId));
    for (const hop of hops) {
      await A.stage.show(hop[hop.length - 1], hop);
      if (A.stage.active() !== hop[hop.length - 1]) break;
    }
    A.camera.pace = 1;
    A.camera.quick = false;
    if (teleport) A.stage.teleporting(false);
    A.panel.travelling(null);
    if (A.stage.active() !== sceneId) return;          // the scene could not be loaded
    state.path = path;
    state.features.routes = null;
    sceneNote();
    backButton();
    if (!(how && how.fromAddress)) toAddress(sceneId);
    app.announce('Now showing ' + s0name(sceneId) + '.');

    const s = A.D.scene(sceneId);
    // the panel keeps what it was showing when that leads here (a district's "Go inside", a part's close-up);
    // otherwise it describes the place
    if (!A.panel.isOpen()) { if (A.sheet.isPhone() && !A.follow.isActive()) A.sheet.set('closed'); return; }   // a closed panel stays closed
    const v = A.panel.current();
    const panelScene = s.kind === 'closeup' || s.kind === 'popup';
    const about = v.obj || v.id;
    const keeps = (v.type === 'district' && s.district === v.id) || (panelScene && (s.openedBy || []).includes(about));
    if (keeps) { A.panel.refresh(); A.panel.fold(); }          // the same card, without its button for going in, folded to its name
    if (!keeps) {
      if (s.kind === 'district') A.panel.open({ type: 'district', id: s.district });
      else if (s.kind === 'landscape') A.panel.home();
      else {
        // a close-up reached another way (a link) shows the card of the thing that opens it
        const opener = (s.openedBy || []).find((oid) => path.includes(A.D.obj(oid).scene)) || (s.openedBy || [])[0];
        if (opener) A.panel.open(viewFor(opener));
      }
    }
    // on phones a new scene needs the room: the sheet drops to its title bar, one tap from the text
    if (A.sheet.isPhone() && !A.follow.isActive()) A.sheet.set('peek');
    cameBack(leaving, leavingPath, sceneId, how);
  }

  /* Coming back up keeps the reader's place: out of a close-up, the thing that opened it is selected again; out of a
     district, the district glows for a moment on the landscape ("you came from here") */
  function cameBack(from, fromPath, to, how) {
    if (!from || !fromPath.includes(to) || from === to || A.follow.isActive() || (how && how.quick && backTo)) return;
    const fk = A.D.scene(from).kind;
    if (fk === 'closeup' || fk === 'popup') {
      const child = fromPath[fromPath.indexOf(to) + 1];
      const opener = (A.D.scene(child).openedBy || []).find((oid) => A.D.obj(oid).scene === to);
      if (opener) app.select(opener, { from: 'return', noKeep: true });
    } else if (to === 'landscape') {
      const d = A.D.scene(fromPath[1]).district;
      if (d) A.overlay.pulse(['land-' + d]);
    }
  }

  const s0name = (sid) => (sid === 'landscape' ? 'the landscape' : A.D.scene(sid).name.replace(/^The /, 'the '));
  app.announce = function (text) {
    const el = document.getElementById('announce');
    el.textContent = '';
    setTimeout(() => { el.textContent = text; }, 30);
  };

  /* The scenes from the landscape to a scene, through its parents */
  function pathTo(sceneId) {
    const s = A.D.scene(sceneId);
    // a close-up reached from the scene on screen keeps that route (the AI chip from a compute tray)
    if (s && (s.kind === 'closeup' || s.kind === 'popup')) {
      const cur = app.current();
      if ((s.openedBy || []).some((oid) => A.D.obj(oid).scene === cur)) return state.path.concat(sceneId);
    }
    const out = [];
    let x = s;
    while (x) { out.unshift(x.id); x = x.parent ? A.D.scene(x.parent) : null; }
    return out;
  }

  /* ---------- selection */
  app.select = async function (oid, opts) {
    opts = opts || {};
    const o = A.D.obj(oid);
    if (!o) return;
    if (o.scene !== app.current()) {
      await app.go(o.scene, opts.teleport ? { teleport: true } : undefined);
      if (app.current() !== o.scene) return;
    }
    if (state.features.routes) { state.features.routes = null; A.overlay.setRoute(null); }
    state.selected = oid;
    A.stage.select(oid);
    A.overlay.setSelected(oid);
    chooseSide(oid);
    // the first selection means the reader has started: the one-line introduction steps aside (it floats over the map on phones)
    if (opts.hold) { A.overlay.settleFor(null); return; }           // lit up; the card follows (stage.js, St.tap)
    if (A.panel.cardsOn() || tight()) app.makeRoom();
    A.panel.open(opts.view || viewFor(oid), { full: opts.from === 'panel' || !!opts.full });
    if (!opts.noKeep) keepInView(oid, true); else A.overlay.settleFor(null);
  };

  /* A click on empty ground closes the card and deselects */
  app.emptyClick = function () { app.closePanel(); };

  /* For Follow a chip: where the reader was, and going back there */
  app.snapshot = () => ({ scene: app.current(), selected: state.selected, cam: A.camera.get(), view: A.panel.current(),
    open: A.panel.isOpen() });
  app.restore = async function (sn, how) {
    if (!sn) return;
    const tp = !!(how && how.teleport);
    if (sn.scene !== app.current()) await app.go(sn.scene, tp ? { teleport: true } : undefined);
    A.camera.fly(sn.cam, tp ? 0 : 380);
    if (sn.selected) { await app.select(sn.selected, { view: sn.view, from: 'map' }); }
    else if (!sn.open) app.closePanel();
    else if (sn.view.type === 'home') { app.deselect(); A.panel.home(); }
    else { app.deselect(); A.panel.open(sn.view); }
  };

  /* Keep an object in view (a label reached by keyboard), and bring a partner off screen into view beside it */
  app.keepVisible = (id) => keepInView(id);
  app.bringIntoView = function (a, b) {
    const ba = A.stage.screenBox(a), bb = A.stage.screenBox(b);
    if (!ba || !bb) return;
    const ua = ba.units, ub = bb.units;
    const x = Math.min(ua.x, ub.x), y = Math.min(ua.y, ub.y);
    const box = { x, y, w: Math.max(ua.x + ua.width, ub.x + ub.width) - x, h: Math.max(ua.y + ua.height, ub.y + ub.height) - y };
    const fit = A.camera.fitFor(box, 60);
    A.camera.fly({ cx: fit.cx, cy: fit.cy, k: Math.min(A.camera.get().k, fit.k) }, 420);
  };

  app.deselect = function () {
    state.selected = null;
    A.stage.select(null);
    A.overlay.setSelected(null);
    if (!A.panel.isOpen()) return;        // a closed panel stays closed
    const s = A.D.scene(app.current());
    if (s.kind === 'district') A.panel.open({ type: 'district', id: s.district });
    else if (s.kind === 'landscape') A.panel.home();
  };

  /* Show a layer where it lives on the map, with its panel (from a card's "Go to" button, a profile's chips) */
  app.showLayer = function (n, lit) {
    const L = A.D.layer(n);
    return app.select(L.home, { view: { type: 'layer', id: L.id, obj: A.D.obj(L.home).kind === 'district' ? null : L.home, lit }, from: 'panel' });
  };

  /* A company chosen in search: its layer on the map, its tile lit, its profile open */
  app.showCompany = async function (cid, n) {
    await app.showLayer(n, cid);
    A.panel.push({ type: 'company', id: cid, layer: n });
  };
  app.openCard = (view) => A.panel.open(view);

  /* Open a relationship card from the map. key marks the line or exit arrow to highlight while it is open. */
  function openCard(view) {
    const cur = A.panel.current(), keep = { fromMap: true };
    if (!A.panel.isOpen() || cur.type === 'home') A.panel.open(view);
    else if (cur.type === 'line' || cur.type === 'link' || cur.type === 'exits') { A.panel.back(); A.panel.push(view, keep); }
    else A.panel.push(view, keep);
    A.overlay.setSelectedLine(view.key);
    if (state.selected && !A.panel.isCompact()) keepInView(state.selected);      // clear of the whole card
  }
  app.openLine = (lineId, key) => openCard({ type: 'line', id: lineId, key: key || lineId });
  app.openLink = (linkId, key) => openCard({ type: 'link', id: linkId, key });
  app.openExits = (view, key) => openCard(Object.assign({ key }, view));

  /* A double-click where the card started small (during Follow a chip): it opens out into the whole one */
  app.expandCard = function () { if (A.panel.isOpen() && A.panel.isCompact()) A.panel.toggleSize(); };

  /* The close button: the card goes, the selection and its lines go with it */
  app.closePanel = function () {
    state.selected = null;
    A.stage.select(null);
    A.overlay.setSelected(null);
    A.panel.close();
  };

  /* ---------- the special features */
  app.featureChoice = (fid) => state.features[fid] || null;
  app.chooseFeature = function (fid, key) {
    state.features[fid] = key;
    const f = A.D.strings.features[fid];
    const o = f.options.find((x) => x.key === key) || null;
    if (fid === 'routes') {
      // a route takes over the map's lines: nothing else is selected while it shows
      state.selected = null;
      A.stage.select(null);
      A.overlay.setSelected(null);
      A.overlay.setRoute(o ? { lines: o.lines, objects: o.objects } : null);
    }
    A.panel.refresh();
    ownershipLine();
  };
  /* On the landscape, with Data centres selected, the chosen owner lights the matching line to AI and cloud */
  function ownershipLine() {
    const f = (A.D.strings.features || {}).ownership;
    if (!f || app.current() !== 'landscape' || state.selected !== 'land-' + f.district) return;
    const o = f.options.find((x) => x.key === state.features.ownership);
    if (o && o.line) A.overlay.setSelectedLine(o.line);
  }

  /* Which panel an object opens */
  function viewFor(oid) {
    const o = A.D.obj(oid);
    if (o.ownLine) return { type: 'object', id: oid };
    if (o.kind === 'district') return { type: 'district', id: o.district };
    if (o.kind === 'group') {
      const g = A.D.group(o.group);
      if (g.reuseLayer) return { type: 'layer', id: g.reuseLayer, obj: oid };
      return { type: 'group', id: g.id };
    }
    return { type: 'layer', id: o.layer, obj: oid };
  }

  // the camera may drag the scene out from under the card, by as much as the card covers (laptops)
  function cardRoom() {
    if (A.sheet.isPhone() || !document.querySelector('.ait-body').classList.contains('has-card')) { A.camera.setCardRoom(null); return; }
    const pr = document.getElementById('panel').getBoundingClientRect(), vr = document.getElementById('viewport').getBoundingClientRect();
    // more freedom in close-ups and pop-ups, whose picture a card can largely cover (scenes have their own fixed frame)
    const here = A.D.scene(app.current()), free = here && (here.kind === 'closeup' || here.kind === 'popup') ? 0.4 : 0;
    if (A.panel.isCompact()) A.camera.setCardRoom({ top: Math.max(0, pr.bottom - vr.top + 8), free });
    else if (document.querySelector('.ait-body').classList.contains('card-left')) A.camera.setCardRoom({ left: Math.max(0, pr.right - vr.left + 12), free });
    else A.camera.setCardRoom({ right: Math.max(0, vr.right - pr.left + 12), free });
  }
  let lifted = false;                          // the island has been moved up above a phone's card
  function panelChanged(view, title, sizeOnly) {
    document.querySelector('.ait-body').classList.toggle('has-card', view.type !== 'closed');
    // a card whose name is not on the map lends it to the selected tag while it is open: "Gas turbines and engines · in Power plants"
    const n = view.type === 'layer' ? view.id : view.type === 'company' ? view.layer : null, at = state.selected;
    const place = n && at && A.D.layer(n) && (A.D.layer(n).home === at || A.D.layer(n).objects.includes(at)) ? A.D.placeOf(n, at) : null;
    A.overlay.nameAs(place ? at : null, place && A.D.layer(n).name);
    cardRoom();                                          // before anything moves the selection clear of the card
    // names, words and tags step out from under the card as soon as it opens, grows, shrinks or closes: the card's
    // stored area is cleared at once, and measured again once the card has settled
    A.overlay.uiChanged();
    requestAnimationFrame(() => requestAnimationFrame(() => { A.overlay.uiChanged(); cardRoom(); A.overlay.update(); }));
    if (!sizeOnly) requestAnimationFrame(() => app.writeAddress());
    if (view.type === 'closed') {
      A.sheet.set('closed');
      if (lifted && A.sheet.isPhone() && A.stage.active() === 'landscape' && !A.stage.busy()) A.camera.fly(A.stage.openCam(), 380);
      lifted = false;
      return;
    }
    if (sizeOnly) {
      if (A.sheet.isPhone()) A.sheet.set(A.panel.isCompact() ? 'peek' : 'half');
      else keepInView(state.selected);                  // expanding keeps its side; the map moves the selection clear of it
      return;
    }
    if (view.type === 'home' && !A.sheet.isPhone()) chooseSide(null);
    A.sheet.show(title, view.type !== 'home' && !A.panel.isCompact());   // a small card: the sheet's title bar only
    A.overlay.setSelectedLine(view.key || null);
    if (view.type === 'district') ownershipLine();
  }

  app.fullScreen = function () {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.getElementById('map-view').requestFullscreen().catch(() => {});
  };
  /* The card's button that moves it to the other side of the map */


  /* Desktop: the card floats over the map, on the side away from what was clicked, so it stays in view */
  /* The card opens on the side of the screen opposite what was clicked, and keeps that side when it is expanded.
     During Follow a chip it stays on the right, as the walk's card holds the left. With nothing selected (the
     welcome card) it opens on the right. */
  function chooseSide(oid) {
    if (A.sheet.isPhone()) return;
    const body = document.querySelector('.ait-body');
    if (A.follow && A.follow.isActive()) { body.classList.remove('card-left'); return; }
    const b = oid && A.stage.screenBox(oid);
    if (!b) { body.classList.remove('card-left'); return; }
    body.classList.toggle('card-left', b.cx > A.camera.size().w / 2);
  }
  /* The part of the map not covered by the card, the walk's card or the phone's sheet */
  function openArea(tourSide) {
    const size = A.camera.size(), stage = document.getElementById('viewport').getBoundingClientRect();
    // (only the part of the map inside the window counts, below the buttons lying over its top)
    let left = 0, right = size.w, top = Math.max(0, Math.min(size.h - 200, -stage.top)) + (A.sheet.isPhone() ? 0 : A.rowH() + 18), bottom = Math.max(200, Math.min(size.h, window.innerHeight - stage.top));
    if (A.sheet.isPhone()) {
      if (A.sheet.state() !== 'peek' && A.sheet.state() !== 'closed') bottom = Math.max(90, Math.min(size.h, document.getElementById('panel').getBoundingClientRect().top - stage.top));
    } else if (A.panel.isOpen()) {
      const pr = document.getElementById('panel').getBoundingClientRect();
      if (A.panel.isCompact()) top = Math.max(top, pr.bottom - stage.top + 8);   // a small card is a short box at the top
      else if (document.querySelector('.ait-body').classList.contains('card-left')) left = pr.right - stage.left + 12;
      else right = pr.left - stage.left - 12;
    }
    const tour = document.getElementById('tour');
    if (!tour.hidden) {
      const tr = tour.getBoundingClientRect();
      if (A.sheet.isPhone()) bottom = Math.max(90, Math.min(bottom, tr.top - stage.top - 8));
      // the walk's card stands at the top left: the free part is beside it or below it
      else if (tourSide === 'below') top = Math.max(top, tr.bottom - stage.top + 8);
      else left = Math.max(left, tr.right - stage.left + 12);
    }
    return { left, right, top, bottom, size };
  }
  /* The view that fills the open part of the map with a box (in the scene's units), clear of the walk's card.
     ahead: worked out before the scene is on screen, so the small card that will open is allowed for */
  app.viewOf = function (u, o) {
    const pad = o.pad === undefined ? 50 : o.pad, vr = document.getElementById('viewport').getBoundingClientRect(), tour = document.getElementById('tour');
    const area = (side) => {
      const r = openArea(side), edge = o.inset || 0;
      if (o.ahead && !A.sheet.isPhone() && !(A.panel.isOpen() && A.panel.isCompact())) r.top = Math.max(r.top, Math.max(0, -vr.top) + A.rowH() + 24 + 52 + 8);
      if (edge && !A.sheet.isPhone()) { r.right = Math.min(r.right, r.size.w - edge); r.bottom = Math.min(r.bottom, r.size.h - edge); r.left = Math.max(r.left, edge); }
      return r;
    };
    const fit = (r) => Math.min(Math.max(80, r.right - r.left - 2 * pad) / u.width, Math.max(80, r.bottom - r.top - 2 * pad) / u.height, o.maxK);
    // beside the walk's card or below it, whichever shows the subject larger
    let r = area('beside');
    if (!tour.hidden && !A.sheet.isPhone()) {
      // (below only when clearly better: it pushes the view past the art's top edge)
      const r2 = area('below'), below = fit(r2) > fit(r) * 1.2;
      if (below) r = r2;
      // the camera may go past the art's left edge (beside) or top edge (below), only as far as the walk's card
      const tr = tour.getBoundingClientRect();
      A.camera.setRoom(below ? 0 : tr.right - vr.left + 12, below ? tr.bottom - vr.top + 8 : o.ahead ? r.top : A.panel.isOpen() && A.panel.isCompact() ? document.getElementById('panel').getBoundingClientRect().bottom - vr.top + 8 : 0);
    }
    const k = fit(r);
    return { cx: u.x + u.width / 2 - ((r.left + r.right) / 2 - r.size.w / 2) / k, cy: u.y + u.height / 2 - ((r.top + r.bottom) / 2 - r.size.h / 2) / k, k };
  };
  /* Follow a chip: zoom onto one object, or several framed together; in a close-up or pop-up, show the whole of it */
  app.focusOn = function (oid, ms) {
    const sc = A.D.scene(app.current());
    if (sc.kind === 'closeup' || sc.kind === 'popup') {
      const b = A.stage.contentBox(sc.id);
      return A.camera.fly(app.viewOf({ x: b.x, y: b.y, width: b.w, height: b.h }, { maxK: A.camera.fitK(), pad: 24, inset: 40 }), ms === undefined ? 650 : ms, true);
    }
    const u = A.stage.subjectBox(oid);
    if (!u) return Promise.resolve();
    const to = app.viewOf(u, { maxK: A.camera.limits().maxK }), at = A.camera.get();
    // (just landed there: a last nudge of a few pixels would only show as a twitch)
    if (ms === 0 && Math.abs(to.k / at.k - 1) < 0.05 && Math.hypot(to.cx - at.cx, to.cy - at.cy) * at.k < 50) return Promise.resolve();
    return A.camera.fly(to, ms === undefined ? 650 : ms);
  };

  /* Move the map so the selected object and its label are in view, and clear of the bottom sheet on phones.
     Nothing moves if they are already in view; an object too big for the space left is fitted. */
  function keepInView(oid, picked) {
    if (A.steps.isOpen()) return;                 // the first steps choose their own view (steps.js)
    // (picked: just selected, so the arrows and names are laid out for the view the map ends up at)
    const settle = (to) => { if (picked && state.selected === oid) A.overlay.settleFor(to); };
    const run = () => {
      const b = A.stage.screenBox(oid);
      if (!b) { settle(null); return; }
      const cam = A.camera.get(), r = openArea(), pad = 16;
      // on phones, where the card comes up from below, the name counts as part of the thing
      const at = A.sheet.isPhone() && A.overlay.namePoint(oid);
      if (at) {
        const [, y] = A.camera.toScreen(at[0], at[1]), y0 = Math.min(b.y, y - 22), y1 = Math.max(b.y + b.h, y + 22);
        b.units = { ...b.units, y: b.units.y - (b.y - y0) / cam.k, height: b.units.height + (b.y - y0 + y1 - b.y - b.h) / cam.k };
        b.y = y0; b.h = y1 - y0;
      }
      // the view with a box (scene units) in the middle of the open part, no closer than now
      const view = (u, edge, least) => {
        const k = Math.max(least, Math.min(cam.k, (r.right - r.left - 2 * edge) / u.width, (r.bottom - r.top - 2 * edge) / u.height));
        return { cx: u.x + u.width / 2 - ((r.left + r.right) / 2 - r.size.w / 2) / k, cy: u.y + u.height / 2 - ((r.top + r.bottom) / 2 - r.size.h / 2) / k, k };
      };
      const go = (target) => { settle(target); A.camera.fly(target, 380); };
      // on a phone's landscape the whole island stands above the card, so that the other districts can still be tapped;
      // closing the card brings it back (panelChanged). A reader who has zoomed in keeps the view
      if (A.sheet.isPhone() && A.panel.isOpen() && A.stage.active() === 'landscape' && cam.k <= A.stage.openCam().k * 1.06) {
        const L = A.stage.svg('landscape').getBBox(), k = Math.min(cam.k, (r.bottom - r.top - 62) / L.height), size = r.size;
        go({ cx: (b.units.x + b.units.width / 2) * 0.25 + (L.x + L.width / 2) * 0.75, cy: L.y + L.height / 2 - ((r.top + r.bottom) / 2 - size.h / 2) / k, k });
        lifted = true;
        return;
      }
      const inside = b.x > r.left + pad && b.x + b.w < r.right - pad && b.y > r.top + pad && b.y + b.h < r.bottom - pad;
      // a whole card covers a third of the map: the parts the arrows lead to come out from under it too, if they and the
      // selection fit beside it without zooming out much
      const whole = !A.sheet.isPhone() && A.panel.isOpen() && !A.panel.isCompact() && state.lines && oid === state.selected;
      const ends = whole ? A.overlay.partners() : [];
      if (ends.length) {
        const x0 = Math.min(b.units.x, ...ends.map((p) => p[0])), y0 = Math.min(b.units.y, ...ends.map((p) => p[1]));
        const x1 = Math.max(b.units.x + b.units.width, ...ends.map((p) => p[0])), y1 = Math.max(b.units.y + b.units.height, ...ends.map((p) => p[1]));
        const edge = 64, at = ends.map(([x, y]) => A.camera.toScreen(x, y));
        const clear = at.every(([x, y]) => x > r.left + edge && x < r.right - 30 && y > r.top + 10 && y < r.bottom - 20);
        if (inside && clear) { settle(null); return; }
        const least = Math.max(A.camera.limits().minK, cam.k * 0.78), u = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, t = view(u, edge, least);
        if (u.width * t.k <= r.right - r.left - edge && u.height * t.k <= r.bottom - r.top - 40) { go(t); return; }
      }
      if (inside) { settle(null); return; }
      go(view(b.units, pad, 0));
    };
    // on phones, wait for the sheet to rise first
    if (A.sheet.isPhone()) setTimeout(run, 320); else requestAnimationFrame(run);
  }

  /* The nearest name in the direction of an arrow key, favouring ones straight ahead */
  function nearestLabel(from, key) {
    const a = from.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
    let best = null, bestScore = Infinity;
    A.$$('#labels .lbl').forEach((el) => {
      if (el === from || el.style.transform === '') return;
      const r = el.getBoundingClientRect(), dx = r.left + r.width / 2 - ax, dy = r.top + r.height / 2 - ay;
      const along = dx * d[0] + dy * d[1];
      if (along <= 4) return;
      const across = Math.abs(dx * d[1] - dy * d[0]);
      const score = along + across * 2.2;
      if (score < bestScore) { bestScore = score; best = el; }
    });
    return best;
  }

  /* ---------- the back button: up one level. Pressed again while the map is still moving, it remembers how far up the
     reader wants to go and gets there at once, so a quick run of presses from a pop-up reaches the landscape fast. */
  let backTo = null;
  function backButton() {
    const b = document.getElementById('btn-back'), p = state.path;
    b.hidden = p.length < 2;
    if (p.length > 1) b.setAttribute('aria-label', 'Back to ' + s0name(p[p.length - 2]));
  }
  app.back = async function () {
    const from = backTo || app.current(), i = state.path.indexOf(from);
    if (i <= 0) return;
    const queued = !!backTo;
    backTo = state.path[i - 1];
    if (queued || A.stage.busy()) return;            // already on the way up: the running loop picks up the new target
    let quick = false;
    while (backTo && backTo !== app.current()) {
      const t = backTo;
      await app.go(t, { quick });
      if (backTo !== t) quick = true;                 // more presses came in meanwhile: no more glides
      else break;
    }
    backTo = null;
  };

  /* ---------- the scene note: where a district scene simplifies reality. A caption under the map on desktop, so it
     never covers the art; on phones the district's card carries it, since the page under the map is behind the sheet. */
  function sceneNote() {
    const text = (A.D.strings.sceneNotes || {})[app.current()];
    document.getElementById('scene-note-text').textContent = text || '';
    document.getElementById('scene-note').hidden = !text;
  }
  app.sceneNote = () => (A.D.strings.sceneNotes || {})[app.current()] || null;

  /* Info cards on or off. Off, the card goes and the selection stays; on again, the selection gets its card back */
  app.setCards = function (on) {
    document.getElementById('btn-cards').setAttribute('aria-pressed', String(on));
    A.panel.setCards(on);
    // on phones the map had moved up to make room for the card: back to the middle, unless the reader has zoomed in
    const whole = A.stage.openCam();
    if (!on && A.sheet.isPhone() && A.camera.get().k <= whole.k * 1.05) A.camera.fly(whole, 380);
    if (on && state.selected) { chooseSide(state.selected); A.panel.open(viewFor(state.selected)); keepInView(state.selected); }
  };
  app.linesOn = () => state.lines;
  app.setLines = function (on) {
    state.lines = on;
    document.getElementById('btn-lines').setAttribute('aria-pressed', String(on));
    A.overlay.setLinesOn(on);
  };

  /* ---------- the row of buttons and the zoom buttons */
  function controls() {
    document.getElementById('btn-cards').addEventListener('click', () => app.setCards(!A.panel.cardsOn()));
    const lines = document.getElementById('btn-lines');
    lines.addEventListener('click', () => {
      app.setLines(!state.lines);
    });
    const about = document.getElementById('btn-about');
    about.addEventListener('click', () => A.intro.open(about));
    // the card's x hides the card; what is selected, and its lines, stay (empty ground or Esc clears them)
    document.getElementById('panel-close').addEventListener('click', (e) => { e.stopPropagation(); A.panel.close(); });
    document.getElementById('btn-reset').addEventListener('click', (e) => { e.stopPropagation(); A.camera.fly(A.stage.openCam(), 420); });
    document.getElementById('btn-back').addEventListener('click', (e) => { e.stopPropagation(); app.back(); });
    // full screen (the F key): the map and its card fill the screen, in desktop browsers that allow it
    document.addEventListener('fullscreenchange', () => document.body.classList.toggle('is-full', !!document.fullscreenElement));

    const centre = () => { const s = A.camera.size(); return [s.w / 2, s.h / 2]; };
    // (no zoom buttons: wheel, pinch and the plus and minus keys zoom; a double-click goes inside things)
  }

  function onKey(e) {
    if (A.intro.isOpen() || A.steps.isOpen()) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName);
    if (e.key === '/' && !typing) { e.preventDefault(); A.search.open(); return; }
    if ((e.key === 'f' || e.key === 'F') && !typing && !e.metaKey && !e.ctrlKey && document.fullscreenEnabled) { app.fullScreen(); return; }
    const arrows = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
    if (arrows.includes(e.key) && document.activeElement && document.activeElement.classList.contains('lbl')) {
      e.preventDefault();
      const next = nearestLabel(document.activeElement, e.key);
      if (next) next.focus();
      return;
    }
    const inStage = document.getElementById('stage').contains(document.activeElement) || document.activeElement === document.body;
    if (inStage && !typing && arrows.includes(e.key)) {
      e.preventDefault();
      const c = A.camera.get(), step = 90 / c.k;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      A.camera.fly({ cx: c.cx + d[0], cy: c.cy + d[1], k: c.k }, 160);
      return;
    }
    if (inStage && (e.key === '+' || e.key === '=')) { A.camera.zoomAt(...[A.camera.size().w / 2, A.camera.size().h / 2], 1.4, true); return; }
    if (inStage && (e.key === '-' || e.key === '_')) { A.camera.zoomAt(...[A.camera.size().w / 2, A.camera.size().h / 2], 1 / 1.4, true); return; }
    if (inStage && e.key === '0') { app.fitView(); return; }            // 0: the whole scene again, however far it was dragged
    if (e.key !== 'Escape' || typing) return;
    // Esc closes the card and deselects; pressed again it steps out a level
    if (A.follow.isActive()) A.follow.exit();
    else if (state.selected || (A.panel.isOpen() && A.panel.current().type !== 'home')) app.closePanel();
    else if (state.path.length > 1) app.back();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', app.start);
  else app.start();
})();
