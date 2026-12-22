/* AI trade page: the AI chip close-up's layers make room.
   The chip is drawn as four floating layers: 1 the lid on top, 2 the chip and its memory stacks, 3 the interposer,
   4 the substrate. When the reader hovers over or taps a part, every layer above it slides up and every layer below it
   slides down by about 60 units, so the chosen layer has space round it; moving off brings them back. The page moves
   only the layers holding a clickable part (the small assembled chip beside them stays still), animates them itself so
   its labels, lines and glow move with them, and skips the motion when the reader prefers less of it. */
(function () {
  'use strict';
  const A = window.AIT;
  const Ch = (A.chip = {});
  const GAP = 60, MS = 250;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let levels = new Map();      // level number -> its <g>
  let levelOf = new Map();     // clickable id -> level number
  let offset = new Map();      // level number -> current shift in scene units
  let raf = 0;

  Ch.setScene = function (sid, svg) {
    levels = new Map(); levelOf = new Map(); offset = new Map();
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (sid !== 'chip' || !svg) return;
    svg.querySelectorAll('.hot').forEach((g) => {
      const lv = g.closest('[data-level]');
      if (!lv) return;
      const n = +lv.getAttribute('data-level');
      levels.set(n, lv);
      levelOf.set(g.id, n);
      offset.set(n, 0);
    });
  };
  /* How far an element has moved: a clickable id, or one of its points (id-pt, id-lbl) */
  Ch.dy = function (id) {
    if (!levelOf.size || !id) return 0;
    const base = id.replace(/-(pt|lbl)$/, '');
    const n = levelOf.get(base);
    return n ? offset.get(n) || 0 : 0;
  };
  Ch.spread = function (id) {
    if (!levelOf.size) return;
    const at = id ? levelOf.get(id) : null;
    const goal = new Map([...levels.keys()].map((n) => [n, !at ? 0 : n < at ? -GAP : n > at ? GAP : 0]));
    const from = new Map(offset);
    if (raf) cancelAnimationFrame(raf);
    const apply = () => {
      levels.forEach((g, n) => { g.style.transform = `translate(0px, ${offset.get(n).toFixed(2)}px)`; });
      A.overlay.update();
    };
    if (reduced.matches) { goal.forEach((v, n) => offset.set(n, v)); apply(); return; }
    const t0 = performance.now();
    const step = (now) => {
      const u = Math.min(1, (now - t0) / MS), e = 1 - Math.pow(1 - u, 3);
      goal.forEach((v, n) => offset.set(n, from.get(n) + (v - from.get(n)) * e));
      apply();
      raf = u < 1 ? requestAnimationFrame(step) : 0;
    };
    raf = requestAnimationFrame(step);
  };
})();
