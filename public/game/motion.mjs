const reducedMotion = '(prefers-reduced-motion: reduce)';
const preference = matchMedia(reducedMotion);
const active = new Map();
const easing = 'cubic-bezier(.2,.72,.24,1)';

export function stopMotion() {
  for (const animation of active.values()) animation.cancel();
  active.clear();
}

preference.addEventListener('change', stopMotion);
document.addEventListener('visibilitychange', () => { if (document.hidden) stopMotion(); });

function move(element, keyframes, duration) {
  active.get(element)?.cancel();
  if (document.hidden || matchMedia(reducedMotion).matches || !element.animate) return null;
  const animation = element.animate(keyframes, { duration, easing });
  active.set(element, animation);
  const forget = () => { if (active.get(element) === animation) active.delete(element); };
  animation.addEventListener('finish', forget, { once: true });
  animation.addEventListener('cancel', forget, { once: true });
  return animation;
}

export function showText(element, text) {
  if (element.textContent === text) return;
  element.textContent = text;
  if (text && !element.closest('[hidden], dialog:not([open])')) {
    move(element, [{ opacity: .46 }, { opacity: 1 }], 120);
  } else active.get(element)?.cancel();
}

export function turnDisplay(element) {
  move(element, [{ transform: 'rotateX(-21deg)', opacity: .65 }, { transform: 'rotateX(0)', opacity: 1 }], 145);
}

export function watchDialog(dialog, onChange) {
  let bounds;
  let ghost;
  let scrollTop = 0;
  function remember() {
    if (!dialog.open) return;
    const { left, top, width, height } = dialog.getBoundingClientRect();
    const boxWidth = dialog.offsetWidth;
    const boxHeight = dialog.offsetHeight;
    bounds = { left: left + (width - boxWidth) / 2, top: top + (height - boxHeight) / 2, width: boxWidth, height: boxHeight };
  }
  dialog.addEventListener('scroll', () => { if (dialog.open) scrollTop = dialog.scrollTop; });
  new ResizeObserver(remember).observe(dialog);
  new MutationObserver(() => {
    ghost?.getAnimations({ subtree: true }).forEach(animation => animation.cancel());
    ghost?.remove();
    ghost = null;
    if (dialog.open) {
      scrollTop = dialog.scrollTop;
      remember();
      move(dialog, [{ opacity: 0, transform: 'scale(.985)' }, { opacity: 1, transform: 'scale(1)' }], 190);
    } else if (bounds?.width && !document.hidden && !matchMedia(reducedMotion).matches) {
      const { left, top, width, height } = bounds;
      const veil = document.createElement('div');
      const sheet = document.createElement('div');
      veil.className = 'dialog-exit';
      veil.inert = true;
      veil.setAttribute('aria-hidden', 'true');
      sheet.className = `${dialog.className} dialog-exit-sheet`;
      Object.assign(sheet.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
      const copy = dialog.cloneNode(true);
      for (const element of copy.querySelectorAll('[id]')) element.removeAttribute('id');
      sheet.append(...copy.childNodes);
      veil.append(sheet);
      document.body.append(veil);
      sheet.scrollTop = scrollTop;
      ghost = veil;
      const leaving = move(veil, [{ opacity: 1 }, { opacity: 0 }], 155);
      move(sheet, [{ transform: 'scale(1)' }, { transform: 'scale(.985)' }], 155);
      const remove = () => { veil.remove(); if (ghost === veil) ghost = null; };
      leaving?.addEventListener('finish', remove, { once: true });
      leaving?.addEventListener('cancel', remove, { once: true });
      if (!leaving) remove();
    }
    if (!dialog.open) bounds = null;
    onChange();
  }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
}
