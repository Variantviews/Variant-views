/* AI trade page: search.
   Finds companies by name, ticker or short name ("Hon Hai", "TSMC", "NVDA"), and by name the sectors (districts) and
   sub-sectors (areas and layers) of the map. The terms of the Glossary are found too, by any of their forms: they show
   their definition and lead to the sub-sector where they matter most (sources/term-places.tsv), if there is one. A
   company's result shows its name and its layers only, never its ticker. Choosing a company moves the view to its layer, lights its
   tile and opens its profile; a company in several layers asks which one first. Arrow keys move through the results,
   Enter chooses, Escape closes. */
(function () {
  'use strict';
  const A = window.AIT;
  const h = A.h;
  const S = (A.search = {});
  let box, input, list, status, btn;
  let results = [], active = -1, chooser = null;

  /* the same normalising as the extractor: lower case, no accents, & as and, punctuation as spaces */
  function norm(s) {
    return s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }

  S.init = function () {
    box = document.getElementById('search-box');
    btn = document.getElementById('btn-search');
    input = h('input', {
      type: 'search', id: 'search-input', class: 'ait-search-input', placeholder: 'Search companies, sectors, sub-sectors, or terms',
      autocomplete: 'off', spellcheck: 'false', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'search-results',
      'aria-autocomplete': 'list', 'aria-label': 'Search companies, sectors, sub-sectors, or terms',
    });
    list = h('ul', { id: 'search-results', class: 'ait-results', role: 'listbox', 'aria-label': 'Results' });
    status = h('p', { class: 'vh', role: 'status', 'aria-live': 'polite' });
    const close = h('button', { type: 'button', class: 'ait-search-close', 'aria-label': 'Close search', onclick: S.close },
      A.icon('close'));
    box.append(h('div', { class: 'ait-search-row' }, input, close), list, status);
    input.addEventListener('input', () => { chooser = null; run(); });
    input.addEventListener('keydown', onKey);
    btn.addEventListener('click', () => (box.hidden ? S.open() : S.close()));
    document.addEventListener('pointerdown', (e) => {
      if (!box.hidden && !box.contains(e.target) && !btn.contains(e.target)) S.close(true);
    });
  };

  S.open = function () {
    box.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    // every search starts from scratch
    input.value = '';
    chooser = null;
    hideList();
    // on phones the keyboard takes half the screen: the box goes to the top, so that the results have the rest
    const top = box.getBoundingClientRect().top - 8;
    if (A.sheet.isPhone() && top > 1) window.scrollBy({ top, behavior: 'instant' });
    input.focus({ preventScroll: true });
  };
  /* quietly: a click elsewhere closes it, and keeps the keyboard where the click went */
  S.close = function (quietly) {
    box.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    hideList();
    if (quietly !== true) btn.focus();
  };
  function hideList() {
    list.replaceChildren();
    results = [];
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  /* ---------- matching */
  function score(aliases, q) {
    let best = 0;
    for (const a of aliases) {
      if (a === q) return 100;
      if (a.startsWith(q)) best = Math.max(best, 80 - Math.min(20, a.length - q.length) / 2);
      else if (q.length >= 2 && (' ' + a).includes(' ' + q)) best = Math.max(best, 60);
      else if (q.length >= 3 && a.includes(q)) best = Math.max(best, 30);
    }
    return best;
  }
  /* singular and plural alike: foundry and foundries, wafer and wafers */
  const root = (s) => s.replace(/(ies|y|es|s)$/, '');
  /* the terms, each with the form that fits what was typed best. A term typed in full comes right after a name typed in
     full; half-typed, it comes after the names */
  let terms = null;
  function findTerms(q) {
    terms = terms || (A.D.strings.glossary || []).map((g) => ({ g, forms: g.forms.map((f) => ({ f, n: norm(f) })) }));
    const out = [];
    for (const { g, forms } of terms) {
      let s = 0, by = '';
      for (const { f, n } of forms) {
        const v = n === q ? 90 : n.startsWith(q) && q.length >= 2 ? 50 - Math.min(5, (n.length - q.length) / 4) : q.length >= 3 && (' ' + n).includes(' ' + q) ? 42 : 0;
        if (v > s) { s = v; by = f; }
      }
      // (the form is shown when it is another word than the term: Flash, also NAND)
      if (s) { const a = root(norm(g.term)), b = root(norm(by)); out.push({ kind: 'term', g, s, by: a.startsWith(b) || b.startsWith(a) ? '' : by }); }
    }
    return out;
  }
  S.find = function (text) {
    const q = norm(text);
    if (!q) return [];
    const found = findTerms(q), termTyped = found.some((r) => r.s === 90);
    const whole = (name, s) => (q.length > 3 && root(norm(name)) === root(q) ? 100 : s);
    // an area of the map that is one layer (Future power, The grid) lends the layer its name
    const areaNames = new Map();
    for (const g of A.D.groups.values()) if (g.reuseLayer) areaNames.set(g.reuseLayer, (areaNames.get(g.reuseLayer) || []).concat(norm(g.name)));
    for (const c of A.D.companyList) {
      let s = score(c.search, q);
      // a product that is also a term (CoWoS, CUDA) shows what it means first, then who makes it
      if (s === 100 && termTyped && norm(c.name) !== q && !(c.ticker || '').toLowerCase().split(/[^a-z0-9]+/).includes(q)) s = 88;
      if (s) found.push({ kind: 'company', c, s });
    }
    for (const L of A.D.layers.values()) {
      const s = whole(L.name, score([norm(L.name), ...(areaNames.get(L.id) || [])], q));
      if (s >= 60) found.push({ kind: 'layer', L, s: s - 5 });
    }
    for (const d of A.D.districtList) {
      const s = whole(d.name, score([norm(d.name)], q));
      if (s >= 60) found.push({ kind: 'district', d, s: s - 4 });
    }
    for (const g of A.D.groups.values()) {
      if (g.reuseLayer) continue;                 // an area that is one layer is found as that layer
      const s = whole(g.name, score([norm(g.name)], q));
      if (s >= 60) found.push({ kind: 'group', g, s: s - 6 });
    }
    const nameOf = (r) => (r.kind === 'term' ? r.g.term : (r.c || r.L || r.d || r.g).name);
    found.sort((a, b) => b.s - a.s || (a.kind === b.kind ? 0 : a.kind === 'company' || b.kind === 'term' ? -1 : 1) || nameOf(a).length - nameOf(b).length);
    return found.slice(0, 8);
  };

  function run() {
    const q = input.value.trim();
    if (!q) { hideList(); status.textContent = ''; return; }
    results = S.find(q);
    active = results.length ? 0 : -1;
    draw();
    status.textContent = results.length ? results.length + (results.length === 1 ? ' result' : ' results') : 'No matches';
  }
  /* the name with the typed text marked, where it appears as typed */
  function marked(name) {
    const q = input.value.trim();
    const i = q ? name.toLowerCase().indexOf(q.toLowerCase()) : -1;
    if (i < 0) return [name];
    return [name.slice(0, i), h('mark', null, name.slice(i, i + q.length)), name.slice(i + q.length)];
  }
  /* where a layer is, with what the map calls the place when that is not the layer's own name */
  function whereIs(L) { const at = A.D.placeOf(L.id); return 'In ' + A.D.district(L.district).name + (at && at !== A.D.district(L.district).name ? ', at ' + at : ''); }
  function layerNames(c) { return c.layers.map((e) => A.D.layer(e.layer).name).join(', '); }
  function draw() {
    list.replaceChildren();
    input.setAttribute('aria-expanded', 'true');
    if (chooser) {
      list.appendChild(h('li', { class: 'ait-result-head', role: 'presentation' }, chooser.name + ' appears in several layers. Which one?'));
      chooser.layers.forEach((e, i) => {
        const L = A.D.layer(e.layer);
        list.appendChild(option(i, [h('span', { class: 'r-name' }, L.name), h('span', { class: 'r-sub' }, whereIs(L))],
          () => choose({ kind: 'company', c: chooser }, L.id)));
      });
      results = chooser.layers.map((e) => ({ kind: 'pick', layer: e.layer }));
    } else if (!results.length) {
      list.appendChild(h('li', { class: 'ait-result-none', role: 'presentation' },
        'Nothing matches \u201c' + input.value.trim() + '\u201d. Search finds companies, sectors and sub-sectors by name, and terms such as HBM or EUV.'));
    } else {
      results.forEach((r, i) => {
        const at = r.kind === 'term' && r.g.layer ? A.D.layer(r.g.layer) : null;
        const kids = r.kind === 'term'
          ? [h('span', { class: 'r-name' }, h('span', null, marked(r.g.term)), h('span', { class: 'tag' }, r.by ? 'Term, also ' + r.by : 'Term')),
            h('span', { class: 'r-def' }, r.g.def), at ? h('span', { class: 'r-sub' }, 'Opens ' + at.name) : null].filter(Boolean)
          : r.kind === 'company'
          ? [h('span', { class: 'r-name' }, h('span', null, marked(r.c.name)), r.c.private ? h('span', { class: 'tag' }, 'Private') : null), h('span', { class: 'r-sub' }, layerNames(r.c))]
          : r.kind === 'layer' ? [h('span', { class: 'r-name' }, h('span', null, marked(r.L.name))), h('span', { class: 'r-sub' }, whereIs(r.L))]
          : r.kind === 'district' ? [h('span', { class: 'r-name' }, h('span', null, marked(r.d.name))), h('span', { class: 'r-sub' }, 'Sector')]
          : [h('span', { class: 'r-name' }, h('span', null, marked(r.g.name))), h('span', { class: 'r-sub' }, 'Sub-sector in ' + A.D.district(r.g.district).name)];
        const li = option(i, kids, () => choose(r));
        if (r.kind === 'term' && !at) { li.classList.add('is-plain'); li.setAttribute('aria-disabled', 'true'); }      // only a definition: nothing to open
        list.appendChild(li);
      });
    }
    mark();
  }
  function option(i, kids, onchoose) {
    const li = h('li', { id: 'search-opt-' + i, class: 'ait-result', role: 'option', 'aria-selected': 'false' }, kids);
    li.addEventListener('pointerdown', (e) => e.preventDefault());       // keep focus in the box
    li.addEventListener('click', onchoose);
    li._choose = onchoose;
    return li;
  }
  function mark() {
    const opts = A.$$('.ait-result', list);
    opts.forEach((o, i) => o.setAttribute('aria-selected', String(i === active)));
    if (opts[active]) { input.setAttribute('aria-activedescendant', opts[active].id); opts[active].scrollIntoView({ block: 'nearest' }); }
    else input.removeAttribute('aria-activedescendant');
  }
  function onKey(e) {
    const opts = A.$$('.ait-result', list);
    if (e.key === 'ArrowDown' && opts.length) { e.preventDefault(); active = (active + 1) % opts.length; mark(); }
    else if (e.key === 'ArrowUp' && opts.length) { e.preventDefault(); active = (active - 1 + opts.length) % opts.length; mark(); }
    else if (e.key === 'Enter' && opts[active]) { e.preventDefault(); opts[active]._choose(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (chooser) { chooser = null; run(); } else S.close(); }
  }

  /* ---------- choosing */
  function choose(r, layerId) {
    if (r.kind === 'term') {
      if (r.g.layer) { finish(); A.app.showLayer(r.g.layer); }
      return;
    }
    if (r.kind === 'district' || r.kind === 'group') {
      finish();
      A.app.select(r.kind === 'district' ? 'land-' + r.d.id : r.g.object, { from: 'panel' });
      return;
    }
    if (r.kind === 'layer') {
      finish();
      A.app.showLayer(r.L.id);
      return;
    }
    const c = r.c;
    if (!layerId && c.layers.length > 1) {        // several layers: ask which one first
      chooser = c;
      active = 0;
      draw();
      status.textContent = c.name + ' appears in several layers. Choose one.';
      return;
    }
    finish();
    A.app.showCompany(c.id, layerId || c.layers[0].layer);
  }
  function finish() { chooser = null; S.close(true); }
})();
