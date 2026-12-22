/* AI trade page: Follow a chip, a guided walk through the life of a chip, from its blueprint to the people who use AI.
   Started only from its button. The arrows are off while it runs, so the names show. Each stop selects one part of the map, zooms in on it (a close-up is shown whole), and shows a
   small card: the stop's linking sentence, then (unless it would repeat an earlier stop) the first two sentences of that
   part's card. A stop in another scene is reached by teleport; within a scene the camera glides. Next and Back (or the
   arrow keys), "Stop n of N" above a progress bar that can be clicked to jump, Exit or Esc; finishing or leaving goes
   back to where the reader was. A walk left part way is remembered and can be continued; a link can open any stop.
   The map's own Back and close-up buttons are hidden during the walk. */
(function () {
  'use strict';
  const A = window.AIT;
  const h = A.h;
  const F = (A.follow = {});
  let card, btn, step = 0, saved = null, active = false, busy = false, hadLines = true;

  F.init = function () {
    card = document.getElementById('tour');
    btn = document.getElementById('btn-follow');
    btn.addEventListener('click', () => (active ? F.exit() : F.start()));
    // the arrow keys step through the walk while its card has focus
    card.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); move(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); move(-1); }
    });
  };
  F.isActive = () => active;

  F.step = () => step;
  /* at: a stop to open (from a link); otherwise, if a walk was left part way, the reader chooses to continue or start again */
  F.start = async function (at) {
    if (active) return;
    saved = A.app.snapshot();
    active = true;
    A.app.bringMapIn();                            // the walk needs the whole map: on laptops it fills the window
    document.body.classList.add('is-touring');     // hides the map's own Back and close-up buttons
    btn.setAttribute('aria-pressed', 'true');
    // the arrows go off, so every name near a stop shows at once; the Arrows button brings them back
    hadLines = A.app.linesOn();
    A.app.setLines(false);
    const stops = A.D.strings.tour, last = parseInt(A.remember('walk') || '', 10);
    if (typeof at === 'number') { step = Math.min(Math.max(at, 0), stops.length - 1); await show(); return; }
    if (last > 0 && last < stops.length - 1) { resumeCard(last); return; }
    step = 0;
    await show();
  };
  function resumeCard(last) {
    const st = A.D.strings.tour[last];
    card.replaceChildren(
      h('p', { class: 'tour-kicker' }, 'Follow a chip'),
      h('h2', { class: 'tour-title', id: 'tour-title' }, 'Pick up where you left off?'),
      h('p', { class: 'tour-text' }, `You stopped at stop ${last + 1} of ${A.D.strings.tour.length}, ${st.name}.`),
      h('div', { class: 'tour-foot' },
        h('span', { class: 'grow' }),
        h('button', { type: 'button', class: 'p-go secondary', onclick: () => { step = 0; show(); } }, 'Start again'),
        h('button', { type: 'button', class: 'p-go tour-next', onclick: () => { step = last; show(); } }, 'Continue')),
      h('button', { type: 'button', class: 'tour-exit', 'aria-label': 'Exit Follow a chip', onclick: F.exit }, A.icon('close')));
    card.hidden = false;
    card.querySelector('.tour-next').focus({ preventScroll: true });
  }
  async function show() {
    if (busy) return;
    busy = true;
    const stops = A.D.strings.tour, st = stops[step], last = stops.length - 1;
    const where = `Stop ${step + 1} of ${stops.length}`;
    card.replaceChildren(
      h('p', { class: 'tour-kicker' }, 'Follow a chip'),
      h('h2', { class: 'tour-title', id: 'tour-title' }, st.name),
      h('p', { class: 'tour-text' }, st.first ? st.link + ' ' + st.first : st.link),
      h('div', { class: 'tour-foot' },
        h('div', { class: 'tour-progress' },
          h('span', { class: 'tour-count' }, where),
          h('span', { class: 'tour-bar', 'aria-hidden': 'true', title: 'Jump along the walk',
            onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); move(Math.min(stops.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * stops.length))) - step); } },
          h('span', { style: `width: ${((step + 1) / stops.length) * 100}%` }))),
        h('span', { class: 'grow' }),
        step > 0 ? h('button', { type: 'button', class: 'p-go secondary', onclick: () => move(-1) }, 'Back') : null,
        h('button', { type: 'button', class: 'p-go tour-next', onclick: () => (step < last ? move(1) : F.exit()) }, step < last ? 'Next' : 'Finish')),
      h('button', { type: 'button', class: 'tour-exit', 'aria-label': 'Exit Follow a chip', onclick: F.exit }, A.icon('close')));
    card.hidden = false;
    // a stop in another scene is reached by teleport, landing already zoomed in; within a scene the camera glides
    const otherScene = A.D.obj(st.object).scene !== A.app.current();
    A.stage.landOn(otherScene ? st.frame || st.object : null);        // the new scene opens at the stop's own view
    await A.app.select(st.object, { from: 'tour', noKeep: true, teleport: true });
    A.stage.landOn(null);
    if (A.sheet.isPhone()) A.sheet.set('closed');     // on a phone the walk's card sits where the sheet was
    busy = false;                              // Next works while the camera is still zooming in
    A.app.focusOn(st.frame || st.object, otherScene ? 0 : 650);    // the thing this stop is about
    A.app.announce(`Follow a chip, ${where.toLowerCase()}: ${st.name}.`);
    A.app.writeAddress();
    const next = card.querySelector('.tour-next');
    if (next) next.focus({ preventScroll: true });
  }
  function move(d) {
    const n = step + d;
    if (!d || n < 0 || n >= A.D.strings.tour.length || busy) return;
    step = n;
    show();
  }
  F.exit = async function () {
    if (!active) return;
    active = false;
    card.hidden = true;
    document.body.classList.remove('is-touring');
    // a walk left part way is remembered, so it can be continued; a finished one is forgotten
    const last = A.D.strings.tour.length - 1;
    A.remember('walk', step > 0 && step < last ? String(step) : '');
    A.camera.setRoom(0, 0);
    btn.setAttribute('aria-pressed', 'false');
    if (A.app.linesOn() !== hadLines) A.app.setLines(hadLines);
    await A.app.restore(saved, { teleport: true });
    btn.focus({ preventScroll: true });
  };
})();
