import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Demo, Density, DisplayMode, MeetingAnchor, Prefs, Session, Shortcuts } from '../model';
import { DEFAULT_PREFS, referenceSections, runSections } from '../model';
import { store } from '../lib/store';
import { subscribe, send } from '../lib/events';
import { updatePrefs } from '../lib/prefs';
import { serialQueue } from '../lib/queue';
import { isTauri } from '../lib/platform';
import { hint, iconHint } from '../lib/hints';
import { matches, NATIVE_SHORTCUTS, prettyAccel } from '../lib/shortcuts';
import { borrowKeyboard, returnKeyboard, onBlank, onPrompterShortcut, onPrompterShortcutsFailed, onSafety, prompterVisibility, safetyState, setClickThrough, setPrompterShortcuts, type SafetyState } from '../lib/safety';
import { listMics } from '../lib/voice/engine';
import { isLost, type LostTrack } from '../lib/placement';
import { paceToSave, planTalk, sayTime, startOf, talkClock, timeState, type TalkStart } from '../lib/readTime';
import { Icon } from '../components/Icon';
import { SectionView } from '../components/SectionView';
import { useVoiceFollow } from './useVoiceFollow';
import { Answers } from './Answers';
import { scriptBlocks } from '../lib/condense';
import { linesIn, type Answer } from '../lib/answers';
import { SilenceMonitor } from '../lib/voice/silence';
import {
  applyRect, bringBack, captureStatus, checkLost, onScreen, closeWindow, currentMonitorName, currentRect, isVisible, listMonitors, onMoveOrResize,
  placeForMeeting, resizeKeepingPosition, setCaptureExclusion, setResizable, showWindow, startResize,
  type CaptureReport, type CaptureStatus, type MonitorInfo,
} from './win';

const COMPACT = { w: 460, h: 196 };
const EXPANDED = { w: 480, h: 620 };
/** Meeting Mode: wide and short, so it can sit right under the webcam. */
export const MEETING = { w: 560, h: 250 };
const DENSITIES: { k: Density; label: string; short: string; tip: string }[] = [
  { k: 'full', label: 'Full script', short: 'Full', tip: 'Complete prepared sentences' },
  { k: 'prompts', label: 'Smart prompts', short: 'Prompts', tip: 'The opening of each paragraph, plus your reminders' },
  { k: 'keywords', label: 'Keywords', short: 'Keys', tip: 'Only names, numbers and essential words' },
];
const ANCHORS: { k: MeetingAnchor; label: string }[] = [
  { k: 'top-left', label: 'Left' }, { k: 'top-center', label: 'Centre' }, { k: 'top-right', label: 'Right' },
];
const MODES: { k: DisplayMode; label: string; tip: string }[] = [
  { k: 'focus', label: 'Focus', tip: 'Only the speaking script' },
  { k: 'presenter', label: 'Presenter', tip: 'Script, actions and reminders' },
  { k: 'full', label: 'Full', tip: 'Everything, including key points, what is coming up and the transition' },
];

/** The script's paragraphs on screen, numbered the same way in every script view. */
function paragraphs(body: HTMLElement): { para: number; el: Element }[] {
  const short = [...body.querySelectorAll<HTMLElement>('.sv-condensed > li[data-para]')];
  if (short.length) return short.map(el => ({ para: Number(el.dataset.para), el }));
  const script = body.querySelector('.sv-script');
  return script ? scriptBlocks(script).map((el, para) => ({ para, el })) : [];
}

// Changing the size and remembering it take turns. Otherwise a size read while the
// window is still changing is saved for the wrong view, and stays wrong.
const sizeTurn = serialQueue();

export function Prompter() {
  const [demoId, setDemoId] = useState(() => new URLSearchParams(location.search).get('demo') ?? '');
  const [meeting, setMeeting] = useState(() => new URLSearchParams(location.search).get('meeting') === '1');
  const meetingRef = useRef(meeting); meetingRef.current = meeting;
  /** panic hide: the script is not rendered at all while hidden */
  const [blank, setBlank] = useState(false);
  /** the same, but known at once: hotkeys still arrive while hidden, and must not turn the microphone on */
  const hidden = useRef(false);
  const [safety, setSafety] = useState<SafetyState | null>(null);
  const [capDetail, setCapDetail] = useState<string | null>(null);
  const [capNote, setCapNote] = useState<string | null>(null);
  const [mics, setMics] = useState<{ id: string; label: string }[]>([]);
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  /** the timer's reading when this section was opened */
  const [sectionMark, setSectionMark] = useState(0);
  /** where, and at what timer reading, this talk was started: it may be part-way through the script */
  const [talkStart, setTalkStart] = useState<TalkStart | null>(null);
  /** Read when a script opens, so the plan doesn't shift while you present. */
  const [pace, setPace] = useState(DEFAULT_PREFS.prompter.pace);
  const [demo, setDemo] = useState<Demo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [session, setSession] = useState<Session>({ current: 0, completed: [], history: [] });
  const [ready, setReady] = useState(false);
  const [capture, setCapture] = useState<CaptureStatus>('pending');
  const [shortcutIssue, setShortcutIssue] = useState<string | null>(null);
  const [panel, setPanel] = useState<null | 'display' | 'reference' | 'jump' | 'voice' | 'layout'>(null);
  /** the reference section on screen, and the line in it that was chosen */
  const [answer, setAnswer] = useState<{ id: string; text: string | null; nth: number } | null>(null);
  /** the search is open but Windows didn't give it the keyboard */
  const [needsClick, setNeedsClick] = useState(false);
  /** where the presenter was in the script when they opened a reference section */
  const scriptPlace = useRef<{ id: string; top: number; word: number; para: number; offset: number; view: Density } | null>(null);
  const [scrolling, setScrolling] = useState(false);
  const [scrollPaused, setScrollPaused] = useState(false);   // paused by the presenter (button / hotkey)
  const [hovering, setHovering] = useState(false);
  const [speaking, setSpeaking] = useState(true);            // from the silence monitor
  const [silenceErr, setSilenceErr] = useState<string | null>(null);
  /** the silence monitor's microphone went away, and hasn't been opened again */
  const [micLost, setMicLost] = useState(false);
  const [micTry, setMicTry] = useState(0);                   // goes up to open the microphone again after a loss
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [timer, setTimer] = useState({ start: Date.now(), pausedAt: 0 as number, offset: 0 });
  const [, tick] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  const manualUntil = useRef(0);
  const pp = prefs.prompter;
  const ppRef = useRef(pp); ppRef.current = pp;

  const run = useMemo(() => (demo ? runSections(demo) : []), [demo]);
  const refs = useMemo(() => (demo ? referenceSections(demo) : []), [demo]);
  const cur = Math.min(session.current, Math.max(0, run.length - 1));
  const section = run[cur];
  const next = run[cur + 1];
  const refSection = (answer && refs.find(s => s.id === answer.id)) || null; // none if it was deleted meanwhile
  const shownId = (refSection ?? section)?.id;
  const shownScript = (refSection ?? section)?.script ?? '';
  const density: Density = DENSITIES.some(d => d.k === pp.density) ? pp.density : 'full';
  const voice = useVoiceFollow({
    body, manualUntil, micId: pp.micId, hold: !!refSection,
    readingLine: meeting ? pp.meeting.readingLine : 0.3,
    layoutKey: `${shownId}|${shownScript.length}|${pp.mode}|${pp.expanded}|${!!demo}|${density}|${meeting}|${blank}`,
  });
  const voiceOn = voice.state === 'listening' || voice.state === 'loading';

  const applyCapture = useCallback((r: CaptureReport) => { setCapture(r.status); setCapDetail(r.detail ?? null); }, []);

  // ---------- loading ----------
  const loadDemo = useCallback(async (id: string, keepPlace = false) => {
    try {
      const d = await store.loadDemo(id);
      setDemo(prev => {
        if (keepPlace && prev) {
          // keep the presenter on the same section after edits in the main window
          const curId = runSections(prev)[session.current]?.id;
          const ni = runSections(d).findIndex(s => s.id === curId);
          if (ni >= 0 && ni !== session.current) setSession(s => ({ ...s, current: ni }));
        }
        return d;
      });
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }, [session.current]);

  useEffect(() => {
    (async () => {
      const p = await store.loadPrefs();
      setPrefs(p);
      setPace(p.prompter.pace);
      document.documentElement.dataset.theme = p.theme;
      const s = p.sessions[demoId];
      if (s) setSession({ current: s.current ?? 0, completed: s.completed ?? [], history: s.history ?? [] });
      await loadDemo(demoId);
      await restoreLayout(p, meetingRef.current);
      // protection is applied while the window is still hidden, before its first visible frame
      applyCapture(await setCaptureExclusion(p.prompter.captureExclusion));
      await showWindow();
      setReady(true);
      send({ type: 'prompter-state', open: true, demoId, meeting: meetingRef.current });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoId]);

  useEffect(() => subscribe(async e => {
    if (e.type === 'demo-updated' && e.id === demoId) loadDemo(demoId, true);
    if (e.type === 'prefs-changed') {
      const p = await store.loadPrefs();
      document.documentElement.dataset.theme = p.theme;
      setPrefs(old => {
        if (old.prompter.captureExclusion !== p.prompter.captureExclusion) setCaptureExclusion(p.prompter.captureExclusion).then(applyCapture);
        return p;
      });
    }
    if (e.type === 'prompter-load' && !!e.meeting !== meetingRef.current) {
      // switching between Meeting Mode and the normal teleprompter
      const p = await store.loadPrefs();
      setMeeting(!!e.meeting);
      await restoreLayout(p, !!e.meeting);
      send({ type: 'prompter-state', open: true, demoId: e.id, meeting: !!e.meeting });
    }
    if (e.type === 'prompter-load' && e.id !== demoId) {
      const p = await store.loadPrefs();
      setPace(p.prompter.pace);
      const s = p.sessions[e.id];
      setSession(s ? { current: s.current, completed: s.completed, history: s.history } : { current: 0, completed: [], history: [] });
      setTimer({ start: Date.now(), pausedAt: 0, offset: 0 });
      setAnswer(null); setPanel(null);
      setDemoId(e.id);
    }
  }), [demoId, loadDemo, applyCapture]);

  // ---------- panic hide, click-through and capture checks ----------
  useEffect(() => onBlank(b => { hidden.current = b; setBlank(b); if (b) { voiceStopRef.current(); setScrolling(false); setPanel(null); } }), []);
  useEffect(() => { safetyState().then(setSafety); return onSafety(setSafety); }, []);
  useEffect(() => {
    if (!ready || blank) return;
    // Windows can drop protection when a window is recreated or moves between displays;
    // the native side re-applies it, and we say so.
    const t = setInterval(async () => {
      if (!ppRef.current.captureExclusion) return;
      const r = await captureStatus();
      applyCapture(r);
      if (r.reapplied) setCapNote(r.status === 'excluded' ? 'Capture protection had dropped and was turned back on.' : 'Capture protection dropped and could not be fully restored. Check before sharing.');
    }, 4000);
    return () => clearInterval(t);
  }, [ready, blank, applyCapture]);
  // A monitor can be unplugged, or change scale during sleep, and leave the window
  // where nobody can reach it. Always-on-top and the hotkeys are checked natively (safety.rs).
  useEffect(() => {
    if (!ready || blank) return;
    let track: LostTrack | null | 'now' = 'now', busy = false, dead = false;
    const check = async () => {
      if (busy) return;
      busy = true;
      try {
        track = await checkLost(track);
        if (!isLost(track) || dead) return;
        track = null;
        const prefsNow = await store.loadPrefs(), p = prefsNow.prompter;
        // Meeting Mode goes back under the webcam; otherwise the saved place, or the middle of the main display.
        if (meetingRef.current) await restoreLayout(prefsNow, true);
        const back = meetingRef.current ? await bringBack(undefined, MEETING)
          : await bringBack(p.expanded ? p.expandedRect : p.compactRect, p.expanded ? EXPANDED : COMPACT);
        if (back) setCapNote('The teleprompter was off screen and has been moved back.');
      } catch { /* the next check tries again */ } finally { busy = false; }
    };
    check();
    const t = setInterval(check, 4000);
    return () => { dead = true; clearInterval(t); };
  }, [ready, blank]);
  useEffect(() => { if (!capNote) return; const t = setTimeout(() => setCapNote(null), 8000); return () => clearTimeout(t); }, [capNote]);

  // ---------- persistence ----------
  const savePrompter = useCallback((fn: (p: Prefs) => void) => {
    setPrefs(p => { const n = structuredClone(p); fn(n); return n; });
    updatePrefs(fn);
  }, []);

  useEffect(() => {
    if (!ready || !demoId) return;
    const t = setTimeout(() => updatePrefs(p => { p.sessions[demoId] = session; }), 300);
    return () => clearTimeout(t);
  }, [session, demoId, ready]);

  // remember window position/size per mode
  useEffect(() => {
    if (!ready) return;
    let t: number | undefined;
    let un: (() => void) | undefined;
    onMoveOrResize(() => {
      window.clearTimeout(t);
      t = window.setTimeout(() => sizeTurn(async () => {
        const r = await currentRect();
        if (!r || r.w < 80 || r.h < 60 || !(await isVisible())) return;
        if (meetingRef.current) {
          const monitor = await currentMonitorName();
          await updatePrefs(p => { p.prompter.meeting.rect = r; if (monitor) p.prompter.meeting.monitor = monitor; });
        } else await updatePrefs(p => { if (ppRef.current.expanded) p.prompter.expandedRect = r; else p.prompter.compactRect = r; });
      }).catch(() => {}), 450);
    }).then(u => { un = u; });
    return () => { window.clearTimeout(t); un?.(); };
  }, [ready]);

  // ---------- navigation ----------
  const go = useCallback((i: number, markDone = false) => {
    setSession(s => {
      if (!run.length) return s;
      const target = Math.max(0, Math.min(run.length - 1, i));
      if (target === s.current) return s;
      const doneId = run[s.current]?.id;
      return {
        current: target,
        completed: markDone && doneId && !s.completed.includes(doneId) ? [...s.completed, doneId] : s.completed,
        history: [...s.history.slice(-49), s.current],
      };
    });
    setAnswer(null);
    setPanel(null);
    body.current?.scrollTo({ top: 0 });
  }, [run]);
  const openAnswer = (a: Answer) => {
    const el = body.current;
    if (!refSection && section && el) {
      const box = el.getBoundingClientRect().top;
      const first = paragraphs(el).find(p => p.el.getBoundingClientRect().bottom > box + 1);
      scriptPlace.current = { id: section.id, top: el.scrollTop, word: voice.position(), para: first?.para ?? -1, offset: first ? first.el.getBoundingClientRect().top - box : 0, view: density };
    }
    setAnswer({ id: refs[a.section].id, text: a.text, nth: a.nth }); setPanel(null);
  };
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const from = (n: Element) => el.scrollTop + n.getBoundingClientRect().top - el.getBoundingClientRect().top;
    if (!refSection) {
      const place = scriptPlace.current;
      if (place?.id !== shownId || !place) return;
      // by paragraph, because the text size, window or script view may have changed meanwhile
      const line = place.para < 0 ? null : paragraphs(el).filter(p => p.para <= place.para).pop()?.el;
      el.scrollTo({ top: Math.round(line ? from(line) - (place.view === density ? place.offset : 0) : place.top) });
      return;
    }
    const line = answer?.text ? [...el.querySelectorAll('.rich')].flatMap(linesIn).filter(l => l.text === answer.text)[answer.nth]?.el : null;
    el.querySelectorAll('.answer-line').forEach(n => n.classList.remove('answer-line'));
    if (!line) { el.scrollTo({ top: 0 }); return; }
    line.classList.add('answer-line');
    el.scrollTo({ top: Math.max(0, from(line) - 8) });
  }, [answer, shownId, blank, pp.expanded, meeting]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (answer && !refSection) setAnswer(null); }, [answer, refSection]);
  useEffect(() => {
    const was = scriptPlace.current;
    if (!refSection) scriptPlace.current = null;
    voice.resetPosition(!refSection && was?.id === shownId ? was?.word : -1);
  }, [shownId]); // eslint-disable-line react-hooks/exhaustive-deps

  const nextSection = useCallback(() => go(session.current + 1, true), [go, session.current]);
  const prevSection = useCallback(() => go(session.current - 1), [go, session.current]);
  const back = () => {
    setSession(s => {
      if (!s.history.length) return s;
      const h = [...s.history];
      const target = h.pop()!;
      return { ...s, current: target, history: h };
    });
    setAnswer(null);
    body.current?.scrollTo({ top: 0 });
  };
  const toggleComplete = () => {
    const id = section?.id;
    if (!id) return;
    setSession(s => ({ ...s, completed: s.completed.includes(id) ? s.completed.filter(x => x !== id) : [...s.completed, id] }));
  };
  const restart = () => {
    setSession({ current: 0, completed: [], history: [] });
    setTimer({ start: Date.now(), pausedAt: 0, offset: 0 });
    setSectionMark(0);
    if (demo) setTalkStart(startOf(null, demo.id, run, 0, 0));
    setConfirmRestart(false);
    scriptPlace.current = null; // start at the top, even if an answer was open
    setAnswer(null);
    setPanel(null);
    body.current?.scrollTo({ top: 0 });
  };

  // ---------- display ----------
  const setFont = useCallback((d: number) => savePrompter(p => { p.prompter.fontSize = Math.max(14, Math.min(48, p.prompter.fontSize + d)); }), [savePrompter]);
  const scrollBy = useCallback((d: number) => body.current?.scrollBy({ top: d, behavior: 'smooth' }), []);
  const toggleExpanded = useCallback(() => sizeTurn(async () => {
    if (meetingRef.current) return; // Meeting Mode has one size of its own
    const r = await currentRect();
    const wasExpanded = ppRef.current.expanded;
    const p = await updatePrefs(pr => {
      if (r && r.w >= 80 && r.h >= 60) { if (wasExpanded) pr.prompter.expandedRect = r; else pr.prompter.compactRect = r; }
      pr.prompter.expanded = !wasExpanded;
    });
    ppRef.current = p.prompter; // the next turn may start before this is drawn
    setPrefs(p);
    setPanel(null);
    await resizeKeepingPosition(p.prompter.expanded ? p.prompter.expandedRect : p.prompter.compactRect, p.prompter.expanded ? EXPANDED : COMPACT);
  }), []);
  const voiceStop = voice.stop;
  const voiceStopRef = useRef(voiceStop); voiceStopRef.current = voiceStop;
  // Hiding goes through the native side (same path as the panic hotkey): blank, then hide.
  const hide = useCallback(async () => { hidden.current = true; voiceStop(); setBlank(true); await prompterVisibility('hide'); }, [voiceStop]);
  const toggleVisible = useCallback(async () => { if (await isVisible()) await hide(); else await prompterVisibility('show'); }, [hide]);
  // After the hotkey the keyboard is here while the search is open, and goes back when it closes.
  const searching = panel === 'reference';
  const searchNo = useRef(0); // so a late reply about the keyboard can't touch the next search
  useEffect(() => { if (searching) return () => { searchNo.current++; setNeedsClick(false); returnKeyboard().catch(() => {}); }; }, [searching]);
  const quickAnswers = () => {
    if (blank || !demo || !section) return; // hidden, or nothing to show it over
    if (searching) setPanel(null);
    else if (refSection) setAnswer(null);
    else {
      setPanel('reference');
      // with nothing to search there is no box to type in, so the keyboard stays where it is
      const mine = ++searchNo.current;
      const refused = () => { if (mine === searchNo.current && !document.hasFocus()) setNeedsClick(true); };
      if (refs.length) borrowKeyboard().then(ok => { if (!ok) refused(); }, refused);
    }
  };
  const setDensity = useCallback((d: Density) => savePrompter(p => { p.prompter.density = d; }), [savePrompter]);
  const cycleDensity = useCallback(() => {
    const i = DENSITIES.findIndex(d => d.k === ppRef.current.density);
    setDensity(DENSITIES[(i + 1) % DENSITIES.length].k);
  }, [setDensity]);
  const [ctError, setCtError] = useState<string | null>(null);
  const toggleClickThrough = useCallback(async () => {
    try { setCtError(null); await setClickThrough(!(safety?.clickThrough ?? false)); }
    catch (e) { setCtError(String(e)); }
  }, [safety]);
  const toggleVoice = () => {
    if (hidden.current) return;
    if (voiceOn) { voice.stop(); return; }
    if (!pp.voiceConsent) { setPanel('voice'); return; }
    setScrolling(false);
    voice.start();
  };
  const toggleVoiceRef = useRef(toggleVoice); toggleVoiceRef.current = toggleVoice;
  const setMode = (m: DisplayMode) => savePrompter(p => { p.prompter.mode = m; });
  const toggleLock = () => { const v = !pp.locked; savePrompter(p => { p.prompter.locked = v; }); setResizable(!v); };
  useEffect(() => { if (ready) setResizable(!pp.locked); }, [ready, pp.locked]);

  // ---------- shortcuts ----------
  const handlers = useRef<Record<keyof Shortcuts, () => void>>({} as Record<keyof Shortcuts, () => void>);
  handlers.current = {
    next: nextSection, previous: prevSection, toggleVisible, toggleExpanded,
    fontUp: () => setFont(2), fontDown: () => setFont(-2),
    scrollUp: () => scrollBy(-140), scrollDown: () => scrollBy(140),
    toggleVoice: () => toggleVoiceRef.current(),
    togglePause: () => togglePauseRef.current(),
    cycleDensity,
    quickAnswers,
    clickThrough: toggleClickThrough,
  };
  const sc = prefs.shortcuts;
  const scKey = JSON.stringify(sc) + pp.globalShortcuts + ready;
  useEffect(() => {
    if (!ready) return;
    // Registered natively, like hide/show and click-through (see lib/safety.ts), so
    // this page can never release a safety hotkey. Each press comes back as an event.
    const own = (Object.entries(sc) as [keyof Shortcuts, string][]).filter(([k]) => !NATIVE_SHORTCUTS.includes(k));
    const showFailed = (keys: string[]) => setShortcutIssue(keys.length ? `Not available (in use by another app or another Undercue shortcut): ${keys.map(prettyAccel).join(', ')}` : null);
    let cancelled = false;
    setPrompterShortcuts(pp.globalShortcuts ? own.map(([, keys]) => keys) : []).then(failed => { if (!cancelled) showFailed(failed); }).catch(() => {});
    const offPressed = onPrompterShortcut(keys => { const action = own.find(([, a]) => a === keys); if (action) handlers.current[action[0]]?.(); });
    const offFailed = onPrompterShortcutsFailed(showFailed);
    return () => { cancelled = true; offPressed(); offFailed(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scKey]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'F5' || (e.ctrlKey && !e.altKey && !e.shiftKey && /^[rp]$/i.test(e.key))) { e.preventDefault(); return; }
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const configured = (Object.entries(sc) as [keyof Shortcuts, string][]).find(([, acc]) => matches(e, acc));
      if (configured) {
        e.preventDefault();
        const native = NATIVE_SHORTCUTS.includes(configured[0]);
        if (!(isTauri() && (native ? safety?.[configured[0] === 'toggleVisible' ? 'panicRegistered' : 'clickRegistered'] : pp.globalShortcuts))) handlers.current[configured[0]]();
        return;
      }
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const map: Record<string, () => void> = {
        ' ': () => togglePauseRef.current(),
        ArrowRight: nextSection, PageDown: nextSection, ArrowLeft: prevSection, PageUp: prevSection,
        ArrowDown: () => scrollBy(90), ArrowUp: () => scrollBy(-90), '+': () => setFont(2), '=': () => setFont(2), '-': () => setFont(-2),
        Escape: () => (panel ? setPanel(null) : refSection ? setAnswer(null) : undefined),
      };
      const fn = map[e.key];
      if (fn) { e.preventDefault(); fn(); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [sc, pp.globalShortcuts, nextSection, prevSection, scrollBy, setFont, panel, refSection, safety]);

  // ---------- timer ----------
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 1000); return () => clearInterval(t); }, []);
  const readTimer = () => Math.max(0, ((timer.pausedAt || Date.now()) - timer.start - timer.offset) / 1000);
  const elapsed = readTimer();
  const toggleTimer = () => setTimer(t => (t.pausedAt ? { ...t, offset: t.offset + (Date.now() - t.pausedAt), pausedAt: 0 } : { ...t, pausedAt: Date.now() }));
  useLayoutEffect(() => { setSectionMark(readTimer()); }, [section?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (demo && section) setTalkStart(s => startOf(s, demo.id, run, cur, readTimer()));
  }, [demo, run, cur, Math.floor(elapsed)]); // eslint-disable-line react-hooks/exhaustive-deps
  const plan = useMemo(() => planTalk(run, pace), [run, pace]);
  const clock = talkClock(plan, talkStart ?? startOf(null, '', run, cur, elapsed), run, cur, elapsed);
  const keeping = pp.showTimer ? clock.keeping : null;
  const talkTime = timer.pausedAt ? 'paused' : clock.state;
  const timerText = `Time since you started${plan.planned ? `, of ${fmt(clock.limit)} planned${plan.total - clock.limit > 1 ? ' from the section you started at' : ''}. A section with no planned minutes counts as its estimated time` : ''}.${talkTime === 'soon' ? ' Your planned time is nearly up.' : talkTime === 'over' ? ' You are over your planned time.' : ''}${!plan.planned && plan.total ? ` The script takes about ${sayTime(plan.total)} to say.` : ''} Click to ${timer.pausedAt ? 'resume' : 'pause'}.`;
  const paceHint = hint('Ahead or behind', 'Compares the timer with the planned minutes of your sections. A section with none counts as its estimated time.');
  // Keep the measured pace. If it is changed in Settings meanwhile, or another script opens, measure afresh.
  const knownPace = useRef(pp.pace);
  const resetPace = voice.resetPace;
  useEffect(() => { resetPace(); }, [demoId, resetPace]);
  useEffect(() => {
    if (pp.pace !== knownPace.current) { knownPace.current = pp.pace; resetPace(); return; }
    const v = paceToSave(knownPace.current, voice.talkPace);
    if (v) { knownPace.current = v; savePrompter(p => { p.prompter.pace = v; }); }
  }, [pp.pace, voice.talkPace, savePrompter, resetPace]);

  // ---------- auto-scroll (manual scrolling always wins) ----------
  // Why auto-scroll is currently holding still (null = moving).
  const holdReason: string | null = !scrolling ? null
    : searching || refSection ? 'Paused while an answer is open'
    : scrollPaused ? 'Paused'
    : pp.pauseOnHover && hovering ? 'Paused while the pointer is over the text'
    : pp.pauseOnSilence && !silenceErr && !speaking ? 'Paused, waiting for you to speak'
    : null;
  const holdRef = useRef(holdReason); holdRef.current = holdReason;
  useEffect(() => {
    if (!scrolling) return;
    let raf = 0, last = performance.now(), acc = 0, factor = 0;
    const step = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      const el = body.current;
      // ease speed in and out (about 0.4 s) instead of jerking to a stop or start
      const target = holdRef.current || now < manualUntil.current ? 0 : 1;
      factor += (target - factor) * Math.min(1, dt * 7);
      if (el && factor > 0.01) {
        acc += ppRef.current.autoScrollSpeed * factor * dt;
        if (acc >= 1) { el.scrollTop += Math.floor(acc); acc -= Math.floor(acc); }
        if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) { setScrolling(false); return; }
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [scrolling]);

  // Microphone volume monitor for "pause when I stop talking" (auto-scroll only).
  useEffect(() => {
    if (!scrolling || !pp.pauseOnSilence || voiceOn) { setSpeaking(true); setSilenceErr(null); setMicLost(false); setMicTry(0); return; }
    // A lost microphone pauses the script: it must not start moving by itself while the presenter is silent.
    const m = new SilenceMonitor(setSpeaking, (msg, lost) => { setSilenceErr(msg); if (lost) { setMicLost(true); setScrollPaused(true); } }, ppRef.current.micId);
    setSpeaking(false);
    m.start().then(on => {
      // Trying again after a loss: only a microphone that opens ends the pause.
      if (on && micTry) { setSilenceErr(null); setMicLost(false); setScrollPaused(false); }
    });
    return () => m.stop();
  }, [scrolling, pp.pauseOnSilence, voiceOn, micTry]);

  const togglePause = () => {
    if (hidden.current) return;
    if (voiceOn) { voice.setPaused(!voice.paused); return; }
    if (!scrolling) { voice.stop(); setScrolling(true); setScrollPaused(false); return; }
    setScrollPaused(p => !p);
  };
  const togglePauseRef = useRef(togglePause); togglePauseRef.current = togglePause;
  const setSpeed = (d: number) => savePrompter(p => { p.prompter.autoScrollSpeed = Math.max(5, Math.min(120, p.prompter.autoScrollSpeed + d)); });
  const onManual = () => { manualUntil.current = performance.now() + 2500; };

  // ---------- render ----------
  const style = {
    '--p-font': `${pp.fontSize}px`, '--p-line': pp.lineHeight, '--p-alpha': `${Math.round(pp.opacity * 100)}%`,
  } as React.CSSProperties;

  // Panic hide: nothing of the script is rendered while hidden.
  if (blank) return <div className="prompter p-blanked" aria-hidden="true" />;
  if (error) return <Shell style={style}><div className="p-error"><Icon name="alert" /> {error}<button className="p-btn" onClick={closeWindow}>Close</button></div></Shell>;
  if (!demo || !section) return <Shell style={style}><div className="p-error">{demo ? 'This script has no run-through sections.' : 'Loading…'}</div></Shell>;

  const shown = refSection ?? section;
  const isDone = session.completed.includes(section.id);
  const progressPct = run.length > 1 ? (cur / (run.length - 1)) * 100 : 100;

  // A plain function, not a component: a component made here would be rebuilt every second.
  const progress = (big?: boolean) => (
    <div className={`p-track${big ? ' big' : ''}`} role="list" aria-label="Progress">
      {run.map((s, i) => (
        <button key={s.id} role="listitem" aria-label={`${i + 1}. ${s.title}`} {...hint(`${i + 1}. ${s.title}`, session.completed.includes(s.id) ? 'Done. Click to go to this section.' : 'Click to go to this section.')}
          className={`seg-${i === cur ? 'cur' : session.completed.includes(s.id) ? 'done' : 'todo'}${s.optional ? ' opt' : ''}`}
          onClick={() => go(i)} aria-current={i === cur} />
      ))}
    </div>
  );

  const loadDevices = () => { listMics().then(setMics).catch(() => {}); listMonitors().then(setMonitors).catch(() => {}); };
  const openPanel = (k: NonNullable<typeof panel>) => { if (k === 'layout' || k === 'display') loadDevices(); setPanel(p => (p === k ? null : k)); };
  const placeAt = async (anchor: MeetingAnchor, monitor = pp.meeting.monitor) => {
    savePrompter(p => { p.prompter.meeting.anchor = anchor; p.prompter.meeting.monitor = monitor; });
    const r = await placeForMeeting(anchor, monitor, MEETING);
    if (r) updatePrefs(p => { p.prompter.meeting.rect = r; });
  };
  const secElapsed = Math.max(0, elapsed - sectionMark);
  const sectionTime = timeState(secElapsed, (section.minutes ?? 0) * 60);
  const sectionHint = `${fmt(secElapsed)} spent on this section, of ${section.minutes} min planned.${sectionTime === 'soon' ? ' The time is nearly up.' : sectionTime === 'over' ? ' You are over the time.' : ''}`;

  const hideText = `Hides the teleprompter at once. ${safety?.panicRegistered ? `${prettyAccel(sc.toggleVisible)} shows it again.` : 'To show it again, use the main Undercue window or its tray icon.'}`;

  // render helpers (plain functions, not components, so inputs keep focus across the 1-second timer re-render)
  const densitySeg = (small?: boolean) => (
    <div className={`p-modes density${small ? ' small' : ''}`} role="tablist" aria-label={`Script view (${prettyAccel(sc.cycleDensity)})`}>
      {DENSITIES.map(d => <button key={d.k} role="tab" aria-selected={density === d.k} className={density === d.k ? 'on' : ''}
        {...hint(d.label, `${d.tip}. ${prettyAccel(sc.cycleDensity)} switches view.`)} onClick={() => setDensity(d.k)}>{small ? d.short : d.label}</button>)}
    </div>
  );

  /** Auto-scroll's state. The small views have room for it only when something is wrong with the microphone. */
  const scrollStrip = (small?: boolean) => {
    if (!scrolling || (small && !silenceErr)) return null;
    return (
      <div className={`p-scroll${holdReason ? ' held' : ''}${micLost ? ' lost' : ''}`}>
        <button className="p-icon" onClick={togglePause} {...iconHint(scrollPaused ? 'Resume' : 'Pause', `${scrollPaused ? 'Starts' : 'Stops'} the script scrolling (${prettyAccel(sc.togglePause)}).`)}><Icon name={scrollPaused ? 'play' : 'pause'} size={13} /></button>
        <span className="p-scroll-state" role={silenceErr ? 'status' : undefined}>{micLost ? `${silenceErr} ${holdReason ?? 'Scrolling without it'}` : silenceErr ?? holdReason ?? 'Auto-scrolling'}</span>
        {micLost && <button className="p-icon" onClick={() => setMicTry(n => n + 1)} {...iconHint('Use the microphone again', 'Auto-scroll goes back to waiting while you are silent.')}><Icon name="mic" size={13} /></button>}
        {!small && <>
          <button className="p-icon" onClick={() => setSpeed(-4)} {...iconHint('Slower', 'Slows down auto-scroll.')}><Icon name="minus" size={12} /></button>
          <b>{pp.autoScrollSpeed}</b>
          <button className="p-icon" onClick={() => setSpeed(4)} {...iconHint('Faster', 'Speeds up auto-scroll.')}><Icon name="plus" size={12} /></button>
        </>}
      </div>
    );
  };

  const deviceAndSafety = () => (
    <>
      <label className="p-ctl"><span>Microphone</span>
        <select value={pp.micId ?? ''} onChange={e => { const v = e.target.value || undefined; savePrompter(p => { p.prompter.micId = v; }); if (voiceOn) { voice.stop(); } }}>
          <option value="">System default</option>
          {mics.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </label>
      {mics.length > 0 && mics.every(m => /^Microphone \d+$/.test(m.label)) && <p className="p-note">Microphone names appear after you have turned voice following on once.</p>}
      <label className="p-check"><input type="checkbox" checked={pp.captureExclusion} onChange={async e => { const v = e.target.checked; savePrompter(p => { p.prompter.captureExclusion = v; }); applyCapture(await setCaptureExclusion(v)); }} />Hide from screen capture</label>
      <p className="p-note"><CaptureText status={capture} />{capDetail ? <><br /><span className="p-detail">{capDetail}</span></> : null}</p>
      <label className={`p-check${safety?.clickRegistered ? '' : ' disabled'}`}>
        <input type="checkbox" checked={!!safety?.clickThrough} disabled={!safety?.clickRegistered} onChange={toggleClickThrough} />
        Click-through: clicks pass to the app behind ({prettyAccel(sc.clickThrough)} turns it off)
      </label>
      {!safety?.clickRegistered && isTauri() && <p className="p-note warn">Click-through is unavailable because {prettyAccel(sc.clickThrough)} could not be registered. Choose another shortcut in Settings.</p>}
      {ctError && <p className="p-note warn">{ctError}</p>}
      {safety && !safety.panicRegistered && isTauri() && <p className="p-note warn">The panic hotkey {prettyAccel(sc.toggleVisible)} is not available. Use the hide button here or in the main Undercue window.</p>}
    </>
  );

  const answersButton = () => refs.length > 0 && (
    <button className={`p-icon${searching || refSection ? ' on' : ''}`} {...iconHint('Quick answers', `Searches your cheat sheets, Q&A and checklists (${prettyAccel(sc.quickAnswers)}).`)} onClick={() => setPanel(p => (p === 'reference' ? null : 'reference'))}><Icon name="book" size={14} /></button>
  );
  const answersPanel = () => searching && (
    <Panel onClose={() => setPanel(null)} title="Quick answers"><Answers refs={refs} needsClick={needsClick} onTyping={() => setNeedsClick(false)} onChoose={openAnswer} onClose={() => setPanel(null)} /></Panel>
  );
  const backBar = () => refSection && (
    <button className="p-answer-back" {...hint('Back to the script', `Returns to where you were (${prettyAccel(sc.quickAnswers)}).`)} onClick={() => setAnswer(null)}>
      <Icon name="chevronLeft" size={12} /><span>Back to {cur + 1}. {section.title}</span><span className="p-spacer" /><span>{prettyAccel(sc.quickAnswers)}</span>
    </button>
  );

  // ---------- meeting ----------
  if (meeting) {
    const reminder = firstLine(section.reminders);
    return (
      <Shell style={style} compact meeting locked={pp.locked} clickThrough={!!safety?.clickThrough}>
        <div className="p-head" data-tauri-drag-region={!pp.locked || undefined}>
          <span className="p-count" data-tauri-drag-region={!pp.locked || undefined}>{cur + 1}<span>/{run.length}</span></span>
          <span className="p-title" data-tauri-drag-region={!pp.locked || undefined} {...hint(section.title)}>{section.title}</span>
          {pp.showTimer && (
            <button className={`p-timer small ${talkTime}`} onClick={toggleTimer} {...hint('Timer', timerText)}>
              {timer.pausedAt ? <Icon name="pause" size={11} /> : null}{fmt(elapsed)}
            </button>
          )}
          <CaptureChip status={capture} small />
          {densitySeg(true)}
          {answersButton()}
          <button className={`p-icon voice ${voice.state}`} onClick={toggleVoice} {...iconHint(voiceOn ? 'Stop voice following' : 'Voice following', voiceOn ? `Turns the microphone off (${prettyAccel(sc.toggleVoice)}).` : `Uses your microphone to scroll as you speak (${prettyAccel(sc.toggleVoice)}).`)} aria-pressed={voiceOn}><Icon name={voiceOn ? 'mic' : 'micOff'} size={14} /></button>
          <button className={`p-icon${panel === 'layout' ? ' on' : ''}`} {...iconHint('Meeting layout', 'Position, text size, microphone and screen-sharing privacy.')} onClick={() => openPanel('layout')}><Icon name="settings" size={14} /></button>
          <button className="p-icon" {...iconHint('Hide', hideText)} onClick={hide}><Icon name="eyeOff" size={14} /></button>
          <button className="p-icon" {...iconHint('End Meeting Mode', 'Closes the teleprompter. Your script and place are saved.')} onClick={closeWindow}><Icon name="close" size={14} /></button>
        </div>
        {backBar()}
        {!refSection && (reminder || section.minutes || keeping) && (
          <div className={`p-remind ${sectionTime}`} {...(reminder ? hint('Reminder', reminder) : {})}>
            {reminder && <><Icon name="alert" size={12} /><span className="p-remind-text">{reminder}</span></>}
            <span className="p-spacer" />
            {keeping && <span className={`p-keeping ${keeping.state}`} {...paceHint}>{keeping.text}</span>}
            {section.minutes ? <span className="p-remind-time" {...hint('Planned time', sectionHint)}>{fmt(secElapsed)} / {section.minutes} min</span> : null}
          </div>
        )}
        {capNote && <div className="p-voice error"><Icon name="shield" size={13} /><span>{capNote}</span></div>}
        <div className={`p-body compact meeting align-${pp.meeting.align}`} ref={body} onWheel={onManual} onPointerDown={onManual}
          style={{ '--p-reading': `${Math.round(pp.meeting.readingLine * 100)}%` } as React.CSSProperties}
          onPointerEnter={() => setHovering(true)} onPointerLeave={() => setHovering(false)}>
          {refSection ? <SectionView s={refSection} mode="full" /> : <SectionView s={section} mode="focus" density={density} hideReminders />}
        </div>
        <VoiceStrip voice={voice} show={false} nextKey={prettyAccel(sc.next)} hasNext={!!next && !refSection} pauseKey={prettyAccel(sc.togglePause)} />
        {scrollStrip(true)}
        <div className="p-foot compact">
          <button className="p-icon" {...iconHint('Previous section', `Goes back one section (${prettyAccel(sc.previous)}).`)} onClick={prevSection} disabled={cur === 0}><Icon name="chevronLeft" /></button>
          {progress()}
          <button className={`p-icon next${voice.nearEnd && next ? ' nudge' : ''}`} {...iconHint('Next section', next ? `Goes to “${next.title}” (${prettyAccel(sc.next)}).` : 'This is the last section.')} onClick={nextSection} disabled={!next}><Icon name="chevronRight" /></button>
        </div>
        {answersPanel()}
        {panel === 'layout' && (
          <Panel onClose={() => setPanel(null)} title="Meeting layout">
            <div className="p-ctl"><span>Under webcam</span>
              <div className="p-modes small">{ANCHORS.map(a => <button key={a.k} className={pp.meeting.anchor === a.k ? 'on' : ''} onClick={() => placeAt(a.k)}>{a.label}</button>)}</div>
            </div>
            {monitors.length > 1 && (
              <label className="p-ctl"><span>Display</span>
                <select value={pp.meeting.monitor ?? monitors.find(m => m.primary)?.name ?? ''} onChange={e => placeAt(pp.meeting.anchor, e.target.value)}>
                  {monitors.map(m => <option key={m.name} value={m.name}>{m.label}</option>)}
                </select>
              </label>
            )}
            <div className="p-ctl"><span>Text</span>
              <div className="p-modes small">
                <button className={pp.meeting.align === 'left' ? 'on' : ''} onClick={() => savePrompter(p => { p.prompter.meeting.align = 'left'; })}>Left</button>
                <button className={pp.meeting.align === 'center' ? 'on' : ''} onClick={() => savePrompter(p => { p.prompter.meeting.align = 'center'; })}>Centred</button>
              </div>
            </div>
            <div className="p-ctl"><span>Text size</span><button className="p-icon" onClick={() => setFont(-2)} {...iconHint('Smaller text', `Makes the script text smaller (${prettyAccel(sc.fontDown)}).`)}><Icon name="minus" size={13} /></button><b>{pp.fontSize}</b><button className="p-icon" onClick={() => setFont(2)} {...iconHint('Larger text', `Makes the script text larger (${prettyAccel(sc.fontUp)}).`)}><Icon name="plus" size={13} /></button></div>
            <RangeCtl label="Reading line" min={15} max={60} step={1} value={Math.round(pp.meeting.readingLine * 100)} fmt={v => `${v}%`} onChange={v => savePrompter(p => { p.prompter.meeting.readingLine = v / 100; })} />
            <RangeCtl label="Background" min={30} max={100} step={1} value={Math.round(pp.opacity * 100)} fmt={v => `${v}%`} onChange={v => savePrompter(p => { p.prompter.opacity = v / 100; })} />
            <label className="p-check"><input type="checkbox" checked={pp.locked} onChange={toggleLock} />Lock position and size</label>
            <label className="p-check"><input type="checkbox" checked={pp.showTimer} onChange={e => { const on = e.target.checked; savePrompter(p => { p.prompter.showTimer = on; }); }} />Show timer</label>
            <div className="p-panel-sep" />
            {deviceAndSafety()}
            <p className="p-note">Undercue reopens Meeting Mode where you left it. Drag the top bar to move it, or the corner to resize.</p>
            <p className="p-note">Keys: {refs.length > 0 && <>{prettyAccel(sc.quickAnswers)} quick answers · </>}{prettyAccel(sc.toggleVisible)} hide/show · {prettyAccel(sc.next)} / {prettyAccel(sc.previous)} next/previous · {prettyAccel(sc.cycleDensity)} script view · {prettyAccel(sc.toggleVoice)} voice · {prettyAccel(sc.togglePause)} pause · {prettyAccel(sc.scrollDown)} / {prettyAccel(sc.scrollUp)} scroll.</p>
            {shortcutIssue && <p className="p-note warn">{shortcutIssue}</p>}
          </Panel>
        )}
        {panel === 'voice' && <VoiceConsent onCancel={() => setPanel(null)} onStart={() => { savePrompter(p => { p.prompter.voiceConsent = true; }); setPanel(null); setScrolling(false); voice.start(); }} />}
        {!pp.locked && <div className="p-grip" onMouseDown={startResize} aria-hidden="true" />}
      </Shell>
    );
  }

  // ---------- compact ----------
  if (!pp.expanded) {
    return (
      <Shell style={style} compact locked={pp.locked}>
        <div className="p-head" data-tauri-drag-region={!pp.locked || undefined}>
          <span className="p-count" data-tauri-drag-region={!pp.locked || undefined}>{cur + 1}<span>/{run.length}</span></span>
          <span className="p-title" data-tauri-drag-region={!pp.locked || undefined} {...hint(section.title)}>{section.title}</span>
          <CaptureChip status={capture} small />
          {answersButton()}
          <button className={`p-icon voice ${voice.state}`} onClick={toggleVoice} {...iconHint(voiceOn ? 'Stop voice following' : 'Voice following', voiceOn ? `Turns the microphone off (${prettyAccel(sc.toggleVoice)}).` : `Uses your microphone to scroll as you speak (${prettyAccel(sc.toggleVoice)}).`)} aria-pressed={voiceOn}><Icon name={voiceOn ? 'mic' : 'micOff'} size={14} /></button>
          <button className="p-icon" {...iconHint('Expand', `Shows the full teleprompter with all its controls (${prettyAccel(sc.toggleExpanded)}).`)} onClick={toggleExpanded}><Icon name="expand" size={14} /></button>
          <button className="p-icon" {...iconHint('Hide', hideText)} onClick={hide}><Icon name="eyeOff" size={14} /></button>
        </div>
        {backBar()}
        <div className="p-body compact" ref={body} onWheel={onManual} onPointerDown={onManual}
          onPointerEnter={() => setHovering(true)} onPointerLeave={() => setHovering(false)}>
          {refSection ? <SectionView s={refSection} mode="full" /> : <SectionView s={section} mode="focus" density={density} />}
        </div>
        {(voice.state === 'error' || voice.state === 'loading') && <VoiceStrip voice={voice} show={false} nextKey={prettyAccel(sc.next)} hasNext={!!next} />}
        {scrollStrip(true)}
        <div className="p-foot compact">
          <button className="p-icon" {...iconHint('Previous section', `Goes back one section (${prettyAccel(sc.previous)}).`)} onClick={prevSection} disabled={cur === 0}><Icon name="chevronLeft" /></button>
          {progress()}
          <button className={`p-icon next${voice.nearEnd && next ? ' nudge' : ''}`} {...iconHint('Next section', next ? `Goes to “${next.title}” (${prettyAccel(sc.next)}).` : 'This is the last section.')} onClick={nextSection} disabled={!next}><Icon name="chevronRight" /></button>
        </div>
        {answersPanel()}
        {panel === 'voice' && <VoiceConsent onCancel={() => setPanel(null)} onStart={() => { savePrompter(p => { p.prompter.voiceConsent = true; }); setPanel(null); setScrolling(false); voice.start(); }} />}
        {!pp.locked && <div className="p-grip" onMouseDown={startResize} aria-hidden="true" />}
      </Shell>
    );
  }

  // ---------- expanded ----------
  return (
    <Shell style={style} locked={pp.locked} clickThrough={!!safety?.clickThrough}>
      <div className="p-head" data-tauri-drag-region={!pp.locked || undefined}>
        <span className="p-demo" data-tauri-drag-region={!pp.locked || undefined} {...hint(demo.name)}>{demo.name}</span>
        {pp.showTimer && (
          <button className={`p-timer ${talkTime}`} onClick={toggleTimer} {...hint('Timer', timerText)}>
            <Icon name={timer.pausedAt ? 'pause' : 'timer'} size={12} />{fmt(elapsed)}{plan.planned ? <span className="p-planned">/ {fmt(clock.limit)}</span> : null}
          </button>
        )}
        <CaptureChip status={capture} />
        <span className="p-spacer" data-tauri-drag-region={!pp.locked || undefined} />
        <button className={`p-icon${panel === 'display' ? ' on' : ''}`} {...iconHint('Display settings', 'Text size, background, microphone and screen-sharing privacy.')} onClick={() => openPanel('display')}><Icon name="text" size={14} /></button>
        <button className={`p-icon${pp.locked ? ' on' : ''}`} {...iconHint(pp.locked ? 'Unlock position' : 'Lock position', pp.locked ? 'Lets you move and resize the teleprompter again.' : 'Stops the teleprompter being moved or resized by accident.')} onClick={toggleLock}><Icon name={pp.locked ? 'lock' : 'unlock'} size={14} /></button>
        <button className="p-icon" {...iconHint('Collapse', `Shrinks to a small teleprompter with only the script (${prettyAccel(sc.toggleExpanded)}).`)} onClick={toggleExpanded}><Icon name="collapse" size={14} /></button>
        <button className="p-icon" {...iconHint('Hide', hideText)} onClick={hide}><Icon name="eyeOff" size={14} /></button>
        <button className="p-icon" {...iconHint('Close teleprompter', 'Closes the teleprompter. Your script and place are saved.')} onClick={closeWindow}><Icon name="close" size={14} /></button>
      </div>

      <div className="p-nav">
        {progress(true)}
        <div className="p-section-head">
          <button className="p-jump" onClick={() => setPanel(p => (p === 'jump' ? null : 'jump'))} {...hint('Jump to section', 'Lists every section so you can go straight to one.')}>
            <span className="p-count">{refSection ? <Icon name="book" size={13} /> : <>{cur + 1}<span>/{run.length}</span></>}</span>
            <span className="p-title big">{shown.title}</span>
            <Icon name="chevronDown" size={14} />
          </button>
          <div className="p-badges">
            {!refSection && section.optional && <span className="p-badge">Optional</span>}
            {!refSection && section.minutes ? <span className={`p-badge ${sectionTime}`} {...hint('Planned time', sectionHint)}>~{section.minutes} min</span> : null}
            {!refSection && keeping && <span className={`p-badge p-keeping ${keeping.state}`} {...paceHint}>{keeping.text}</span>}
            {!refSection && isDone && <span className="p-badge done"><Icon name="check" size={11} />Done</span>}
            {refSection && <button className="p-badge back" {...hint('Back to the script', `Returns to where you were (${prettyAccel(sc.quickAnswers)}).`)} onClick={() => setAnswer(null)}>Back to {cur + 1}. {section.title}</button>}
          </div>
          {answersButton()}
        </div>
        <div className="p-modes" role="tablist" aria-label="Display mode">
          {MODES.map(m => <button key={m.k} role="tab" aria-selected={pp.mode === m.k} className={pp.mode === m.k ? 'on' : ''} {...hint(m.label, `${m.tip}.`)} onClick={() => setMode(m.k)}>{m.label}</button>)}
        </div>
        {densitySeg()}
      </div>
      {capNote && <div className="p-voice error"><Icon name="shield" size={13} /><span>{capNote}</span></div>}

      <div className={`p-body${refSection ? ' ref' : ''}`} ref={body} onWheel={onManual} onPointerDown={onManual} onTouchStart={onManual}
        onPointerEnter={() => setHovering(true)} onPointerLeave={() => setHovering(false)}>
        <SectionView s={shown} next={refSection ? undefined : next} mode={refSection ? 'full' : pp.mode} density={refSection ? 'full' : density} />
      </div>

      <VoiceStrip voice={voice} show={pp.showHeard} nextKey={prettyAccel(sc.next)} hasNext={!!next && !refSection} pauseKey={prettyAccel(sc.togglePause)} />
      {scrollStrip()}
      <div className="p-foot">
        <button className="p-btn" onClick={prevSection} disabled={cur === 0} {...hint('Previous section', `Goes back one section (${prettyAccel(sc.previous)}).`)}><Icon name="chevronLeft" size={15} />Prev</button>
        <button className="p-icon" onClick={back} disabled={!session.history.length} {...iconHint('Go back', 'Returns to the section you were on before.')}><Icon name="history" size={15} /></button>
        <button className={`p-icon${isDone ? ' on done' : ''}`} onClick={toggleComplete} {...iconHint(isDone ? 'Mark as not done' : 'Mark as done', isDone ? 'Removes the tick from this section.' : 'Ticks this section off in the progress bar.')}><Icon name="check" size={15} /></button>
        <button className={`p-icon${scrolling ? ' on' : ''}`} onClick={() => { if (!scrolling) { voice.stop(); setScrollPaused(false); } setScrolling(s => !s); }} {...iconHint(scrolling ? 'Stop auto-scroll' : 'Auto-scroll', scrolling ? 'Stops the script scrolling by itself.' : 'Scrolls the script by itself at a steady speed.')}><Icon name="scroll" size={15} /></button>
        <button className={`p-icon voice ${voice.state}`} onClick={toggleVoice}
          {...iconHint(voiceOn ? 'Stop voice following' : 'Voice following', voiceOn ? `Turns the microphone off (${prettyAccel(sc.toggleVoice)}).` : `Uses your microphone to scroll as you speak (${prettyAccel(sc.toggleVoice)}).`)} aria-pressed={voiceOn}>
          <Icon name={voiceOn ? 'mic' : 'micOff'} size={15} />
        </button>
        <span className="p-spacer" />
        <button className={`p-btn primary${voice.nearEnd && next ? ' nudge' : ''}`} onClick={nextSection} disabled={!next} {...hint('Next section', next ? `Goes to “${next.title}” (${prettyAccel(sc.next)}).` : 'This is the last section.')}>
          <span className="p-next-label">{next ? next.title : 'Last section'}</span><Icon name="chevronRight" size={15} />
        </button>
      </div>
      <div className="p-progress-line" style={{ width: `${progressPct}%` }} />

      {panel === 'jump' && (
        <Panel onClose={() => setPanel(null)} title="Jump to section">
          {run.map((s, i) => (
            <button key={s.id} className={`p-row${i === cur ? ' cur' : ''}`} onClick={() => go(i)}>
              <span className={`p-row-dot ${session.completed.includes(s.id) ? 'done' : i === cur ? 'cur' : ''}`}>{session.completed.includes(s.id) ? <Icon name="check" size={10} /> : i + 1}</span>
              <span className="p-row-title">{s.title}</span>{s.optional && <span className="p-badge">Optional</span>}
            </button>
          ))}
          <div className="p-panel-sep" />
          {confirmRestart ? (
            <div className="p-confirm"><span>Restart from section 1 and reset the timer?</span><button className="p-btn" onClick={() => setConfirmRestart(false)}>Cancel</button><button className="p-btn primary" onClick={restart}>Restart</button></div>
          ) : (
            <button className="p-row" onClick={() => setConfirmRestart(true)}><Icon name="restart" size={14} /><span className="p-row-title">Restart from the beginning…</span></button>
          )}
        </Panel>
      )}
      {answersPanel()}
      {panel === 'voice' && <VoiceConsent onCancel={() => setPanel(null)} onStart={() => { savePrompter(p => { p.prompter.voiceConsent = true; }); setPanel(null); setScrolling(false); voice.start(); }} />}
      {panel === 'display' && (
        <Panel onClose={() => setPanel(null)} title="Display">
          <div className="p-ctl"><span>Text size</span><button className="p-icon" onClick={() => setFont(-2)} {...iconHint('Smaller text', `Makes the script text smaller (${prettyAccel(sc.fontDown)}).`)}><Icon name="minus" size={13} /></button><b>{pp.fontSize}</b><button className="p-icon" onClick={() => setFont(2)} {...iconHint('Larger text', `Makes the script text larger (${prettyAccel(sc.fontUp)}).`)}><Icon name="plus" size={13} /></button></div>
          <RangeCtl label="Line spacing" min={1.2} max={2.2} step={0.05} value={pp.lineHeight} fmt={v => v.toFixed(2)} onChange={v => savePrompter(p => { p.prompter.lineHeight = v; })} />
          <RangeCtl label="Background" min={30} max={100} step={1} value={Math.round(pp.opacity * 100)} fmt={v => `${v}%`} onChange={v => savePrompter(p => { p.prompter.opacity = v / 100; })} />
          <RangeCtl label="Scroll speed" min={5} max={120} step={1} value={pp.autoScrollSpeed} fmt={v => `${v}`} onChange={v => savePrompter(p => { p.prompter.autoScrollSpeed = v; })} />
          <label className="p-check"><input type="checkbox" checked={pp.showTimer} onChange={e => { const on = e.target.checked; savePrompter(p => { p.prompter.showTimer = on; }); }} />Show timer</label>
          <label className="p-check"><input type="checkbox" checked={pp.pauseOnHover} onChange={e => { const on = e.target.checked; savePrompter(p => { p.prompter.pauseOnHover = on; }); }} />Auto-scroll: pause while the pointer is over the text</label>
          <label className="p-check"><input type="checkbox" checked={pp.pauseOnSilence} onChange={e => { const on = e.target.checked; savePrompter(p => { p.prompter.pauseOnSilence = on; }); }} />Auto-scroll: pause when I stop talking (microphone volume only)</label>
          <label className="p-check"><input type="checkbox" checked={pp.showHeard} onChange={e => { const on = e.target.checked; savePrompter(p => { p.prompter.showHeard = on; }); }} />Voice following: show what Undercue hears</label>
          <div className="p-panel-sep" />
          {deviceAndSafety()}
          {shortcutIssue && <p className="p-note warn">{shortcutIssue}</p>}
          <p className="p-note">Shortcuts: {refs.length > 0 && <>{prettyAccel(sc.quickAnswers)} quick answers · </>}{prettyAccel(sc.next)} next · {prettyAccel(sc.previous)} previous · {prettyAccel(sc.toggleVisible)} hide/show · {prettyAccel(sc.toggleExpanded)} expand · {prettyAccel(sc.cycleDensity)} script view · {prettyAccel(sc.toggleVoice)} voice · {prettyAccel(sc.togglePause)} pause/resume.</p>
        </Panel>
      )}
      {!pp.locked && <div className="p-grip" onMouseDown={startResize} aria-hidden="true" />}
    </Shell>
  );
}

function VoiceStrip({ voice, show, nextKey, hasNext, pauseKey }: { voice: ReturnType<typeof useVoiceFollow>; show: boolean; nextKey: string; hasNext: boolean; pauseKey?: string }) {
  if (voice.state === 'off') return null;
  if (voice.state === 'listening' && voice.paused) return (
    <div className="p-voice paused">
      <button className="p-icon" onClick={() => voice.setPaused(false)} {...iconHint('Resume', 'Undercue follows your voice again.')}><Icon name="play" size={13} /></button>
      <span>Paused. Undercue is not following you{pauseKey ? ` (${pauseKey} to resume)` : ''}</span>
    </div>
  );
  if (voice.state === 'error') return <div className="p-voice error"><Icon name="alert" size={13} /><span>{voice.message}</span></div>;
  if (voice.state === 'loading') return <div className="p-voice"><span className="p-mic-dot loading" /><span>{voice.message ?? 'Starting…'}</span></div>;
  return (
    <div className={`p-voice${voice.offScript ? ' off' : ''}`} aria-live="polite">
      <span className="p-mic-dot" style={{ transform: `scale(${1 + voice.level * 0.8})` }} />
      {voice.nearEnd && hasNext
        ? <span className="p-voice-end">End of section. Press Next ({nextKey})</span>
        : voice.offScript
          ? <span className="p-heard">Off script. Holding your place until you return to it</span>
          : <span className="p-heard">{show ? (voice.heard.length ? voice.heard.join(' ') : 'Listening…') : 'Listening'}</span>}
      {voice.wpm > 0 && <span className="p-pace" {...hint('Current pace', 'How fast you are going through the script just now, in words per minute.')}>{voice.wpm} wpm</span>}
    </div>
  );
}

function Shell({ children, style, compact, locked, meeting, clickThrough }: { children: React.ReactNode; style: React.CSSProperties; compact?: boolean; locked?: boolean; meeting?: boolean; clickThrough?: boolean }) {
  return (
    <div className={`prompter${compact ? ' is-compact' : ''}${locked ? ' is-locked' : ''}${meeting ? ' is-meeting' : ''}${clickThrough ? ' is-click-through' : ''}`} style={style}>
      {children}
      {clickThrough && <div className="p-ct-badge" aria-hidden="true">Click-through on</div>}
    </div>
  );
}

function VoiceConsent({ onCancel, onStart }: { onCancel: () => void; onStart: () => void }) {
  return (
    <Panel onClose={onCancel} title="Voice following">
      <div className="p-voice-info">
        <p>Undercue listens through your microphone and follows your place in the <b>speaking script</b>: words you have said fade, and the next line stays in view.</p>
        <ul>
          <li><b>Offline:</b> speech is recognised on this computer. Audio is never recorded, saved or sent anywhere.</li>
          <li>It only listens while the microphone button is on. Windows shows its microphone icon while it does.</li>
          <li>It never changes section. When you reach the end of a section the Next button glows, and you press Next.</li>
          <li>Teams, Zoom and Meet can use the same microphone at the same time.</li>
        </ul>
        <p className="p-note">Rehearse with it first. Accuracy depends on your microphone, accent and background noise.</p>
      </div>
      <div className="p-confirm">
        <span />
        <button className="p-btn" onClick={onCancel}>Not now</button>
        <button className="p-btn primary" onClick={onStart}>Start listening</button>
      </div>
    </Panel>
  );
}

/** Puts the window where Meeting Mode or the normal teleprompter was last used. */
async function restoreLayout(p: Prefs, meeting: boolean) {
  if (meeting) {
    const m = p.prompter.meeting;
    if (m.rect && (await onScreen(m.rect))) { await applyRect(m.rect, MEETING); return; }
    const r = await placeForMeeting(m.anchor, m.monitor, MEETING);
    if (r) await updatePrefs(x => { x.prompter.meeting.rect = r; });
    return;
  }
  await applyRect(p.prompter.expanded ? p.prompter.expandedRect : p.prompter.compactRect, p.prompter.expanded ? EXPANDED : COMPACT);
}

/** First reminder as one line of plain text (for the Meeting Mode reminder strip). */
function firstLine(html: string): string | null {
  if (!html) return null;
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const el = doc.querySelector('li, p') ?? doc.body;
  const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  return t || null;
}

function Panel({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="p-panel" role="dialog" aria-label={title}>
      <div className="p-panel-head"><span>{title}</span><button className="p-icon" onClick={onClose} {...iconHint('Close', 'Closes this panel.')}><Icon name="close" size={13} /></button></div>
      <div className="p-panel-body">{children}</div>
    </div>
  );
}

function RangeCtl({ label, min, max, step, value, fmt: f, onChange }: { label: string; min: number; max: number; step: number; value: number; fmt: (v: number) => string; onChange: (v: number) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <label className="p-ctl"><span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={v} onChange={e => setV(Number(e.target.value))} onPointerUp={() => onChange(v)} onKeyUp={() => onChange(v)} />
      <b>{f(v)}</b>
    </label>
  );
}

const CAPTURE: Record<CaptureStatus, { cls: string; short: string; text: string }> = {
  excluded: { cls: 'ok', short: 'Protected', text: 'Windows accepted the request to exclude this window from screen capture, and reports it active. This is what Windows says, not a check of your meeting: confirm once from a second device that the shared screen does not show Undercue.' },
  masked: { cls: 'warn', short: 'Masked', text: 'This version of Windows can only blank the window in screen captures. Others may see an empty box where the teleprompter is. Share a single app window instead of your whole screen.' },
  limited: { cls: 'warn', short: 'Limited', text: 'macOS was asked to keep this window out of captures, but on macOS 15 and later many meeting apps still capture it. Share a single app window instead of your whole screen.' },
  failed: { cls: 'bad', short: 'Visible', text: 'Windows refused to exclude this window from capture. It WILL be visible if you share your whole screen. Share only the app window you want people to see.' },
  off: { cls: 'bad', short: 'Visible', text: 'Capture protection is turned off. The teleprompter will be visible if you share your whole screen.' },
  unsupported: { cls: 'muted', short: 'Preview', text: 'Capture protection is only available in the Windows desktop app.' },
  pending: { cls: 'muted', short: '…', text: 'Checking capture protection…' },
};

function CaptureChip({ status, small }: { status: CaptureStatus; small?: boolean }) {
  const c = CAPTURE[status];
  return <span className={`p-cap ${c.cls}${small ? ' small' : ''}`} {...hint(`Screen capture: ${c.short}`, c.text)}><Icon name={status === 'excluded' ? 'shieldCheck' : 'shield'} size={12} />{!small && c.short}</span>;
}
const CaptureText = ({ status }: { status: CaptureStatus }) => <>{CAPTURE[status].text}</>;

function fmt(sec: number) {
  const s = Math.floor(sec % 60), m = Math.floor(sec / 60) % 60, h = Math.floor(sec / 3600);
  return `${h ? h + ':' : ''}${h ? String(m).padStart(2, '0') : m}:${String(s).padStart(2, '0')}`;
}
