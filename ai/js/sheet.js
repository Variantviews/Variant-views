/* AI trade page: on phones the side panel is a bottom sheet with three heights.
   peek: only its title bar shows; half: the panel covers about half the map; full: nearly the whole screen. */
(function () {
  'use strict';
  const A = window.AIT;
  const S = (A.sheet = {});
  const phone = window.matchMedia('(max-width: 559px), (max-width: 760px) and (orientation: portrait)')      /* (as in page.css; held sideways, a phone gets the laptop's layout) */;
  let panel, bar, title, toggle, justDragged = false;

  S.isPhone = () => phone.matches;

  S.init = function () {
    panel = document.getElementById('panel');
    bar = document.getElementById('sheet-bar');
    title = document.getElementById('sheet-title');
    toggle = document.getElementById('sheet-toggle');
    toggle.addEventListener('click', (e) => { e.stopPropagation(); S.set(panel.dataset.sheet === 'full' ? 'half' : 'full'); });
    bar.addEventListener('click', () => { if (!justDragged && panel.dataset.sheet === 'peek') S.set('half'); });
    drag();
    S.set('peek');
  };

  S.set = function (state) {
    panel.dataset.sheet = state;
    const more = state !== 'full';
    toggle.setAttribute('aria-label', more ? 'Show more' : 'Show less');
    toggle.firstElementChild.style.transform = more ? '' : 'rotate(180deg)';
  };
  S.state = () => panel.dataset.sheet;

  /* Called whenever the panel shows something new */
  S.show = function (text, isContent) {
    title.textContent = text || '';
    if (!S.isPhone()) { if (S.state() === 'closed') S.set('peek'); return; }
    if (isContent && (S.state() === 'peek' || S.state() === 'closed')) S.set('half');
    if (!isContent) S.set('peek');
  };

  function drag() {
    let startY = 0, startT = 0, lastY = 0, lastTime = 0, speed = 0, dragging = false, moved = false;
    const offsetFor = (state) => {
      const hgt = panel.getBoundingClientRect().height;
      const peek = parseFloat(getComputedStyle(panel).getPropertyValue('--peek')) || 72;
      return state === 'full' ? 0 : state === 'half' ? hgt * 0.46 : hgt - peek;
    };
    bar.addEventListener('pointerdown', (e) => {
      if (!S.isPhone() || e.target.closest('button')) return;
      dragging = true; moved = false;
      startY = lastY = e.clientY; lastTime = e.timeStamp; speed = 0;
      startT = offsetFor(S.state());
      bar.setPointerCapture(e.pointerId);
    });
    bar.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dy = e.clientY - startY;
      if (Math.abs(dy) > 4) moved = true;
      if (!moved) return;
      panel.classList.add('is-dragging');
      const hgt = panel.getBoundingClientRect().height;
      const t = Math.min(Math.max(startT + dy, 0), hgt - 56);
      panel.style.transform = 'translateY(' + t + 'px)';
      speed = (e.clientY - lastY) / Math.max(1, e.timeStamp - lastTime);
      lastY = e.clientY; lastTime = e.timeStamp;
    });
    const end = (e) => {
      if (!dragging) return;
      dragging = false;
      panel.classList.remove('is-dragging');
      panel.style.transform = '';
      if (!moved) return;
      const t = startT + (e.clientY - startY);
      const states = ['full', 'half', 'peek'];
      let best = states.reduce((a, b) => (Math.abs(offsetFor(a) - t) < Math.abs(offsetFor(b) - t) ? a : b));
      if (speed > 0.6) best = S.state() === 'full' ? 'half' : 'peek';      // a quick flick down
      if (speed < -0.6) best = S.state() === 'peek' ? 'half' : 'full';     // a quick flick up
      S.set(best);
      justDragged = true;
      setTimeout(() => { justDragged = false; }, 60);
    };
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
  }
})();
