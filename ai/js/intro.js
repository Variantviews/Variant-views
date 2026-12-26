/* AI trade page: the About panel: the page's title and introduction, the how-to tips and the Follow a chip button.
   It opens by itself on someone's first visit, and from the About button after that. It uses the browser's own dialog,
   which keeps the keyboard inside it and closes on Escape. */
(function () {
  'use strict';
  const A = window.AIT;
  const h = A.h;
  const I = (A.intro = {});
  let dlg, returnTo = null;

  I.init = function () {
    dlg = document.getElementById('intro');
    dlg.addEventListener('click', (e) => { if (e.target === dlg) I.close(); });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); I.close(); });
  };
  I.isOpen = () => !!(dlg && dlg.open);

  /* On someone's first visit a short welcome opens by itself, once per browser: what this is, the two things to know, and
     the way in. "How to use the map" turns it into the whole About panel, which the About button always opens */
  I.maybeShow = function () {
    if (A.remember('intro') === 'seen') return;
    A.remember('intro', 'seen');
    I.open(null, true);
  };

  /* the About panel: the page's title and introduction, then the how-to tips (it replaced the Help card, 22 December) */
  I.open = function (from, first) {
    returnTo = from || null;
    const S = A.D.strings, touch = window.matchMedia('(hover: none)').matches;
    // the tips as a two-column list: what to do, then how
    const row = (term, text) => [h('dt', null, term), h('dd', null, text)];
    const step = (st) => row(A.touchWords(st.title), A.touchWords(touch && st.touch ? st.touch : st.text));
    // the Follow a chip line joins the list: its opening words are the term, the rest the explanation
    const lead = 'Follow a chip ', f = S.help.follow;
    const follow = f.startsWith(lead) ? row(lead.trim(), f.charAt(lead.length).toUpperCase() + f.slice(lead.length + 1)) : row(lead.trim(), f);
    // the x stays in the corner while the text scrolls
    const x = h('button', { type: 'button', class: 'intro-x intro-main', 'aria-label': 'Close', onclick: I.close });
    x.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    const whole = [h('p', { class: 'intro-text' }, S.intro),
        h('h3', { class: 'intro-sub' }, S.help.title),
        h('dl', { class: 'help-list' }, S.introSteps.flatMap(step), follow)];
    const welcome = () => [h('p', { class: 'intro-text' }, S.welcome[0]), h('p', { class: 'intro-text intro-first' }, A.touchWords(S.welcome[1])),
        h('button', { type: 'button', class: 'intro-more', onclick: () => I.open(null) }, S.help.title,
          h('span', { 'aria-hidden': 'true' }, ' \u203a'))];
    dlg.replaceChildren(h('div', { class: 'intro-card' + (first ? ' is-welcome' : ''), tabindex: '-1' },
      h('div', { class: 'intro-scroll', tabindex: '0', role: 'group', 'aria-labelledby': 'intro-title' },
        h('h2', { class: 'intro-title', id: 'intro-title' }, S.pageTitle),
        first ? welcome() : whole),
      h('div', { class: 'intro-actions' },
        h('button', { type: 'button', class: 'p-go intro-explore', onclick: I.close }, 'Explore the map'),
        h('button', { type: 'button', class: 'p-go secondary', onclick: () => { I.close(); A.follow.start(); } }, 'Follow a chip')),
      x));
    dlg.setAttribute('aria-labelledby', 'intro-title');
    if (!dlg.open) dlg.showModal();
    dlg.querySelector(first ? '.intro-card' : '.intro-main').focus();       // (opening by itself, it puts no focus ring on the x)
  };
  I.close = function () {
    if (dlg.open) dlg.close();
    if (returnTo) returnTo.focus();
  };
})();
