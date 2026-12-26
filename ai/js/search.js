/* AI trade page: search.
   Finds companies by name, ticker or short name ("Hon Hai", "TSMC", "NVDA"), and by name the sectors (districts) and
   sub-sectors (areas and layers) of the map. Results show a
   company's name and its layers only, never its ticker. Choosing a company moves the view to its layer, lights its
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
      type: 'search', id: 'search-input', class: 'ait-search-input', placeholder: 'Search companies, sectors, or sub-sectors',
      autocomplete: 'off', spellcheck: 'false', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'search-results',
      'aria-autocomplete': 'list', 'aria-label': 'Search companies, sectors, or sub-sectors',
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
  S.find = function (text) {
    const q = norm(text);
    if (!q) return [];
    const found = [];
    // an area of the map that is one layer (Future power, The grid) lends the layer its name
    const areaNames = new Map();
    for (const g of A.D.groups.values()) if (g.reuseLayer) areaNames.set(g.reuseLayer, (areaNames.get(g.reuseLayer) || []).concat(norm(g.name)));
    for (const c of A.D.companyList) {
      const s = score(c.search, q);
      if (s) found.push({ kind: 'company', c, s });
    }
    for (const L of A.D.layers.values()) {
      const s = score([norm(L.name), ...(areaNames.get(L.id) || [])], q);
      if (s >= 60) found.push({ kind: 'layer', L, s: s - 5 });
    }
    for (const d of A.D.districtList) {
      const s = score([norm(d.name)], q);
      if (s >= 60) found.push({ kind: 'district', d, s: s - 4 });
    }
    for (const g of A.D.groups.values()) {
      if (g.reuseLayer) continue;                 // an area that is one layer is found as that layer
      const s = score([norm(g.name)], q);
      if (s >= 60) found.push({ kind: 'group', g, s: s - 6 });
    }
    const nameOf = (r) => (r.c || r.L || r.d || r.g).name;
    found.sort((a, b) => b.s - a.s || (a.kind === b.kind ? 0 : a.kind === 'company' ? -1 : 1) || nameOf(a).length - nameOf(b).length);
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
        'Nothing matches \u201c' + input.value.trim() + '\u201d. Search works with the names of companies, sectors and sub-sectors, not with other keywords.'));
    } else {
      results.forEach((r, i) => {
        const kids = r.kind === 'company'
          ? [h('span', { class: 'r-name' }, h('span', null, marked(r.c.name)), r.c.private ? h('span', { class: 'tag' }, 'Private') : null), h('span', { class: 'r-sub' }, layerNames(r.c))]
          : r.kind === 'layer' ? [h('span', { class: 'r-name' }, h('span', null, marked(r.L.name))), h('span', { class: 'r-sub' }, whereIs(r.L))]
          : r.kind === 'district' ? [h('span', { class: 'r-name' }, h('span', null, marked(r.d.name))), h('span', { class: 'r-sub' }, 'Sector')]
          : [h('span', { class: 'r-name' }, h('span', null, marked(r.g.name))), h('span', { class: 'r-sub' }, 'Sub-sector in ' + A.D.district(r.g.district).name)];
        list.appendChild(option(i, kids, () => choose(r)));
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
