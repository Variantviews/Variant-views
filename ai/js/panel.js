/* AI trade page: the side panel (bottom sheet on phones).
   Always in the same order: explanation, company tiles, then the Relationships list.
   A view is a small object such as {type: 'layer', id: 20, obj: 'des-ai-chips'}; the panel keeps a stack of them,
   so a company profile or relationship card opened from a view has a back arrow to it. */
(function () {
  'use strict';
  const A = window.AIT;
  const h = A.h;
  const P = (A.panel = {});
  let motion = 'swap';      // how the next card arrives: fwd (deeper), back (returning) or swap (something new)
  /* Clicking anything on the map opens its whole card. Two kinds start small, as just a name, with an arrow to open
     them out: a district's own card while the reader is inside it, and every card during Follow a chip, whose own card
     has the words. A card kept open while going inside folds down to its name (P.fold), so the scene is seen whole. Nothing about the size is remembered. (setMode('full') exists for the browser tests.) */
  let mode = 'compact';
  let forceFull = false;
  /* A company's size: pointing at it (or a tap) says what the word means */
  function sizeTag(c) {
    const range = (A.D.strings.sizes || {})[c.size], more = c.listing === 'Public' ? 'Market value' : 'Latest known valuation, or an estimate';
    const b = h('button', { type: 'button', class: 'tag p-size' }, h('span', { class: 'vh' }, 'Size: '), c.size, range ? h('span', { class: 'vh' }, ', ' + range + '. ' + more) : null);
    return range ? A.gloss.explain(b, c.size, range, more) : b;
  }
  const startsSmall = (view) => (A.follow && A.follow.isActive()) || (view.type === 'district' && A.stage.active() !== 'landscape');
  let stack = [];
  let body, onChange;

  P.init = function (opts) {
    body = document.getElementById('panel-body');
    onChange = opts.onChange || function () {};
    body.addEventListener('click', (e) => { if (P.isCompact() && e.target.closest('.p-head')) P.toggleSize(); });
    document.getElementById('panel-expand').addEventListener('click', (e) => { e.stopPropagation(); P.toggleSize(); });
  };
  let open = false;
  P.current = () => stack[stack.length - 1] || { type: 'home' };
  P.isOpen = () => open;
  /* The Info cards button: while it is off nothing opens a card; what is selected still lights up on the map */
  let cards = true;
  P.cardsOn = () => cards;
  P.setCards = function (on) { cards = on; if (!on && open) P.close(); };
  P.open = function (view, opts) {
    if (!cards) return;
    forceFull = !!(opts && opts.full) || !startsSmall(view);
    motion = 'swap'; stack = [view]; show(); render(); };
  P.isCompact = () => mode === 'compact' && !forceFull && !document.body.classList.contains('is-list');
  P.setMode = function (m) { mode = m; forceFull = false; applyMode(); };
  /* the expand button, or a click on the small card's name: this card only */
  /* Fold a whole card down to its name */
  P.fold = () => { if (P.isOpen() && !P.isCompact()) P.toggleSize(); };
  P.toggleSize = function () {
    forceFull = P.isCompact();
    applyMode();
    onChange(P.current(), lastTitle, true);
  };
  function applyMode() {
    const panel = document.getElementById('panel'), compact = P.isCompact();
    panel.classList.toggle('is-compact', compact);
    document.querySelector('.ait-body').classList.toggle('card-compact', compact);
    const b = document.getElementById('panel-expand');
    if (b) { b.setAttribute('aria-expanded', String(!compact)); b.setAttribute('aria-label', compact ? 'Show the whole card' : 'Show just the name'); }
    // a name too long for the chip shows in full on hover
    requestAnimationFrame(() => {
      const t = document.querySelector('#panel-body .p-title');
      if (t) { if (P.isCompact() && t.scrollWidth > t.clientWidth + 1) t.title = t.textContent; else t.removeAttribute('title'); }
    });
  }
  let lastTitle = '';
  P.push = function (view, opts) {
    if (!cards) return;
    // a step deeper opens whole; an arrow clicked on the map (fromMap) opens like anything else there
    forceFull = !(opts && opts.fromMap) || !startsSmall(view);
    if (stack.length) stack[stack.length - 1].scroll = body.scrollTop;      // remembered for the back arrow
    motion = 'fwd'; stack.push(view); show(); render(true); };
  P.back = function () {
    motion = 'back'; if (stack.length > 1) { stack.pop(); render(true); } };
  P.home = function () { P.close(); };            // nothing selected on the landscape: no card (the introduction is under About)
  P.refresh = () => render();
  /* During a journey of several steps the card dims and says where the map is going; the new card arrives at the end */
  P.travelling = function (place) {
    const panel = document.getElementById('panel');
    panel.classList.toggle('is-travelling', !!place);
    if (place) panel.dataset.going = 'Going to ' + place + '\u2026'; else delete panel.dataset.going;
  };
  /* Closed: on desktop the map takes the panel's width, on phones the sheet slides away. Selecting anything opens it. */
  P.close = function () {
    open = false;
    stack = [];
    document.body.classList.add('is-panel-closed');
    onChange({ type: 'closed' }, '');
  };
  function show() {
    if (open) return;
    open = true;
    document.body.classList.remove('is-panel-closed');
  }

  function render(moveFocus) {
    const v = P.current(), dir = motion;
    body.replaceChildren();
    const fn = VIEWS[v.type];
    if (!fn) { P.close(); return; }
    const out = fn(v);
    body.classList.remove('p-in-fwd', 'p-in-back', 'p-in-swap');
    void body.offsetWidth;
    body.classList.add('p-in-' + motion);
    motion = 'swap';
    lastTitle = out.title || '';
    applyMode();
    requestAnimationFrame(() => { body.scrollTop = dir === 'back' ? (v.scroll || 0) : 0; });
    A.overlay.emphasise && A.overlay.emphasise(null);
    // a slim bar that appears once the title has scrolled away, keeping the title and the way back in view
    const bar = h('div', { class: 'p-bar', 'aria-hidden': 'true' },
      stack.length > 1 ? h('button', { type: 'button', class: 'p-bar-back', tabindex: '-1', onclick: P.back }, A.icon('back')) : null,
      h('span', { class: 'p-bar-title' }, out.title || ''));
    body.appendChild(bar);
    if (stack.length > 1) body.appendChild(backButton(stack[stack.length - 2]));
    A.append(body, out.nodes);
    // glossary terms in company cards, layer and area descriptions and relationship cards: first appearance only
    if (A.gloss) { A.gloss.hide(); if (A.gloss.applies(v.type)) A.gloss.mark(body); }
    const t = body.querySelector('.p-title');
    if (t && 'IntersectionObserver' in window) {
      if (P._io) P._io.disconnect();
      P._io = new IntersectionObserver(([en]) => bar.classList.toggle('is-on', !en.isIntersecting), { root: body, threshold: 0 });
      P._io.observe(t);
    }
    body.scrollTop = 0;
    onChange(v, out.title || '');
    if (moveFocus) {
      const t = body.querySelector('.p-title');
      if (t) { t.setAttribute('tabindex', '-1'); t.focus({ preventScroll: true }); }
    }
  }

  function backButton(prev) {
    return h('button', { type: 'button', class: 'p-back', onclick: P.back }, A.icon('back'), 'Back to ' + titleOf(prev));
  }
  function titleOf(v) {
    const D = A.D;
    switch (v.type) {
      case 'district': return D.district(v.id).name;
      case 'group': return D.group(v.id).name;
      case 'layer': return D.layer(v.id).name;
      case 'object': return D.obj(v.id).label;
      case 'company': return D.company(v.id).name;
      case 'line': case 'link': return 'the relationship';
      case 'exits': return 'the links to ' + v.place;
      default: return 'the start';
    }
  }

  /* ---------- building blocks */
  function head(kicker, title, district, sub) {
    return h('header', { class: 'p-head', dataset: district ? { d: district } : null },
      kicker ? h('p', { class: 'p-kicker' }, kicker) : null,
      h('h2', { class: 'p-title' }, title),
      sub || null);
  }
  function para(text, cls) { return h('div', { class: cls || 'p-text' }, h('p', null, text)); }
  /* A card's closing "Example:" line reads better as its own short paragraph */
  function cardText(text) {
    const m = text.match(/^(.*?)\s*(Examples?:\s.*)$/);
    return m ? h('div', { class: 'p-text' }, h('p', null, m[1]), h('p', { class: 'p-example' }, m[2])) : para(text);
  }
  function note(text) {
    return text ? h('div', { class: 'p-note' }, h('b', null, 'How it really works'), h('p', null, text)) : null;
  }
  function section(title, kids, extraClass) {
    return h('section', { class: 'p-section' + (extraClass ? ' ' + extraClass : '') }, h('h3', null, title), kids);
  }
  function sceneName(sid) { const s = A.D.scene(sid); return s ? s.name : ''; }

  /* Company tiles: ranked companies first (up to five), then the rest alphabetically after "See all companies" */
  function tiles(layerId, lit) {
    const all = A.D.companiesOf(layerId);
    const L = A.D.layer(layerId);
    const first = Math.min(Math.max(L.ranked, 1), 5);
    const grid = h('div', { class: 'tiles' });
    const add = (row) => {
      const c = row.company;
      grid.appendChild(h('button', {
        type: 'button', class: 'co-tile' + (c.id === lit ? ' is-lit' : ''), dataset: { d: L.district },
        onclick: () => P.push({ type: 'company', id: c.id, layer: L.id }),
      },
      h('span', { class: 'co-name' }, c.name),
      h('span', { class: 'co-meta' }, c.country, c.private ? h('span', { class: 'tag' }, 'Private') : null)));
    };
    const showAll = all.length <= first || all.slice(first).some((r) => r.company.id === lit);
    all.slice(0, showAll ? all.length : first).forEach(add);
    const wrap = h('div', null, grid);
    if (!showAll) {
      const more = h('button', { type: 'button', class: 'p-go secondary p-more', onclick: () => {
        all.slice(first).forEach(add);
        more.remove();
      } }, 'See all companies');
      wrap.appendChild(more);
    }
    return section('Companies', wrap);
  }

  /* Relationships: one entry per line or link, read along its arrow, grouped by direction */
  function relList(entries, opts) {
    if (!entries.length) return section('Relationships', h('p', { class: 'p-empty' }, 'No relationships are shown for this.'));
    const ordered = opts && opts.ordered;
    const out = entries.filter((e) => e.dir === 'out');
    const inn = entries.filter((e) => e.dir === 'in');
    // a long list shows six, then the rest on request
    const list = (items) => {
      const ul = h('ul', { class: 'rel' }, items.slice(0, 6).map(row));
      if (items.length <= 6) return ul;
      const more = h('button', { type: 'button', class: 'p-go secondary p-more', onclick: () => { items.slice(6).forEach((e) => ul.appendChild(row(e))); more.remove(); } }, 'Show all');
      return h('div', null, ul, more);
    };
    const row = (e) => h('li', { dataset: { d: e.whereD || null, line: e.open.type === 'line' ? e.open.id : null, link: e.open.type === 'link' ? String(e.open.id) : null },
      onpointerenter: (ev) => { if (ev.pointerType === 'mouse') A.overlay.emphasise(e.open.type === 'line' ? { line: e.open.id } : { link: e.open.id }); },
      onpointerleave: () => A.overlay.emphasise(null) },
      h('button', { type: 'button', onclick: () => P.push(e.open) },
        h('span', { class: 'rel-dir', 'aria-hidden': 'true' }, e.dir === 'out' ? '→' : '←'),
        h('span', { class: 'rel-main' },
          h('span', { class: 'rel-name' }, e.name),
          h('span', { class: 'rel-label' }, e.label)),
        e.where ? h('span', { class: 'rel-where', dataset: { d: e.whereD } }, e.where) : null));
    // an arrow's card keeps its own order, one list (each row still shows its direction)
    if (ordered) return section('Relationships', list(entries));
    return section('Relationships', [
      out.length ? h('h4', null, 'Goes to') : null, out.length ? list(out) : null,
      inn.length ? h('h4', null, 'Comes from') : null, inn.length ? list(inn) : null,
    ]);
  }
  function lineEntries(oid) {
    return A.D.linesAt(oid).filter((l) => l.kind === 'interaction').map((l) => {
      const out = l.from === oid;
      return { dir: out ? 'out' : 'in', name: A.D.endName(out ? l.to : l.from), label: l.label, open: { type: 'line', id: l.id } };
    });
  }
  /* An area's own arrows standing for trade between layers (each listed as its connection), so its card lists every
     arrow touching it, drawn or not; deduped against entries already listed */
  function layerLineEntries(oid) {
    return A.D.linesAt(oid).filter((l) => l.kind === 'layer' && l.link != null).map((l) => {
      const out = l.from === oid;
      return { dir: out ? 'out' : 'in', name: A.D.endName(out ? l.to : l.from), label: l.label, open: { type: 'link', id: l.link } };
    });
  }
  function dedupe(entries) {
    const seen = new Set();
    return entries.filter((e) => { const k = e.open.type + ':' + e.open.id + ':' + e.dir; if (seen.has(k)) return false; seen.add(k); return true; });
  }
  function linkEntries(layerId, hereDistrict) {
    const D = A.D, ls = D.linksOf(layerId);
    const entry = (l, dir) => {
      const other = dir === 'out' ? l.to : l.from;
      const od = D.districtOfLayer(other);
      return {
        dir, name: D.layerName(other), label: l.label, open: { type: 'link', id: l.id, from: layerId },
        where: od !== hereDistrict ? D.district(od).name : null, whereD: od,
      };
    };
    return ls.out.map((l) => entry(l, 'out')).concat(ls.in.map((l) => entry(l, 'in')));
  }

  /* The special features that belong in a district's card: "Who owns this building?" for Data centres anywhere,
     the two power routes for Power once inside its scene, where the routes can be drawn */
  function features(districtId) {
    const all = A.D.strings.features || {};
    return Object.entries(all).filter(([fid, f]) => f.district === districtId && (fid !== 'routes' || A.app.current() === f.scene))
      .map(([fid, f]) => {
        const cur = A.app.featureChoice(fid);
        const opts = h('div', { class: 'p-feat-opts', role: 'group', 'aria-label': f.title, dataset: { d: districtId } },
          f.options.map((o) => h('button', {
            type: 'button', class: 'p-feat-opt', 'aria-pressed': String(cur === o.key),
            onclick: () => A.app.chooseFeature(fid, cur === o.key && fid === 'routes' ? null : o.key),
          }, o.short)));
        const o = f.options.find((x) => x.key === cur);
        const body = o
          ? h('div', { class: 'p-feat-body' },
            h('p', { class: 'p-feat-name' }, o.name),
            cardText(o.text),
            o.layers ? h('div', { class: 'chips' }, o.layers.map((n) => h('button', {
              type: 'button', class: 'p-chip', dataset: { d: A.D.layer(n).district }, onclick: () => P.push({ type: 'layer', id: n }),
            }, A.D.layer(n).name))) : null)
          : h('p', { class: 'p-empty' }, 'Pick a route to see it on the map.');
        return section(f.title, [opts, body], 'p-feature');
      });
  }

  /* For a part inside an area: a link to the area's card */
  function partOf(oid) {
    const o = oid && A.D.obj(oid);
    const g = o && o.inGroup ? A.D.group(o.inGroup) : null;
    if (!g) return null;
    return h('p', { class: 'p-partof' }, 'Part of ',
      h('button', { type: 'button', class: 'p-link', onclick: () => A.app.select(g.object, { from: 'panel' }) }, g.name));
  }

  /* The way to the place an arrow points at */
  function goToPlace(toward) {
    const d = toward && A.D.district(toward);
    if (!d) return null;
    const go = d.scene ? () => A.app.go(d.scene) : () => A.app.select('land-' + d.id, { from: 'panel' });
    return h('div', { class: 'p-actions' }, h('button', { type: 'button', class: 'p-go', onclick: go }, 'Go to ' + d.name, A.icon('enter')));
  }

  function openAction(oid) {
    const o = A.D.obj(oid);
    if (!o || !o.opens || A.app.current() === o.opens) return null;       // (already inside)
    const s = A.D.scene(o.opens);
    const label = s.kind === 'popup' ? 'Look inside' : 'Open ' + s.name.replace(/^The /, 'the ');
    return h('div', { class: 'p-actions' },
      h('button', { type: 'button', class: 'p-go', onclick: () => A.app.go(o.opens, oid) }, label, A.icon('enter')));
  }

  /* ---------- the views */
  const VIEWS = {

    district(v) {
      const D = A.D, d = D.district(v.id);
      const told = (d.toldHere || []).map((n) => {
        const L = D.layer(n);
        return h('button', { type: 'button', class: 'p-chip', dataset: { d: d.id }, onclick: () => P.push({ type: 'layer', id: n }) }, L.name);
      });
      return {
        title: d.name,
        nodes: [
          head('District', d.name, d.id),
          para(d.description),
          note(d.note),
          d.scene && A.app.current() === d.scene && A.app.sceneNote()
            ? h('div', { class: 'p-note p-scene-note' }, h('b', null, 'About this scene'), h('p', null, A.app.sceneNote())) : null,
          d.scene && A.app.current() !== d.scene ? h('div', { class: 'p-actions' },
            h('button', { type: 'button', class: 'p-go', onclick: () => A.app.go(d.scene, 'land-' + d.id) }, 'Go inside', A.icon('enter'))) : null,
          ...features(d.id),
          told.length ? section('Also told here', h('div', { class: 'chips' }, told)) : null,
          relList(lineEntries('land-' + d.id)),
        ],
      };
    },

    group(v) {
      const D = A.D, g = D.group(v.id);
      const layers = g.layers.map((n) => h('button', {
        type: 'button', class: 'p-chip', dataset: { d: D.layer(n).district }, onclick: () => P.push({ type: 'layer', id: n }),
      }, D.layer(n).name));
      return {
        title: g.name,
        nodes: [
          head(sceneName(D.obj(g.object).scene), g.name, g.district),
          para(g.description),
          note(g.note),
          section('Layers in this group', h('div', { class: 'chips' }, layers)),
          relList(dedupe(lineEntries(g.object).concat(layerLineEntries(g.object)))),
        ],
      };
    },

    layer(v) {
      const D = A.D, L = D.layer(v.id);
      const o = v.obj ? D.obj(v.obj) : null;
      const here = o ? D.districtOfObject(v.obj) : L.district;
      const g = o && o.kind === 'group' ? D.groupByObject.get(v.obj) : null;
      return {
        title: L.name,
        nodes: [
          head(o ? sceneName(o.scene) : D.district(L.district).name, L.name, L.district, h('p', { class: 'p-sub' }, L.stage)),
          partOf(v.obj),
          para(L.description),
          g ? note(g.note) : null,
          v.obj ? openAction(v.obj) : null,
          tiles(L.id, v.lit),
          relList((v.obj ? lineEntries(v.obj) : []).concat(linkEntries(L.id, here))),
        ],
      };
    },

    object(v) {
      const D = A.D, o = D.obj(v.id), t = o.then;
      const nodes = [head(sceneName(o.scene), o.label, D.districtOfObject(v.id)), partOf(v.id), h('p', { class: 'p-own' }, o.ownLine), openAction(v.id)];
      let entries = lineEntries(v.id);
      if (t.type === 'layer') {
        const L = D.layer(t.id);
        nodes.push(h('h3', { class: 'p-then' }, L.name), para(L.description), tiles(L.id, v.lit));
        entries = entries.concat(linkEntries(L.id, D.districtOfObject(v.id)));
      } else if (t.type === 'group') {
        const g = D.group(t.id);
        nodes.push(h('h3', { class: 'p-then' }, g.name), para(g.description), note(g.note),
          section('Layers in this group', h('div', { class: 'chips' }, g.layers.map((n) => h('button', {
            type: 'button', class: 'p-chip', dataset: { d: D.layer(n).district }, onclick: () => P.push({ type: 'layer', id: n }),
          }, D.layer(n).name)))));
        if (g.object !== v.id) entries = entries.concat(lineEntries(g.object), layerLineEntries(g.object));
        entries = dedupe(entries.concat(layerLineEntries(v.id)));
      } else if (t.type === 'district') {
        const d = D.district(t.id);
        nodes.push(h('h3', { class: 'p-then' }, d.name), para(d.description));
      }
      nodes.push(relList(entries));
      return { title: o.label, nodes };
    },

    company(v) {
      const D = A.D, c = D.company(v.id);
      // the country, then two tags in the same style: the listing ("Public · NVDA · Nasdaq", or "Private") and the size band
      const listing = c.listing === 'Public' ? ['Public', c.ticker, c.exchange].filter(Boolean).join(' \u00b7 ') : 'Private';
      const sub = h('p', { class: 'p-sub' }, c.country, h('span', { class: 'tag p-listing' }, listing),
        c.size ? sizeTag(c) : null);
      const others = c.layers.filter((e) => e.layer !== v.layer);
      const here = c.layers.find((e) => e.layer === v.layer);
      return {
        title: c.name,
        nodes: [
          head('Company', c.name, v.layer ? D.layer(v.layer).district : null, sub),
          para([c.what, c.role, c.apart, c.fact].filter(Boolean).join(' ')),
          here && here.note ? h('p', { class: 'p-empty' }, 'In ' + D.layer(v.layer).name + ': ' + here.note) : null,
          others.length ? section('Also appears in', h('div', { class: 'chips' }, others.map((e) => {
            const L = D.layer(e.layer);
            return h('button', { type: 'button', class: 'p-chip', dataset: { d: L.district },
              onclick: () => A.app.showLayer(L.id, c.id) },
            L.name, e.note ? h('small', null, e.note) : null);
          }))) : null,
        ],
      };
    },

    line(v) {
      const D = A.D, l = D.lines.find((x) => x.id === v.id);
      if (l.kind === 'layer') return VIEWS.link({ type: 'link', id: l.link });
      const fromD = D.districtOfObject(l.from);
      const between = (l.between || []).map((id) => {
        const k = D.layerLinks.get(id);
        return h('li', null, h('button', { type: 'button', onclick: () => P.push({ type: 'link', id }) },
          h('span', { class: 'rel-dir', 'aria-hidden': 'true' }, '→'),
          h('span', { class: 'rel-main' },
            h('span', { class: 'rel-name' }, D.layerName(k.from) + ' to ' + D.layerName(k.to)),
            h('span', { class: 'rel-label' }, k.label))));
      });
      return {
        title: D.endName(l.from) + ' → ' + D.endName(l.to),
        nodes: [
          head('Relationship', D.endName(l.from) + ' → ' + D.endName(l.to), fromD),
          h('p', { class: 'p-label', dataset: { d: fromD } }, l.label),
          cardText(l.card),
          between.length ? section('Between the layers', h('ul', { class: 'rel p-between' }, between)) : null,
        ],
      };
    },

    /* The links from one object to a place outside the scene, behind one exit arrow */
    exits(v) {
      const D = A.D, o = D.obj(v.obj);
      const entries = v.items.map((it) => {
        if (it.line) {
          return { dir: it.dir, name: v.place, label: it.label, open: { type: 'line', id: it.line, key: v.key } };
        }
        const k = D.layerLinks.get(it.link), other = it.dir === 'out' ? k.to : k.from;
        return { dir: it.dir, name: D.layerName(other), label: k.label, open: { type: 'link', id: it.link, key: v.key, from: it.dir === 'out' ? k.from : k.to } };
      });
      return {
        title: o.label + ' and ' + v.place,
        // in the arrow's own order (most important first, from the Grouped arrows tab), not split by direction
        nodes: [head('Links outside this scene', o.label + ' and ' + v.place, v.toward || D.districtOfObject(v.obj)),
          goToPlace(v.toward), relList(entries, { ordered: v.items.length > 1 })],
      };
    },

    link(v) {
      const D = A.D, k = D.layerLinks.get(v.id);
      const fromD = D.districtOfLayer(k.from);
      const goes = [k.from, k.to].filter((n) => n !== v.from).map((n) => h('button', {
        type: 'button', class: 'p-go secondary',
        onclick: () => (n === 'users' ? A.app.select('land-users', { from: 'panel' }) : A.app.showLayer(n)),
      }, 'Go to ' + D.layerName(n), A.icon('enter')));
      return {
        title: D.layerName(k.from) + ' → ' + D.layerName(k.to),
        nodes: [
          head('Relationship between layers', D.layerName(k.from) + ' → ' + D.layerName(k.to), fromD),
          h('p', { class: 'p-label', dataset: { d: fromD } }, k.label),
          cardText(k.card),
          h('div', { class: 'p-actions' }, goes),
        ],
      };
    },
  };
})();
