/* AI trade page: hover definitions from the Glossary tab.
   In company cards, layer and area descriptions and relationship cards, the first appearance of each glossary term in
   a card gets a dotted underline. Any of a term's listed forms counts, as a whole word, whatever its capitals. The
   underlined word is a button: on desktop resting the mouse on it shows the definition, on phones a tap does, and a
   keyboard reaches it with Tab and shows the definition on focus (Escape hides it without closing the card). Screen
   readers hear the definition as the button's description. */
(function () {
  'use strict';
  const A = window.AIT;
  const G = (A.gloss = {});
  const VIEWS = new Set(['company', 'layer', 'group', 'object', 'link', 'line']);
  let defs = [], owner = new Map(), re = null, tip = null, uid = 0, showing = null, pinned = false;

  G.init = function () {
    defs = (A.D.strings && A.D.strings.glossary) || [];
    const forms = [];
    defs.forEach((g, i) => g.forms.forEach((f) => { owner.set(f.toLowerCase().replace(/\s+/g, ' '), i); forms.push(f); }));
    forms.sort((a, b) => b.length - a.length);            // the longest form wins: "AI models" before "models"
    const esc = (f) => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    if (forms.length) re = new RegExp('(?<![\\p{L}\\p{N}])(' + forms.map(esc).join('|') + ')(?![\\p{L}\\p{N}])', 'giu');
    tip = document.getElementById('gl-tip');
    // Escape hides a showing definition first, and only that
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && showing) { e.preventDefault(); e.stopImmediatePropagation(); G.hide(); }
    }, true);
    // a tap or click anywhere else hides it
    document.addEventListener('pointerdown', (e) => { if (showing && !e.target.closest('.gl, .p-size')) G.hide(); }, true);
    document.addEventListener('scroll', () => { if (showing) G.hide(); }, true);
  };

  G.applies = (type) => VIEWS.has(type);

  /* Underline the first appearance of each term in a card's text */
  G.mark = function (root) {
    if (!re) return;
    const used = new Set();
    root.querySelectorAll('.p-text p, .p-note:not(.p-scene-note) p').forEach((p) => {
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      nodes.forEach((node) => markText(node, used));
    });
  };

  function markText(node, used) {
    const text = node.nodeValue;
    const parts = [];
    let last = 0, m;
    re.lastIndex = 0;
    while ((m = re.exec(text))) {
      const i = owner.get(m[1].toLowerCase().replace(/\s+/g, ' '));
      if (i === undefined || used.has(i) || m.index < last) continue;
      used.add(i);
      // whatever touches a term (a comma, a full stop, a
      // bracket, "'s") stays on its line
      const end = m.index + m[1].length, pre = /\S*$/.exec(text.slice(last, m.index))[0], post = /^\S*/.exec(text.slice(end))[0];
      const term = termButton(m[1], i);
      parts.push(text.slice(last, m.index - pre.length), ...(pre || post ? [A.h('span', { class: 'gl-keep' }, pre, ...term, post)] : term));
      last = end + post.length;
    }
    if (!parts.length) return;
    parts.push(text.slice(last));
    const frag = document.createDocumentFragment();
    parts.forEach((x) => frag.append(x));
    node.replaceWith(frag);
  }

  function termButton(text, i) {
    const id = 'gl-def-' + (++uid);
    // (plain text that can be pressed, not a <button>: browsers lay a button out as a block of its own, and Safari then
    // lets a line end between it and the comma after it)
    const b = A.h('span', { role: 'button', tabindex: '0', class: 'gl', 'aria-describedby': id, dataset: { term: defs[i].term } }, text);
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); b.click(); } });
    const d = A.h('span', { id, class: 'gl-def' }, defs[i].term + ': ' + defs[i].def);
    d.hidden = true;                                       // read as the button's description, not in the flowing text
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') show(b, i); });
    b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !pinned) G.hide(); });
    b.addEventListener('focus', () => show(b, i));
    b.addEventListener('blur', () => { if (!pinned) G.hide(); });
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (showing === b && pinned) { G.hide(); return; }
      show(b, i);
      pinned = true;                                       // a tap or click keeps it until the next tap elsewhere
    });
    return [b, d];
  }

  /* The same box for anything else that needs explaining, such as a company's size: name in bold, text, and a quieter line */
  G.explain = function (b, name, text, more) {
    const open = () => place(b, [A.h('b', null, name + ':'), ' ' + text, more ? A.h('span', { class: 'gltip-more' }, more) : null].filter(Boolean), true);      // below, clear of the card's title
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') open(); });
    b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !pinned) G.hide(); });
    b.addEventListener('focus', open);
    b.addEventListener('blur', () => { if (!pinned) G.hide(); });
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (showing === b && pinned) { G.hide(); return; }
      open();
      pinned = true;
    });
    return b;
  };

  function show(b, i) { place(b, [A.h('b', null, defs[i].term + ':'), ' ', defs[i].def]); }
  function place(b, content, below) {
    if (!tip) return;
    pinned = false;
    showing = b;
    tip.replaceChildren(...content);
    tip.hidden = false;
    const r = b.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    let top = r.top - h - 8;
    if (below || top < 8) top = r.bottom + 8;                       // below the word when there is no room above
    const left = Math.min(Math.max(r.left + r.width / 2 - w / 2, 8), window.innerWidth - w - 8);
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }
  G.hide = function () {
    showing = null;
    pinned = false;
    if (tip) tip.hidden = true;
  };
})();
