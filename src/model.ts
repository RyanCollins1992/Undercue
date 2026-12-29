// Core data model. Everything is stored locally as JSON (see src-tauri/src/storage.rs).

import { DEFAULT_PACE, usablePace } from './lib/readTime';

export const SCHEMA_VERSION = 1;

/** intro/main/conclusion form the run-through; reference sections (cheat sheets,
 *  Q&A prep, checklists) are kept aside and opened on demand in the teleprompter. */
export type SectionKind = 'intro' | 'main' | 'conclusion' | 'reference';

export interface ReviewFlag {
  id: string;
  message: string;
  page?: number;
  /** info = worth a glance, warn = please check */
  level: 'info' | 'warn';
}

export interface Section {
  id: string;
  title: string;
  kind: SectionKind;
  optional?: boolean;
  /** Planned duration in minutes, if the file states one. */
  minutes?: number;
  /** Rich text (HTML subset produced by the editor). */
  script: string;
  actions: string;
  points: string;
  reminders: string;
  transition: string;
  flags: ReviewFlag[];
  pages: number[];
}

export type SourceKind = 'pdf' | 'word' | 'powerpoint' | 'text' | 'markdown';

export interface SourceInfo {
  /** What the script was made from. Missing in older scripts, which came from a PDF. */
  kind?: SourceKind;
  fileName: string;
  sizeBytes: number;
  pageCount: number;
  importedAt: string;
  ocrUsed: boolean;
}

export interface Demo {
  schemaVersion: number;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  source?: SourceInfo;
  /** Document-level review notes (e.g. OCR used, no headings found). */
  notes: ReviewFlag[];
  sections: Section[];
}

export type Theme = 'dark' | 'light';
export type DisplayMode = 'focus' | 'presenter' | 'full';
/** How much of the script to show: everything, short prompts, or keywords only. */
export type Density = 'full' | 'prompts' | 'keywords';
/** Where Meeting Mode places the teleprompter, relative to a webcam at the top of the screen. */
export type MeetingAnchor = 'top-center' | 'top-left' | 'top-right';

export interface MeetingPrefs {
  anchor: MeetingAnchor;
  /** monitor name chosen for meetings (undefined = the primary monitor) */
  monitor?: string;
  /** last meeting window rectangle (physical pixels), restored next time */
  rect?: Rect;
  /** where the line being read sits, as a fraction of the text area height */
  readingLine: number;
  align: 'left' | 'center';
}

export interface Rect { x: number; y: number; w: number; h: number }

export interface Shortcuts {
  next: string;
  previous: string;
  toggleVisible: string;
  toggleExpanded: string;
  fontUp: string;
  fontDown: string;
  scrollUp: string;
  scrollDown: string;
  toggleVoice: string;
  togglePause: string;
  cycleDensity: string;
  quickAnswers: string;
  clickThrough: string;
}

export interface PrompterPrefs {
  fontSize: number;       // px
  lineHeight: number;     // multiplier
  opacity: number;        // background opacity 0.3–1
  mode: DisplayMode;
  expanded: boolean;
  locked: boolean;
  showTimer: boolean;
  autoScrollSpeed: number; // px per second
  /** Speaking pace in words a minute, for time estimates. Voice following updates it. */
  pace: number;
  captureExclusion: boolean;
  globalShortcuts: boolean;
  /** Voice following: the presenter has read and accepted how it works. */
  voiceConsent: boolean;
  /** Show the words the recogniser heard (useful when rehearsing). */
  showHeard: boolean;
  /** Auto-scroll pauses while the mouse pointer is over the text. */
  pauseOnHover: boolean;
  /** Auto-scroll pauses when the presenter stops talking (microphone volume only). */
  pauseOnSilence: boolean;
  /** Physical-pixel window rectangles, remembered separately per mode. */
  compactRect?: Rect;
  expandedRect?: Rect;
  /** Full script / smart prompts / keywords */
  density: Density;
  /** Microphone used for voice following and pause-on-silence (deviceId; undefined = system default) */
  micId?: string;
  meeting: MeetingPrefs;
}

export interface Session {
  current: number;          // index into sections
  completed: string[];      // section ids
  history: number[];
}

export type AiMode = 'off' | 'local' | 'copy';

export interface AiPrefs {
  /** off (default) · local model on this computer · copy prompt to another tool */
  mode: AiMode;
  /** OpenAI-compatible local endpoint (Ollama by default) — loopback only */
  endpoint: string;
  model: string;
  /** also log the text sent and received (off by default) */
  logText: boolean;
}

export const DEFAULT_AI: AiPrefs = { mode: 'off', endpoint: 'http://127.0.0.1:11434', model: 'phi4-mini', logText: false };

export interface Prefs {
  theme: Theme;
  ai: AiPrefs;
  prompter: PrompterPrefs;
  shortcuts: Shortcuts;
  sessions: Record<string, Session>;
  lastOpenedDemo?: string;
}

export const DEFAULT_SHORTCUTS: Shortcuts = {
  // Ctrl+Alt combos avoid Teams (Ctrl+Shift+…) and Windows (Win+…) defaults.
  // Vowels are avoided because Ctrl+Alt+vowel types accented letters (á é í ó ú)
  // on UK/Irish keyboards; arrow keys are avoided because Ctrl+Alt+Arrow rotates
  // the screen on some Intel graphics drivers.
  next: 'Control+Alt+PageDown',
  previous: 'Control+Alt+PageUp',
  toggleVisible: 'Control+Alt+H',
  toggleExpanded: 'Control+Alt+X',
  fontUp: 'Control+Alt+=',
  fontDown: 'Control+Alt+-',
  scrollUp: 'Control+Alt+K',
  scrollDown: 'Control+Alt+J',
  toggleVoice: 'Control+Alt+V',
  togglePause: 'Control+Alt+P',
  cycleDensity: 'Control+Alt+M',
  quickAnswers: 'Control+Alt+Q',
  clickThrough: 'Control+Alt+T',
};

export const DEFAULT_MEETING: MeetingPrefs = { anchor: 'top-center', readingLine: 0.3, align: 'left' };

export const DEFAULT_PREFS: Prefs = {
  theme: 'dark',
  ai: DEFAULT_AI,
  prompter: {
    fontSize: 22,
    lineHeight: 1.55,
    opacity: 0.92,
    mode: 'presenter',
    expanded: true,
    locked: false,
    showTimer: true,
    autoScrollSpeed: 24,
    pace: DEFAULT_PACE,
    captureExclusion: true,
    globalShortcuts: true,
    voiceConsent: false,
    showHeard: true,
    pauseOnHover: true,
    pauseOnSilence: false,
    density: 'full',
    meeting: DEFAULT_MEETING,
  },
  shortcuts: DEFAULT_SHORTCUTS,
  sessions: {},
};

export const uid = (): string =>
  (globalThis.crypto && 'randomUUID' in globalThis.crypto)
    ? globalThis.crypto.randomUUID()
    : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);

export function blankSection(title = 'New section', kind: SectionKind = 'main'): Section {
  return { id: uid(), title, kind, script: '', actions: '', points: '', reminders: '', transition: '', flags: [], pages: [] };
}

export function blankDemo(name: string): Demo {
  const now = new Date().toISOString();
  return { schemaVersion: SCHEMA_VERSION, id: uid(), name, createdAt: now, updatedAt: now, notes: [], sections: [blankSection('Introduction', 'intro')] };
}

/** Sections that form the live run-through (reference sections excluded). */
export const runSections = (d: Demo) => d.sections.filter(s => s.kind !== 'reference');
export const referenceSections = (d: Demo) => d.sections.filter(s => s.kind === 'reference');

export function mergePrefs(raw: unknown): Prefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Prefs>;
  return {
    ...DEFAULT_PREFS,
    ...r,
    prompter: {
      ...DEFAULT_PREFS.prompter, ...(r.prompter ?? {}),
      meeting: { ...DEFAULT_MEETING, ...(r.prompter?.meeting ?? {}) },
      pace: usablePace(r.prompter?.pace),
    },
    shortcuts: { ...DEFAULT_SHORTCUTS, ...(r.shortcuts ?? {}) },
    ai: { ...DEFAULT_AI, ...(r.ai ?? {}) },
    sessions: { ...(r.sessions ?? {}) },
  };
}

// ------------------------------------------------------------ validation
// Like a Pydantic model: every demo read from disk is checked and normalised,
// so a damaged or hand-edited file can never crash the editor or teleprompter.

const SOURCE_KINDS: SourceKind[] = ['pdf', 'word', 'powerpoint', 'text', 'markdown'];
const KINDS: SectionKind[] = ['intro', 'main', 'conclusion', 'reference'];
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

function validFlags(v: unknown): ReviewFlag[] {
  if (!Array.isArray(v)) return [];
  return v.filter(f => f && typeof f === 'object' && typeof f.message === 'string').map(f => ({
    id: str(f.id) || uid(), message: f.message, page: num(f.page), level: f.level === 'info' ? 'info' : 'warn',
  }));
}

export function validateDemo(raw: unknown): Demo | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(r.id)) return null;
  const sections = Array.isArray(r.sections) ? r.sections : [];
  const src = r.source as Record<string, unknown> | undefined;
  return {
    schemaVersion: SCHEMA_VERSION,
    id: r.id,
    name: str(r.name, 'Untitled script').slice(0, 200) || 'Untitled script',
    createdAt: str(r.createdAt, new Date(0).toISOString()),
    updatedAt: str(r.updatedAt, new Date(0).toISOString()),
    source: src && typeof src === 'object' ? {
      kind: SOURCE_KINDS.find(k => k === src.kind) ?? 'pdf',
      fileName: str(src.fileName, 'source.pdf'), sizeBytes: num(src.sizeBytes) ?? 0,
      pageCount: num(src.pageCount) ?? 0, importedAt: str(src.importedAt), ocrUsed: !!src.ocrUsed,
    } : undefined,
    notes: validFlags(r.notes),
    sections: sections.filter(s => s && typeof s === 'object').map((s: Record<string, unknown>) => ({
      id: str(s.id) || uid(),
      title: str(s.title, 'Untitled section'),
      kind: KINDS.includes(s.kind as SectionKind) ? (s.kind as SectionKind) : 'main',
      optional: s.optional === true || undefined,
      minutes: num(s.minutes),
      script: str(s.script), actions: str(s.actions), points: str(s.points),
      reminders: str(s.reminders), transition: str(s.transition),
      flags: validFlags(s.flags),
      pages: Array.isArray(s.pages) ? s.pages.filter((p): p is number => typeof p === 'number') : [],
    })),
  };
}
