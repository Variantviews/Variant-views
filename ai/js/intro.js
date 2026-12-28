/* AI trade page: the About panel: the page's title and introduction, the how-to tips and the Guided Tour button.
   It opens from the About button. (A first visit gets the seven steps of steps.js instead.) It uses the browser's own dialog,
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

  /* the About panel: the page's title and introduction, then the how-to tips (it replaced the Help card, 22 December) */
  I.open = function (from) {
    returnTo = from || null;
    const S = A.D.strings, touch = window.matchMedia('(hover: none)').matches;
    // the tips as a two-column list: what to do, then how
    const row = (term, text) => [h('dt', null, term), h('dd', null, text)];
    const step = (st) => row(A.touchWords(st.title), A.touchWords(touch && st.touch ? st.touch : st.text));
    // the Guided Tour line joins the list: its opening words are the term, the rest the explanation
    const lead = 'Guided Tour ', f = S.help.follow;
    const follow = f.startsWith(lead) ? row(lead.trim(), f.charAt(lead.length).toUpperCase() + f.slice(lead.length + 1)) : row(lead.trim(), f);
    // the x stays in the corner while the text scrolls
    const x = h('button', { type: 'button', class: 'intro-x intro-main', 'aria-label': 'Close', onclick: I.close });
    x.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    const whole = [h('p', { class: 'intro-text' }, S.intro),
        h('h3', { class: 'intro-sub' }, S.help.title),
        h('dl', { class: 'help-list' }, S.introSteps.flatMap(step), follow)];
    dlg.replaceChildren(h('div', { class: 'intro-card', tabindex: '-1' },
      h('div', { class: 'intro-scroll', tabindex: '0', role: 'group', 'aria-labelledby': 'intro-title' },
        h('h2', { class: 'intro-title', id: 'intro-title' }, S.pageTitle),
        whole,
        h('button', { type: 'button', class: 'intro-more', onclick: () => { I.close(); A.steps.start(); } }, 'Show the intro again', h('span', { 'aria-hidden': 'true' }, ' \u203a'))),
      h('div', { class: 'intro-actions' },
        h('button', { type: 'button', class: 'p-go intro-explore', onclick: I.close }, 'Explore the map'),
        h('button', { type: 'button', class: 'p-go secondary', onclick: () => { I.close(); A.follow.start(); } }, 'Guided Tour')),
      x));
    dlg.setAttribute('aria-labelledby', 'intro-title');
    if (!dlg.open) dlg.showModal();
    dlg.querySelector('.intro-main').focus();
  };
  I.close = function () {
    if (dlg.open) dlg.close();
    if (returnTo) returnTo.focus();
  };
})();
