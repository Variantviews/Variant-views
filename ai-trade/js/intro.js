/* AI trade page: the one-line introduction and the About panel.
   A first visit gets one line at the top of the map, with a way into Follow a chip; short hints at the moment they are
   needed, the About panel and Follow a chip do the rest (studies of app tutorials found many people skip them). The help
   card, opened by Help, holds the three steps and the Follow a chip line. It uses the browser's own
   modal dialog: focus stays inside, Escape or a click outside closes it, and focus goes back to Help. */
(function () {
  'use strict';
  const A = window.AIT;
  const h = A.h;
  const I = (A.intro = {});
  let dlg, line, returnTo = null;

  I.init = function () {
    dlg = document.getElementById('intro');
    line = document.getElementById('intro-line');
    dlg.addEventListener('click', (e) => { if (e.target === dlg) I.close(); });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); I.close(); });
  };
  I.isOpen = () => !!(dlg && dlg.open);

  /* the one line, once per browser */
  I.maybeShow = function () {
    if (A.remember('intro') === 'seen') return;
    A.remember('intro', 'seen');
    line.replaceChildren(
      h('p', null, A.touchWords(A.D.strings.introLine)),
      h('button', { type: 'button', class: 'p-go secondary', onclick: () => { I.hideLine(); A.follow.start(); } }, 'Follow a chip'),
      h('button', { type: 'button', class: 'ait-introline-close', 'aria-label': 'Close', onclick: I.hideLine }, A.icon('close')));
    line.hidden = false;
    // on a phone the line floats over the top of the map: the landscape moves down beneath it while it shows
    requestAnimationFrame(() => {
      if (line.hidden || !line.classList.contains('is-over')) return;
      A.camera.setRoom(0, line.offsetHeight + 12);
      A.camera.set(A.camera.get());
    });
  };
  I.hideLine = function () {
    const wasOver = line.classList.contains('is-over') && !line.hidden;
    line.hidden = true;
    A.app.fitStage && A.app.fitStage();
    if (wasOver && !(A.follow && A.follow.isActive())) {
      A.camera.setRoom(0, 0);
      A.camera.fly(A.camera.get(), 0);           // the landscape settles back to the middle (re-clamped by the camera)
      A.camera.set(A.camera.get());
    }
  };

  /* the About panel: the page's title and introduction, then the how-to tips (it replaced the Help card, 22 December) */
  I.open = function (from) {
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
    dlg.replaceChildren(h('div', { class: 'intro-card' },
      h('div', { class: 'intro-scroll', tabindex: '0', role: 'group', 'aria-labelledby': 'intro-title' },
        h('h2', { class: 'intro-title', id: 'intro-title' }, S.pageTitle),
        h('p', { class: 'intro-text' }, S.intro),
        h('h3', { class: 'intro-sub' }, S.help.title),
        h('dl', { class: 'help-list' }, S.introSteps.flatMap(step), follow)),
      h('div', { class: 'intro-actions' },
        h('button', { type: 'button', class: 'p-go secondary', onclick: () => { I.close(); A.follow.start(); } }, 'Follow a chip')),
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
