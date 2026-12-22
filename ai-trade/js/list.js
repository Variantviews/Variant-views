/* AI trade page: the List view.
   The map as a plain list, mainly for screen readers and for readers who prefer tapping down a list on a phone:
   districts, then the areas and layers inside each, then each layer's companies. Choosing anything opens the same
   card as on the map, with its Relationships list as the way to see connections. Each row's name opens its card and
   shows what is inside; the arrow beside it only shows or hides what is inside. */
(function () {
  'use strict';
  const A = window.AIT;
  const h = A.h;
  const Li = (A.list = {});
  let root, built = false, uid = 0;

  Li.init = function () { root = document.getElementById('list-view'); };

  Li.build = function () {
    if (built) return;
    built = true;
    const D = A.D;
    const tree = h('ul', { class: 'li-tree' });
    D.districtList.forEach((d) => {
      const kids = [];
      if (d.scene) {
        const inGroups = new Set();
        D.groups.forEach((g) => {
          if (g.district !== d.id) return;
          g.layers.forEach((n) => inGroups.add(n));
          if (g.reuseLayer) kids.push(layerRow(g.reuseLayer, g.name));
          else kids.push(row('group', g.name, { type: 'group', id: g.id }, g.district, g.layers.map((n) => layerRow(n))));
        });
        const rest = d.layers.filter((n) => !inGroups.has(n));
        if (rest.length) kids.push(row('group', 'Also in ' + d.name, null, d.id, rest.map((n) => layerRow(n))));
      }
      tree.appendChild(row('district', d.name, { type: 'district', id: d.id }, d.id, kids));
    });
    root.replaceChildren(
      h('h2', { class: 'li-title', id: 'list-title', tabindex: '-1' }, 'The AI trade as a list'),
      h('p', { class: 'li-intro' }, 'Every district, area, layer and company on the map. Choose one to open its card.'),
      tree);
  };

  function layerRow(n, name) {
    const L = A.D.layer(n);
    const companies = A.D.companiesOf(n).map((r) => h('li', { class: 'li-co' },
      h('button', { type: 'button', class: 'li-co-btn', onclick: () => A.app.openCard({ type: 'company', id: r.company.id, layer: n }) },
        r.company.name, h('span', { class: 'li-co-meta' }, r.company.country), r.company.private ? h('span', { class: 'tag' }, 'Private') : null)));
    const el = row('layer', name || L.name, { type: 'layer', id: n }, L.district, [h('ul', { class: 'li-cos' }, companies)], true);
    el.dataset.layer = n;
    return el;
  }

  /* A row: an arrow that shows or hides what is inside, and the name, which opens the card and shows what is inside */
  function row(kind, name, view, district, kids, flat) {
    const id = 'li-' + (++uid);
    const li = h('li', { class: 'li li-' + kind, dataset: { d: district } });
    const inner = flat ? kids : [h('ul', { class: 'li-sub' }, kids)];
    const toggle = h('button', { type: 'button', class: 'li-toggle', 'aria-expanded': 'false', 'aria-controls': id,
      'aria-label': 'Show what is inside ' + name, onclick: () => set(li, toggle.getAttribute('aria-expanded') !== 'true') },
    A.icon('enter'));
    const open = h('button', { type: 'button', class: 'li-name', onclick: () => { set(li, true); if (view) A.app.openCard(view); } }, name);
    li.append(h('div', { class: 'li-row' }, kids.length ? toggle : h('span', { class: 'li-spacer' }), open),
      h('div', { class: 'li-kids', id, hidden: true }, inner));
    li._toggle = toggle;
    return li;
  }
  function set(li, show) {
    if (!li._toggle) return;
    li._toggle.setAttribute('aria-expanded', String(show));
    li.querySelector(':scope > .li-kids').hidden = !show;
  }

  /* Open the rows down to a layer and bring it into view (from search, a card's "Go to", a profile's chips) */
  Li.reveal = function (n) {
    Li.build();
    const el = root.querySelector('.li-layer[data-layer="' + n + '"]');
    if (!el) return;
    let p = el;
    while (p && p !== root) { if (p.classList && p.classList.contains('li')) set(p, true); p = p.parentElement; }
    set(el, true);
    el.scrollIntoView({ block: 'nearest' });
    root.querySelectorAll('.li-name.is-lit').forEach((x) => x.classList.remove('is-lit'));
    el.querySelector(':scope > .li-row .li-name').classList.add('is-lit');
  };
})();
