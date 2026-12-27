// Hover hints: the name of a control and what it does.
//
// They are drawn inside the window instead of using the browser's `title`
// hints, which can open as separate windows. "Hide from screen capture" is set
// on the teleprompter window, so the same request covers a hint drawn inside it.

export interface Hint { 'data-hint': string; 'data-hint-text'?: string; 'aria-description'?: string }

/** For controls that already show their name, or show something else such as the time. */
export function hint(name: string, does?: string): Hint {
  return does ? { 'data-hint': name, 'data-hint-text': does, 'aria-description': does } : { 'data-hint': name };
}

/** For controls that are only an icon: screen readers get the name too. */
export function iconHint(name: string, does: string): Hint & { 'aria-label': string } {
  return { ...hint(name, does), 'aria-label': name };
}

interface Box { left: number; top: number; width: number; height: number }

/** Below the control, or above it if there is no room; always inside the window. */
export function placeHint(control: Box, size: { width: number; height: number }, view: { width: number; height: number }): { left: number; top: number } {
  const gap = 6, edge = 4;
  const clamp = (v: number, max: number) => Math.max(edge, Math.min(v, max - edge));
  const below = control.top + control.height + gap, above = control.top - gap - size.height;
  const fitsBelow = below + size.height <= view.height - edge;
  return {
    left: clamp(control.left + control.width / 2 - size.width / 2, view.width - size.width),
    top: fitsBelow || above < edge ? clamp(below, view.height - size.height) : above,
  };
}

const DELAY = 450;
/** A pointer left resting on a control must not cover the script for long. */
const LONGEST = 10_000;

/** Shows hints in this window on hover and keyboard focus. Call once per window. */
export function startHints() {
  const bubble = document.createElement('div');
  bubble.className = 'hint';
  bubble.setAttribute('aria-hidden', 'true'); // screen readers get the name and description from the control
  bubble.hidden = true;
  document.body.append(bubble);

  let control: HTMLElement | null = null;
  let timer = 0;

  const draw = () => {
    if (!control?.isConnected || !control.dataset.hint) return hide();
    const name = document.createElement('strong');
    name.textContent = control.dataset.hint;
    bubble.replaceChildren(name);
    if (control.dataset.hintText) bubble.append(control.dataset.hintText);
    bubble.hidden = false;
    bubble.style.left = bubble.style.top = '0'; // measure at full width
    const at = placeHint(control.getBoundingClientRect(), bubble.getBoundingClientRect(), { width: innerWidth, height: innerHeight });
    bubble.style.left = `${at.left}px`;
    bubble.style.top = `${at.top}px`;
  };
  // While a hint shows, the control can change (mute, unmute) or go away
  // (panic hide). The hint must follow at once.
  const watcher = new MutationObserver(() => draw());
  const hide = () => {
    clearTimeout(timer);
    watcher.disconnect();
    bubble.hidden = true;
    bubble.replaceChildren();
    control = null;
  };
  const show = (el: HTMLElement, delay: number) => {
    if (el === control) return;
    hide();
    control = el;
    timer = window.setTimeout(() => {
      draw();
      if (!control) return;
      timer = window.setTimeout(hide, LONGEST);
      watcher.observe(document.getElementById('root')!, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-hint', 'data-hint-text'] });
    }, delay);
  };
  const find = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>('[data-hint]') : null);

  document.addEventListener('pointerover', e => {
    if (e.pointerType === 'touch') return;
    const el = find(e);
    if (el) show(el, DELAY); else hide();
  });
  document.documentElement.addEventListener('pointerleave', hide);
  document.addEventListener('focusin', e => { const el = find(e); if (el?.matches(':focus-visible')) show(el, DELAY); });
  document.addEventListener('focusout', hide);
  // Using the control, scrolling or typing puts the hint away.
  for (const type of ['pointerdown', 'wheel', 'keydown'] as const) document.addEventListener(type, hide, { capture: true, passive: true });
  window.addEventListener('blur', hide);
}
