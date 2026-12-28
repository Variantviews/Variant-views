/* AI trade page: taps on touch screens.
   A phone turns a tap into a "click" only after pretending a mouse has moved there first, and iPhones drop the click if
   anything on the page changes in between. The map redraws its names and arrows at every touch, so taps could be lost. Here
   the finger itself is read: a short touch that does not move is a click, at once, and the phone's own version is called
   off. Swipes, pinches and typing are left alone. */
(function () {
  'use strict';
  const A = window.AIT;
  let from = null;
  const at = (t) => [t.clientX, t.clientY];
  document.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    from = e.touches.length === 1 ? { p: at(t), t: e.timeStamp, el: e.target } : null;
  }, { capture: true, passive: true });
  document.addEventListener('touchmove', (e) => {
    if (from && Math.hypot(e.touches[0].clientX - from.p[0], e.touches[0].clientY - from.p[1]) > 10) from = null;
  }, { capture: true, passive: true });
  document.addEventListener('touchcancel', () => { from = null; }, { capture: true, passive: true });
  document.addEventListener('touchend', (e) => {
    const f = from;
    from = null;
    if (!f || e.touches.length || !e.cancelable || e.timeStamp - f.t > 700) return;
    const el = f.el.nodeType === 1 ? f.el : f.el.parentElement;
    if (!el || !el.closest('.ait-app, #intro, #coach, .top') || el.closest('input, textarea, select')) return;
    e.preventDefault();
    const [x, y] = at(e.changedTouches[0]);
    // (what was touched, or what has taken its place if the map drew it afresh meanwhile)
    const to = el.isConnected ? el : document.elementFromPoint(x, y);
    if (to) to.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view: window, detail: 1, clientX: x, clientY: y }));
  }, { capture: true, passive: false });
})();
