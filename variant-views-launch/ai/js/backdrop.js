/* AI trade page: the island seen from another side.
   Power's scene shows its district turned a quarter turn, so the faded island behind it is turned to match. A plain turn
   would lay the buildings on their sides (the island is a drawing, not a model), so this makes a second picture of the
   island: the ground, roads, plots and water turned exactly, and everything that stands on them moved to its new place
   but kept upright, drawn from the back to the front. The island's old front cliff is left out, and a new one runs along
   the side that now faces the reader. Made once, the first time it is needed. */
(function () {
  'use strict';
  const A = window.AIT, NS = 'http://www.w3.org/2000/svg';
  const B = (A.backdrop = {});
  const FLAT = /(^|\s)(hit|plaza-edge|plaza|paving|s-white|grass|grass-lt|road|road-edge|s-dash|water|water-dp|s-water-hi|outline)(\s|$)/;
  const DROP = /(^|\s)(rock1|rock2|rock3|plaza-shadow|cloud|steam|s-bird|s-wire|pt|hit|outline)(\s|$)/;

  /* land: the island's svg. m: the turn, from the island's units to the scene's. own: the district the scene stands for */
  B.make = function (land, m, own) {
    const svg = document.createElementNS(NS, 'svg'), k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
    svg.setAttribute('class', land.getAttribute('class').replace(/\bis-\S+/g, '').trim());
    svg.setAttribute('data-scene', 'turned');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('preserveAspectRatio', land.getAttribute('preserveAspectRatio') || 'xMidYMid meet');
    const ground = document.createElementNS(NS, 'g'), cliff = document.createElementNS(NS, 'g'), up = [];
    ground.setAttribute('transform', `matrix(${m.join(' ')})`);
    const plain = (e) => { const c = e.cloneNode(true); c.removeAttribute('id'); c.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id')); return c; };
    const cls = (e) => e.getAttribute('class') || '';
    // the island's own outline, for the new cliff: the same shape dropped a little at a time
    const base = land.querySelector('#landscape-base'), isle = base.querySelector(':scope > path.grass');
    ['rock3', 'rock2', 'rock1'].forEach((r, i) => { const c = isle.cloneNode(true); c.removeAttribute('id'); c.setAttribute('class', r); c.setAttribute('transform', `translate(0 ${[78, 54, 27][i]}) matrix(${m.join(' ')})`); cliff.appendChild(c); });
    // walk each layer in drawing order: flat things go to the ground; what stands is gathered into buildings, as
    // neighbouring shapes that touch one another
    const walk = (list, colour) => {        // (colour: the class that gives a district its colours)
      let now = null;
      const close = () => { if (now) up.push(now); now = null; };
      for (const e of list) {
        const c = cls(e);
        if (e.tagName === 'defs' || DROP.test(c)) { if (/plaza-shadow/.test(c)) close(); continue; }
        if (e.matches('g[id^="land-"], g.hot')) { close(); if (e.id !== 'land-' + own) walk(e.children, (c.match(/\bd-\w+/) || [''])[0]); continue; }
        let b;
        try { b = e.getBBox(); } catch (err) { continue; }
        const t = e.transform && e.transform.baseVal.consolidate();
        if (t) { const q = t.matrix, xs = [b.x, b.x + b.width], ys = [b.y, b.y + b.height], px = [], py = []; xs.forEach((x) => ys.forEach((y) => { px.push(q.a * x + q.c * y + q.e); py.push(q.b * x + q.d * y + q.f); })); b = { x: Math.min(...px), y: Math.min(...py), width: Math.max(...px) - Math.min(...px), height: Math.max(...py) - Math.min(...py) }; }
        const flat = FLAT.test(c) || (/(^|\s)(tree-dk|glint)(\s|$)/.test(c) && e.tagName !== 'use') || (/s-rim/.test(c) && b.width > 150);
        if (flat && !(now && /water|grass/.test(c) && b.width < 30)) { const f = plain(e); if (colour) f.classList.add(colour); ground.appendChild(f); continue; }
        const alone = e.tagName === 'use';
        const touches = now && !alone && b.x < now.x1 + 3 && b.x + b.width > now.x0 - 3 && b.y < now.y1 + 3 && b.y + b.height > now.y0 - 3;
        if (!touches) { close(); now = { x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height, els: [], colour }; }
        now.els.push(e);
        now.x0 = Math.min(now.x0, b.x); now.y0 = Math.min(now.y0, b.y); now.x1 = Math.max(now.x1, b.x + b.width); now.y1 = Math.max(now.y1, b.y + b.height);
        if (alone) close();
      }
      close();
    };
    ['landscape-base', 'landscape-objects', 'landscape-front'].forEach((id) => { const g = land.querySelector('#' + id); if (g) walk(g.children, ''); });
    // each building stands where the middle of its footprint has moved to
    const s = k * 0.92, standing = document.createElementNS(NS, 'g');
    up.map((u) => {
      const deep = Math.min((u.y1 - u.y0) * 0.45, (u.x1 - u.x0) * 0.35, 60), px = (u.x0 + u.x1) / 2, py = u.y1 - deep / 2;
      return { u, px, py, x: m[0] * px + m[2] * py + m[4], y: m[1] * px + m[3] * py + m[5], foot: (deep / 2) * s };
    }).sort((p, q) => p.y + p.foot - q.y - q.foot).forEach((p) => {
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${s.toFixed(3)}) translate(${(-p.px).toFixed(1)} ${(-p.py).toFixed(1)})`);
      if (p.u.colour) g.setAttribute('class', p.u.colour);
      p.u.els.forEach((e) => g.appendChild(plain(e)));
      standing.appendChild(g);
    });
    svg.append(cliff, ground, standing);
    return svg;
  };
})();
