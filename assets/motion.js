(() => {
  'use strict';

  if (!(window.navigator?.deviceMemory <= 3)) document.documentElement.classList.add('glass');
  const scene = document.querySelector?.('.journey');
  if (scene) {
    const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
    const jump = scene.querySelector('.to-seoul');
    if (jump.textContent.endsWith('결과 보기')) jump.textContent = scene.dataset.date === today ? '오늘 결과 보기' : '이날 결과 보기';
    import('./scene.js').then(({installScene}) => installScene(scene)).catch(() => { /* Static sections remain readable. */ });
  }
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (reduced.matches || !window.IntersectionObserver || !Element.prototype.animate) return;

  // Numbers count up only on the first view of the day (Seoul date). Later visits show the final values at once.
  const seenKey = 'kospi-motion-day';
  let today = '', countToday = true;
  try {
    today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Seoul'}).format(new Date());
    countToday = window.localStorage.getItem(seenKey) !== today;
  } catch (_) { /* Storage is optional; without it the motion behaves as before. */ }
  function markSeen() {
    try { if (today) window.localStorage.setItem(seenKey, today); } catch (_) { /* Storage is optional. */ }
  }

  const easing = 'cubic-bezier(.22,1,.36,1)';
  const duration = 400;
  const active = new Set();
  const columns = [...document.querySelectorAll('.ny-area, .frequency-area, .result-area')];
  const rows = [...document.querySelectorAll('.comparison-table tbody tr')];
  const targets = [...columns, ...rows];
  const delays = new Map(targets.map((element, index) => [element, (index < columns.length ? index : index - columns.length) * 50]));

  function animate(element, frames, delay, time = duration) {
    const animation = element.animate(frames, {duration: time, delay, easing, fill: 'backwards'});
    const finish = () => {
      animation.cancel();
      active.delete(finish);
    };
    active.add(finish);
    animation.onfinish = finish;
    return animation;
  }

  function rollPercent(element, delay) {
    const text = element.textContent;
    if (!/^\d+%$/.test(text) || !/[1-9]/.test(text)) return;
    const final = document.createElement('span');
    final.className = 'count-final';
    final.textContent = text;
    const visual = document.createElement('span');
    visual.className = 'count-visual';
    visual.setAttribute('aria-hidden', 'true');
    const digits = Array.from(text, c => {
      const digit = document.createElement('span');
      digit.textContent = c;
      if (/[1-9]/.test(c)) digit.className = 'rolling';
      return digit;
    });
    visual.replaceChildren(...digits);
    const finish = () => {
      element.textContent = text;
      active.delete(finish);
    };
    active.add(finish);
    element.replaceChildren(final, visual);
    for (const digit of digits) {
      if (!digit.className) continue;
      const roll = animate(digit, [{transform: 'translateY(100%)'}, {transform: 'none'}], delay);
      roll.oncancel = finish;
      const done = roll.onfinish;
      roll.onfinish = () => { done(); finish(); };
    }
  }

  function reveal(element) {
    const delay = delays.get(element);
    if (columns.includes(element)) {
      animate(element, [{transform: 'translateY(24px)'}, {transform: 'none'}], delay, 380);
    }
    element.classList.remove('motion-pending');

    element.querySelectorAll('.ny-track i, .frequency-track i').forEach((bar, index) => {
      // Negative US returns grow leftwards from the same 0% baseline.
      const negative = bar.parentElement.classList.contains('ny-track') && Number.parseFloat(bar.style.left) < 50;
      if (negative) bar.classList.add('negative');
      bar.parentElement.classList.add('drawing');
      bar.style.transformOrigin = negative ? 'right center' : 'left center';
      animate(bar, [{transform: 'scaleX(0)'}, {transform: 'scaleX(1)'}], delay + index * 50);
    });
    const values = element.querySelectorAll('.freq-pct');
    if (countToday && values.length) {
      values.forEach((value, index) => rollPercent(value, delay + index * 50));
      countToday = false;
      markSeen();
    }
    element.querySelectorAll('.result-mark').forEach((mark, index) => {
      const offset = (50 - Number.parseFloat(mark.style.left)) / 100 * mark.parentElement.getBoundingClientRect().width;
      animate(mark, [
        {transform: `translateX(calc(-50% + ${offset}px))`},
        {transform: 'translateX(-50%)'}
      ], delay + index * 50);
    });
  }

  // Keep static values readable even if the observer stalls.
  const observer = new IntersectionObserver(entries => {
    try {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        observer.unobserve(entry.target);
        reveal(entry.target);
      });
    } catch (_) {
      finishAll();
    }
  }, {threshold: 0.12});

  function finishAll() {
    observer.disconnect();
    targets.forEach(element => element.classList.remove('motion-pending'));
    [...active].forEach(finish => finish());
  }

  try {
    targets.forEach(element => {
      observer.observe(element);
      element.classList.add('motion-pending');
    });
  } catch (_) {
    finishAll();
  }

  // Cancel immediately on a preference change or before restoring a page from bfcache.
  reduced.addEventListener('change', event => { if (event.matches) finishAll(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) finishAll(); });
  window.addEventListener('pagehide', finishAll);
  window.addEventListener('beforeprint', finishAll);
  document.addEventListener('focusin', event => {
    const target = event.target.closest('.motion-pending');
    if (target) {
      observer.unobserve(target);
      target.classList.remove('motion-pending');
    }
  });
})();
