// Helpers for configurable keyboard shortcuts.
import type { Shortcuts } from '../model';

export const SHORTCUT_LABELS: Record<keyof Shortcuts, string> = {
  next: 'Next section',
  previous: 'Previous section',
  toggleVisible: 'Panic: hide / show teleprompter',
  toggleExpanded: 'Expand / collapse',
  fontUp: 'Increase font size',
  fontDown: 'Decrease font size',
  scrollUp: 'Scroll up',
  scrollDown: 'Scroll down',
  toggleVoice: 'Voice following on / off',
  togglePause: 'Pause / resume scrolling',
  cycleDensity: 'Full script / prompts / keywords',
  quickAnswers: 'Quick answers: search / back to script',
  clickThrough: 'Click-through on / off',
};

/** Shortcuts that would clash with Microsoft Teams or Windows. */
const RESERVED = new Set([
  'Control+Shift+M', 'Control+Shift+O', 'Control+Shift+E', 'Control+Shift+K', 'Control+Shift+H', 'Control+Shift+B',
  'Control+Shift+D', 'Control+Shift+A', 'Control+Shift+C', 'Control+Shift+P', 'Control+Shift+Space', 'Control+Shift+F',
  'Control+Shift+R', 'Control+Shift+S', 'Control+Shift+X', 'Control+Shift+Y', 'Control+Shift+L', 'Control+Shift+N',
  'Control+Alt+Delete', 'Alt+F4', 'Alt+Tab', 'Control+Alt+Up', 'Control+Alt+Down', 'Control+Alt+Left', 'Control+Alt+Right',
  'Control+C', 'Control+V', 'Control+X', 'Control+Z', 'Control+Y', 'Control+A', 'Control+S', 'Control+F', 'Control+P', 'Control+W', 'Control+T',
  'Control+Space', 'Control+E', 'Control+N', 'Control+1', 'Control+2', 'Control+3', 'Control+4', 'Control+5', 'Control+6',
]);

/** Registered natively (src-tauri/src/safety.rs) so they work even if the page is busy. */
export const NATIVE_SHORTCUTS: (keyof Shortcuts)[] = ['toggleVisible', 'clickThrough'];

export function reservedReason(acc: string): string | null {
  if (RESERVED.has(acc)) return 'Used by Microsoft Teams, Windows or common apps';
  if (!/^(Control|Alt|Shift|Super)\+/.test(acc)) return 'Use at least one modifier (Ctrl, Alt, Shift)';
  if (/^(Shift\+)[^+]+$/.test(acc)) return 'Shift alone would block normal typing';
  if (/^Control\+Alt\+[AEIOU]$/.test(acc)) return 'Ctrl+Alt+vowel types accented letters (á é í ó ú) on UK/Irish keyboards';
  return null;
}

const CODE_MAP: Record<string, string> = {
  Equal: '=', Minus: '-', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
  Backslash: '\\', Backquote: '`', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
};

/** Converts a keydown event into an accelerator string, e.g. "Control+Alt+PageDown". */
export function accelFromEvent(e: KeyboardEvent): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null;
  let key = e.code;
  if (/^Key[A-Z]$/.test(key)) key = key.slice(3);
  else if (/^Digit\d$/.test(key)) key = key.slice(5);
  else if (CODE_MAP[key]) key = CODE_MAP[key];
  const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean);
  return [...mods, key].join('+');
}

export function prettyAccel(acc: string): string {
  return acc.split('+').map(k => ({ Control: 'Ctrl', Super: 'Win', PageDown: 'PgDn', PageUp: 'PgUp' } as Record<string, string>)[k] ?? k).join(' + ');
}

/** Same event→accelerator matching used for in-window (focused) handling. */
export function matches(e: KeyboardEvent, acc: string) { return accelFromEvent(e) === acc; }
