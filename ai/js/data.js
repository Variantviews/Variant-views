/* AI trade page: the data, loaded once and indexed for lookups. */
(function () {
  'use strict';
  const A = window.AIT;
  const D = (A.D = {});

  D.load = async function () {
    const [layers, places, links, companies, strings] = await Promise.all(
      ['layers', 'places', 'links', 'companies', 'strings'].map(A.loadJSON));
    D.strings = strings;
    D.layers = new Map(layers.map((l) => [l.id, l]));
    D.districts = new Map(places.districts.map((d) => [d.id, d]));
    D.districtList = places.districts;
    D.groups = new Map(places.groups.map((g) => [g.id, g]));
    D.objects = places.objects;
    D.endpoints = places.endpoints;
    D.scenes = new Map(places.scenes.map((s) => [s.id, s]));
    D.lines = links.lines;
    D.layerLinks = new Map(links.layerLinks.map((l) => [l.id, l]));
    D.exits = links.exits || {};      // scene -> object -> links whose other end is outside the scene
    D.companies = new Map(companies.map((c) => [c.id, c]));
    D.companyList = companies;

    D.linesByScene = new Map();
    D.lines.forEach((l) => {
      if (!D.linesByScene.has(l.scene)) D.linesByScene.set(l.scene, []);
      D.linesByScene.get(l.scene).push(l);
    });
    D.linksByLayer = new Map();
    links.layerLinks.forEach((l) => {
      [l.from, l.to].forEach((end, i) => {
        if (end === 'users') return;
        if (!D.linksByLayer.has(end)) D.linksByLayer.set(end, { out: [], in: [] });
        D.linksByLayer.get(end)[i === 0 ? 'out' : 'in'].push(l);
      });
    });
    D.groupByObject = new Map(places.groups.map((g) => [g.object, g]));
  };

  D.layer = (n) => D.layers.get(Number(n));
  D.layerName = (n) => (n === 'users' ? D.districts.get('users').name : D.layer(n).name);
  D.obj = (id) => D.objects[id];
  D.scene = (id) => D.scenes.get(id);
  D.district = (id) => D.districts.get(id);
  D.group = (id) => D.groups.get(id);
  D.company = (id) => D.companies.get(id);

  /* The district a scene belongs to (the landscape belongs to none) */
  D.districtOfScene = (sid) => (D.scene(sid) || {}).district || null;
  D.districtOfObject = function (oid) {
    const o = D.obj(oid);
    if (!o) return D.endpoints[oid] ? D.endpoints[oid].district : null;
    return o.kind === 'district' ? o.district : D.districtOfScene(o.scene);
  };

  /* A display name for either end of a line */
  D.endName = function (id) {
    if (D.endpoints[id]) return D.endpoints[id].label;
    const o = D.obj(id);
    if (!o) return id;
    if (o.kind === 'district') return D.district(o.district).name;
    return o.label;
  };

  /* Companies in a layer, in page order (ranked first, then the rest alphabetically) */
  D.companiesOf = function (n) {
    const L = D.layer(n);
    return L.companies.map((cid) => {
      const c = D.company(cid);
      const entry = c.layers.find((e) => e.layer === L.id) || {};
      return { company: c, rank: entry.rank || null, note: entry.note || null };
    });
  };

  D.linksOf = (n) => D.linksByLayer.get(Number(n)) || { out: [], in: [] };

  /* Lines that start or end at an object (drawn on its scene) */
  D.linesAt = function (oid) {
    const o = D.obj(oid) || D.endpoints[oid];
    if (!o) return [];
    return (D.linesByScene.get(o.scene || 'landscape') || []).filter((l) => l.from === oid || l.to === oid);
  };
  /* Where a layer link is drawn as a line, if anywhere: [{scene, line}] */
  D.whereDrawn = function (linkId) {
    return D.lines.filter((l) => l.link === linkId || (l.between || []).includes(linkId)).map((l) => ({ scene: l.scene, line: l }));
  };

  /* What an object's card opens with, cut to its first sentence */
  D.shortText = function (oid) {
    const o = D.obj(oid);
    if (!o) return '';
    let t = o.ownLine;
    if (!t && o.kind === 'district') t = D.district(o.district).description;
    if (!t && o.kind === 'group') { const g = D.group(o.group); t = g.reuseLayer ? D.layer(g.reuseLayer).description : g.description; }
    if (!t && o.layer) t = D.layer(o.layer).description;
    return (t || '').split(/(?<=[.!?])\s+(?=[A-Z])/)[0];
  };
  /* A layer whose card has a name the map does not show (Gas turbines and engines is at Power plants): what the map calls
     its place, else null. Names that share their telling words count as the same (Lithography machines, Lithography) */
  const PLAIN = new Set(['and', 'the', 'of', 'for', 'in', 'on', 'ai', 'server', 'chip', 'chips', 'machine', 'machines', 'equipment']);
  D.placeOf = function (n, oid) {
    const L = D.layer(n), o = L && D.obj(oid || L.home);
    if (!o) return null;
    const words = (t) => (t.toLowerCase().match(/[a-z]+/g) || []).filter((w) => !PLAIN.has(w)).map((w) => w.slice(0, 4));
    const card = words(L.name), tag = words(o.label);
    const same = tag.every((w) => card.includes(w)) || card.every((w) => tag.includes(w));
    return same && o.kind !== 'district' ? null : o.label;
  };
  D.titleOf = function (oid) {
    const o = D.obj(oid);
    if (!o) return '';
    if (o.kind === 'district') return D.district(o.district).name;
    if (o.kind === 'group') { const g = D.group(o.group); return g.reuseLayer ? D.layer(g.reuseLayer).name : g.name; }
    return o.ownLine || !o.layer ? o.label : D.layer(o.layer).name;
  };

  /* The district a layer lives in, for colour and the "in Manufacturing" tags */
  D.districtOfLayer = (n) => (n === 'users' ? 'users' : D.layer(n).district);
})();
