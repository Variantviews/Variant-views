/* AI trade page: core helpers.
   Plain JavaScript, no libraries. Every file adds to one shared object, window.AIT.
   Data and artwork load from inline blocks when the page has been built into one file (the Claude artifact),
   and from the data/ and art/ folders otherwise (GitHub Pages). The same code runs in both. */
(function () {
  'use strict';
  const A = (window.AIT = window.AIT || {});

  /* Build an element: h('p', {class: 'x', onclick: fn}, 'text', child, ...) */
  A.h = function (tag, attrs) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const k in attrs) {
        const v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'html') el.innerHTML = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'dataset') { for (const [dk, dv] of Object.entries(v)) if (dv !== null && dv !== undefined) el.dataset[dk] = dv; }
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (let i = 2; i < arguments.length; i++) A.append(el, arguments[i]);
    return el;
  };
  A.append = function (el, kid) {
    if (kid === null || kid === undefined || kid === false) return;
    if (Array.isArray(kid)) kid.forEach((k) => A.append(el, k));
    else el.appendChild(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  };
  A.$ = (sel, root) => (root || document).querySelector(sel);
  A.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  /* Small icons used by the panel */
  const ICON = {
    back: '<path d="M15 5l-7 7 7 7"/>',
    enter: '<path d="M4 12h12M11 6l6 6-6 6"/>',
    out: '<path d="M7 17L17 7M9 7h8v8"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
  };
  A.icon = function (name) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '2.2');
    s.setAttribute('stroke-linecap', 'round');
    s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = ICON[name] || '';
    return s;
  };

  /* On touch screens the page says tap for click and double-tap for double-click */
  A.touchWords = function (text) {
    if (!window.matchMedia('(hover: none)').matches) return text;
    return text.replace(/Double-click/g, 'Double-tap').replace(/double-click/g, 'double-tap')
      .replace(/\bClick\b/g, 'Tap').replace(/\bclick\b/g, 'tap');
  };

  /* Remembered settings: private to this page in this browser, and optional */
  A.remember = function (key, value) {
    try {
      if (value === undefined) return localStorage.getItem('ait-' + key);
      localStorage.setItem('ait-' + key, value);
    } catch (e) { /* storage may be blocked: the page works without it */ }
    return null;
  };

  /* ---------- Loading */
  A.loadJSON = async function (name) {
    const inline = document.getElementById('data-' + name);
    if (inline) return JSON.parse(inline.textContent);
    const res = await fetch('data/' + name + '.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('Could not load data/' + name + '.json');
    return res.json();
  };

  /* What the address asks for; one that cannot be read (a stray % in it) is taken as it is */
  A.hash = function () {
    const raw = location.hash.slice(1);
    try { return decodeURIComponent(raw); } catch (e) { return raw; }
  };

  const artCache = {};
  /* Returns a fresh <svg> element for a scene. Each file's private IDs (shared symbols such as trees and people)
     get the scene's name in front, so two scenes on the page at once never mix up their symbols. Clickable IDs
     and their points are unique across all files and stay as drawn. */
  async function artText(scene) {
    if (!artCache[scene]) {
      let text;
      const inline = document.getElementById('art-' + scene);   // <script type="image/svg+xml"> in the built page
      if (inline) text = inline.textContent;
      else {
        const res = await fetch('art/' + scene + '.svg');
        if (!res.ok) throw new Error('Could not load art/' + scene + '.svg');
        text = await res.text();
      }
      artCache[scene] = prefixIds(text, scene);
    }
    return artCache[scene];
  }
  /* Fetch scenes ahead, one after the other, once the page has nothing better to do, so that going inside does not wait
     for the network (not for readers who ask their browser to save data) */
  A.fetchAhead = async function (scenes) {
    if (navigator.connection && navigator.connection.saveData) return;
    for (const s of scenes) {
      await new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 2500 }) : setTimeout(r, 400)));
      try { await artText(s); } catch (e) { /* it is fetched again when asked for */ }
    }
  };
  A.loadArt = async function (scene) {
    await artText(scene);
    const doc = new DOMParser().parseFromString(artCache[scene], 'image/svg+xml');
    const svg = doc.documentElement;
    if (svg.nodeName !== 'svg') throw new Error('The ' + scene + ' artwork could not be read');
    return document.importNode(svg, true);
  };

  /* One visible copy of the gradients art.css refers to by ID (g-metal, g-wafer; the same in every file), kept in a
     zero-size SVG at the top of the page so url(#g-metal) always finds a drawable gradient. */
  function sharedDefs(text) {
    let host = document.getElementById('ait-shared-defs');
    if (!host) {
      host = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      host.id = 'ait-shared-defs';
      host.setAttribute('aria-hidden', 'true');
      host.setAttribute('width', '0');
      host.setAttribute('height', '0');
      host.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
      host.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'defs'));
      document.body.insertBefore(host, document.body.firstChild);
    }
    const defs = host.firstChild;
    const re = /<(linearGradient|radialGradient)\b[^>]*\bid="(g-[^"]+)"[\s\S]*?<\/\1>/g;
    let m;
    while ((m = re.exec(text))) {
      if (document.getElementById(m[2])) continue;
      const doc = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg">' + m[0] + '</svg>', 'image/svg+xml');
      defs.appendChild(document.importNode(doc.documentElement.firstElementChild, true));
    }
  }

  function prefixIds(text, scene) {
    // Kept as drawn: clickable IDs and their points, the three layers, and the shared gradients (g-…), which
    // art.css fills shapes with by ID and which are identical in every file.
    // Kept as drawn: clickable IDs and their points, and the three layers. Everything else, the shared gradients (g-…)
    // included, gets the scene's name in front: a hidden scene's copy of a gradient fills nothing, and the browser would
    // pick whichever copy came first. The gradients art.css fills shapes with by ID live once, visible, in sharedDefs.
    const keep = (id) =>
      /-pt$/.test(id) || /-lbl/.test(id) || /-(base|objects|front)$/.test(id) || hotIds.has(id) ||
      id === 'chip-outside' || id === 'chip-assembled';
    sharedDefs(text);
    const hotIds = new Set();
    text.replace(/<g id="([^"]+)" class="hot\b/g, (m, id) => hotIds.add(id));
    const rename = new Set();
    text.replace(/\sid="([^"]+)"/g, (m, id) => { if (!keep(id)) rename.add(id); });
    if (!rename.size) return text;
    const p = scene + '--';
    return text
      .replace(/\sid="([^"]+)"/g, (m, id) => (rename.has(id) ? ' id="' + p + id + '"' : m))
      .replace(/(href)="#([^"]+)"/g, (m, attr, id) => (rename.has(id) ? attr + '="#' + p + id + '"' : m))
      .replace(/url\(#([^)]+)\)/g, (m, id) => (rename.has(id) ? 'url(#' + p + id + ')' : m));
  }

  /* The height of the buttons over the map (page.css, --row) */
  A.rowH = () => (window.matchMedia('(min-width: 1200px)').matches ? 60 : 40);
})();
