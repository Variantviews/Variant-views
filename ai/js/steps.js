/* AI trade page: the first steps. On someone's first visit seven short steps show how the map works, each with an arrow
   pointing at the thing itself: click a district, click an arrow, the two switches, going inside, coming back, and About. Those to
   be tried wait for the click; the switches can be tried or passed over with Next; the last says what About holds. Meanwhile the rest of the page is dimmed and
   does not answer. Shown once per browser, and again from About. The words are Intro 1 to 7 in the page text doc. */
(function () {
  'use strict';
  const A = window.AIT;
  const h = A.h;
  const T = (A.steps = {});
  const HOME = 'land-datacentres', FROM = 'land-manufacturing';
  let root = null, card, art, at = 0, busy = false, frame = 0, drawn = '', lastHit = 0, beside = {};

  /* ---------- what each step points at, in window coordinates */
  const rectOf = (el, pad, round) => { if (!el) return null; const r = el.getBoundingClientRect(); return r.width ? { x: r.left - pad, y: r.top - pad, w: r.width + 2 * pad, h: r.height + 2 * pad, round } : null; };
  function district() {
    const v = document.getElementById('viewport').getBoundingClientRect(), b = A.stage.screenBox(HOME);
    return b ? { x: v.left + b.x - 5, y: v.top + b.y - 5, w: b.w + 10, h: b.h + 10, round: 22, soft: 8 } : null;
  }
  const theLine = () => A.D.lines.find((l) => l.scene === 'landscape' && [l.from, l.to].includes(HOME) && [l.from, l.to].includes(FROM));
  function words() {
    const l = theLine();
    return l && [...document.querySelectorAll('#labels .ll')].find((e) => e.textContent.trim() === l.label && e.offsetWidth && !e.classList.contains('is-off'));
  }
  /* near the arrow itself counts as on it, not only its words */
  function onLine(x, y) {
    const w = words();
    if (!w) return false;
    const r = w.getBoundingClientRect(), c = [r.left + r.width / 2, r.top + r.height / 2];
    let best = Infinity, path = null;
    const points = (p) => { const m = p.getScreenCTM(), n = p.getTotalLength(), out = []; if (m) for (let i = 0; i <= 40; i++) { const q = p.getPointAtLength((n * i) / 40); out.push([q.x * m.a + q.y * m.c + m.e, q.x * m.b + q.y * m.d + m.f]); } return out; };
    document.querySelectorAll('#lines path').forEach((p) => { for (const q of points(p)) { const d = Math.hypot(q[0] - c[0], q[1] - c[1]); if (d < best) { best = d; path = p; } } });
    return !!path && best < 40 && points(path).some((q) => Math.hypot(q[0] - x, q[1] - y) < 18);
  }
  const phone = () => A.sheet.isPhone();
  const LIST = [
    { key: '1', target: district, sides: ['left', 'right', 'below', 'above'], act: () => A.app.select(HOME, { from: 'map' }), next: 1 },
    { key: '2', target: () => rectOf(words(), 7, 12), ring: true, near: onLine, sides: ['right', 'below', 'left', 'above'], act: () => A.app.openLine(theLine().id), next: 2, view: true },
    { key: '3', target: () => rectOf(document.getElementById('btn-lines'), 5, phone() ? 12 : 99), ring: true, sides: ['below'], button: 'Next', stay: true, act: () => A.app.setLines(!A.app.linesOn()), view: 'phone' },          // (the card and arrows of step 2 stay, so that switching shows)
    { key: '4', target: () => rectOf(document.getElementById('btn-cards'), 5, phone() ? 12 : 99), ring: true, sides: ['below'], button: 'Next', stay: true, act: () => A.app.setCards(!A.panel.cardsOn()) },
    { key: '5', target: district, sides: ['left', 'right', 'below', 'above'], twice: true, act: goIn, next: 5, before: () => { if (phone()) { A.app.closePanel(); A.app.deselect(); } else clear(); } },          // (phones stay as close as they are)
    { key: '6', target: () => rectOf(document.getElementById('btn-back'), 5, phone() ? 26 : 99), ring: true, sides: ['below'], act: () => A.app.back(), next: 6 },
    { key: '7', target: () => rectOf(document.getElementById('btn-about'), 5, phone() ? 12 : 99), ring: true, sides: ['below'], act: openAbout, button: 'Done', before: clear },
  ];
  function clear() { A.app.closePanel(); A.app.deselect(); if (phone()) A.camera.fly(A.stage.openCam(), 480); else A.app.fitView(); }
  /* (coming out again, the landscape opens as usual, not as close as the steps had it) */
  async function goIn() { await A.stage.enter(HOME); A.stage.forgetView('landscape'); }
  function openAbout() { T.end(); A.intro.open(document.getElementById('btn-about')); }

  /* From the second step on the map is closer to Data centres, with the arrow from Manufacturing below it: a little on
     laptops, far more on phones, where it fills what the cards leave free */
  function closer(key) {
    const v = document.getElementById('viewport').getBoundingClientRect(), size = A.camera.size(), W = window.innerWidth, H = window.innerHeight, small = phone();
    const b = A.stage.screenBox(HOME).units, bar = document.getElementById('btn-lines').getBoundingClientRect().bottom, p = document.getElementById('panel').getBoundingClientRect(), open = A.panel.isOpen(), ch = card.offsetHeight;
    const wide = small ? 0.96 : 1.06, u = { x: b.x + b.width * (1 - wide) / 2, y: b.y - b.height * 0.06, w: b.width * wide, h: b.height * (key === '5' ? 1.12 : small ? 1.4 : 1.5) };
    const r = { l: !small && open && p.left < W / 2 ? p.right + 24 : 10, r: !small && open && p.left >= W / 2 ? p.left - 24 : W - 10, t: bar + 12, b: H - 14 };
    if (!small && key === '2' && r.l > 20) r.r -= 130;           // room for the step's own card on the right
    if (small) { r.t = key === '3' ? bar + 26 + ch + 10 : bar + 26; r.b = (open ? p.top : H - 20) - (key === '3' ? 8 : ch + 20); }
    const whole = A.stage.openCam().k, k = Math.max(whole, Math.min((r.r - r.l) / u.w, (r.b - r.t) / u.h, whole * (small ? 3.4 : 1.45)));
    return { cx: u.x + u.w / 2 - ((r.l + r.r) / 2 - v.left - size.w / 2) / k, cy: u.y + u.h / 2 - ((r.t + r.b) / 2 - v.top - size.h / 2) / k, k };
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ---------- starting and ending */
  T.isOpen = () => !!root;
  T.maybeStart = function () {
    if (A.remember('steps') === 'seen') return;
    setTimeout(() => { if (A.app.current() === 'landscape' && !A.panel.isOpen() && !A.follow.isActive() && !A.intro.isOpen()) T.start(); }, 500);
  };
  const rest = () => [...document.body.children].filter((e) => e !== root && !/^(SCRIPT|STYLE)$/.test(e.tagName));
  T.start = async function () {
    if (root) return;
    if (A.follow.isActive()) await A.follow.exit();
    if (A.app.current() !== 'landscape') await A.app.go('landscape');
    A.app.setLines(true);
    A.app.setCards(true);
    clear();
    root = h('div', { class: 'coach', id: 'coach' });
    art = h('div', { class: 'coach-art', 'aria-hidden': 'true' });
    card = h('div', { class: 'coach-card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'coach-title', tabindex: '-1' });
    root.append(art, card);
    document.body.append(root);
    document.body.classList.add('is-intro');        // on phones the info card opens lower
    rest().forEach((e) => { e.inert = true; });
    // nothing but the step's own thing answers: no scrolling, zooming or dragging, and no shortcuts
    root.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
    root.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    root.addEventListener('click', press);
    document.addEventListener('keydown', keys, true);
    at = 0;
    await show();
    const loop = () => { if (!root) return; draw(); frame = requestAnimationFrame(loop); };
    loop();
  };
  T.end = function () {
    if (!root) return;
    A.remember('steps', 'seen');
    document.body.classList.remove('is-intro');
    cancelAnimationFrame(frame);
    document.removeEventListener('keydown', keys, true);
    rest().forEach((e) => { e.inert = false; });
    root.remove();
    root = null;
    drawn = '';
    A.overlay.forget();                      // the names and arrows find their places afresh, not where the close view had them
    A.app.writeAddress();
  };
  function skip() { T.end(); clear(); document.getElementById('btn-search').focus({ preventScroll: true }); }
  function keys(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); skip(); return; }
    if (!['Tab', 'Enter', ' ', 'Shift'].includes(e.key)) { if (!e.metaKey && !e.ctrlKey) e.stopImmediatePropagation(); }
  }

  /* ---------- a step */
  const settled = () => new Promise((r) => { let n = 0, last = ''; const f = () => { const t = root && LIST[at].target(), k = JSON.stringify(t); n = t && k === last ? n + 1 : 0; last = k; if (!root || n > 6 || performance.now() - from > 1600) r(); else requestAnimationFrame(f); }; const from = performance.now(); f(); });
  async function show() {
    busy = true;
    root.classList.add('is-moving');
    const s = LIST[at];
    if (s.before) s.before();
    write(s);
    if (s.view && (s.view === true || phone())) {
      await wait(phone() ? 420 : 80);               // the info card finds its place first
      if (!root) return;
      const to = closer(s.key);
      A.overlay.settleFor(to);
      await A.camera.fly(to, 650, true);            // (closer than a reader could zoom)

    }
    await settled();
    if (!root) return;
    let t = s.target();
    if (!t && s.key.startsWith('2')) { at = 2; return show(); }        // no room for the arrow's words here: on to the switches
    if (t && (t.y < 4 || t.y + t.h > window.innerHeight - 4)) { window.scrollBy({ top: t.y < 4 ? t.y - 60 : t.y + t.h - window.innerHeight + 60, behavior: 'instant' }); t = s.target(); }
    drawn = '';
    draw();
    root.classList.remove('is-moving');
    card.focus({ preventScroll: true });
    lastHit = 0;
    busy = false;
  }
  function write(s) {
    const S = A.D.strings.firstSteps[s.key], n = parseInt(s.key, 10), touch = A.touchWords;
    card.replaceChildren(...[
      h('p', { class: 'coach-count' }, n + ' of 7'),
      h('h2', { class: 'coach-title', id: 'coach-title' }, touch(S.title)),
      S.text ? h('p', { class: 'coach-text' }, touch(S.text)) : null,
      h('div', { class: 'coach-foot' }, ...[
        at < LIST.length - 1 ? h('button', { type: 'button', class: 'coach-skip', onclick: skip }, 'Skip') : null,
        // (for the keyboard, which cannot reach the map while the rest of the page waits)
        s.act ? h('button', { type: 'button', class: 'coach-do', onclick: go }, n === 5 ? 'Go inside' : n === 6 ? 'Go back' : n === 7 ? 'Open About' : s.stay ? 'Switch' : 'Do it for me') : null,
        s.button ? h('button', { type: 'button', class: 'coach-next', onclick: on }, s.button) : null].filter(Boolean))].filter(Boolean));
  }
  function on() { if (busy) return; if (at === LIST.length - 1) { T.end(); return; } at++; show(); }
  async function go() {
    if (busy) return;
    const s = LIST[at];
    if (s.stay) { s.act(); return; }           // a switch: tried as often as one likes, Next goes on
    busy = true;
    await s.act();
    if (!root || s.next === undefined) return;
    at = s.next;
    show();
  }
  function press(e) {
    if (e.target.closest('.coach-card') || busy) return;
    const s = LIST[at], t = s.target(), x = e.clientX, y = e.clientY;
    const hit = s.act && t && ((x >= t.x && x <= t.x + t.w && y >= t.y && y <= t.y + t.h) || (s.near && s.near(x, y)) || onName(s, x, y));
    if (hit && (!s.twice || performance.now() - lastHit < 600)) { go(); return; }
    if (hit) lastHit = performance.now();
    else if (!s.act || !s.twice || !lastHit) nudge();
  }
  function onName(s, x, y) {
    if (s.target !== district) return false;
    const n = document.querySelector('.lbl[data-id="' + HOME + '"]'), r = n && n.getBoundingClientRect();
    return !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }
  function nudge() { card.classList.remove('is-nudged'); void card.offsetWidth; card.classList.add('is-nudged'); }

  /* ---------- the dimmed page, the card and its arrow. Drawn again only when something has moved */
  function draw() {
    const s = LIST[at], t = s.target();
    if (!t) return;
    const W = window.innerWidth, H = window.innerHeight, cw = card.offsetWidth, ch = card.offsetHeight, key = [W, H, cw, ch, at, ...[t.x, t.y, t.w, t.h].map(Math.round)].join();
    if (key === drawn) return;
    drawn = key;
    const small = W < 560, m = small ? 10 : 16, gap = small ? (s.stay ? 26 : 38) : 70, px = t.x + t.w / 2, py = t.y + t.h / 2;
    // the first side with room, clear of the info card if it can be
    const p = document.getElementById('panel').getBoundingClientRect(), panel = A.panel.isOpen() && p.width ? p : null;
    const put = (side) => {
      let x = side === 'left' ? t.x - gap * 1.3 - cw : side === 'right' ? t.x + t.w + gap * 1.3 : px - cw * 0.35, y = side === 'below' ? t.y + t.h + gap : side === 'above' ? t.y - gap - ch : py - ch * 0.35;
      const x1 = Math.max(m, Math.min(W - cw - m, x)), y1 = Math.max(m, Math.min(H - ch - m, y));
      const off = side === 'left' || side === 'right' ? Math.abs(x - x1) : Math.abs(y - y1);
      const over = panel ? Math.max(0, Math.min(x1 + cw, panel.right) - Math.max(x1, panel.left)) * Math.max(0, Math.min(y1 + ch, panel.bottom) - Math.max(y1, panel.top)) : 0;
      return { side, x: x1, y: y1, cost: off * 1000 + over / 100 };
    };
    let c = s.sides.concat(['below', 'above']).map(put).reduce((a, b) => (b.cost < a.cost - 1 ? b : a));
    if (!phone() && s.key === '2') { const right = put('right'); if (right.cost < 90000) c = right; }           // beside the district, not on it
    if (phone() && s.key === '2' && panel && panel.top - ch - 10 > t.y + t.h + 22) c = { side: 'below', x: (W - cw) / 2, y: panel.top - ch - 10 };       // just above the info card
    // at the switches it stands beside the info card, and stays there while the card comes and goes
    if (s.stay) {
      if (beside.at !== at || beside.w !== W || beside.h !== H) beside = { at, w: W, h: H, x: panel && panel.width < W * 0.8 && panel.left < W / 2 && c.x < panel.right + 16 ? Math.min(W - cw - m, panel.right + 16) : c.x };
      c.x = beside.x;
    }
    card.style.transform = `translate(${Math.round(c.x)}px, ${Math.round(c.y)}px)`;
    // from the card's edge to the thing, bending a little
    const near = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    let a, e, q;
    if (c.side === 'below' || c.side === 'above') {
      const up = c.side === 'below';
      a = [near(px + 40, c.x + 30, c.x + cw - 30), up ? c.y : c.y + ch]; e = [px, up ? t.y + t.h + 7 : t.y - 7]; q = [px + 3, (a[1] + e[1]) / 2 + (up ? 9 : -9)];
    } else {
      const left = c.side === 'left';
      a = [left ? c.x + cw : c.x, near(py + 34, c.y + 26, c.y + ch - 26)]; e = [left ? t.x - 7 : t.x + t.w + 7, py]; q = [(a[0] + e[0]) / 2, py - 2];
    }
    const an = Math.atan2(e[1] - q[1], e[0] - q[0]), L = small ? 13 : 18, tip = (d) => [e[0] - L * Math.cos(an + d), e[1] - L * Math.sin(an + d)].map((v) => v.toFixed(1)).join(' ');
    const d = `M${a.map(Math.round)} Q${q.map(Math.round)} ${e.map(Math.round)}M${tip(0.5)}L${e.map(Math.round)}L${tip(-0.5)}`, w = small ? 4.5 : 6;
    const box = `x="${t.x.toFixed(1)}" y="${t.y.toFixed(1)}" width="${t.w.toFixed(1)}" height="${t.h.toFixed(1)}" rx="${Math.min(t.round, t.h / 2)}"`;
    art.innerHTML = `<svg width="${W}" height="${H}"><defs><filter id="coach-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${t.soft || 0.01}"/></filter><mask id="coach-hole"><rect width="${W}" height="${H}" fill="#fff"/><rect ${box} fill="#000" filter="url(#coach-soft)"/></mask></defs>`
      + `<rect width="${W}" height="${H}" fill="#16202C" opacity="${s.stay ? 0.12 : s.key === '2' ? 0.2 : 0.32}" mask="url(#coach-hole)"/>`
      + (s.ring ? `<rect ${box} fill="none" stroke="#FFFFFF" stroke-width="3"/>` : '')
      + `<g class="coach-arrow" style="--ax:${(-Math.cos(an) * 7).toFixed(1)}px;--ay:${(-Math.sin(an) * 7).toFixed(1)}px" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${d}" stroke="#FFFFFF" stroke-width="${w * 2}"/><path d="${d}" stroke="#16202C" stroke-width="${w}"/></g></svg>`;
  }
})();
