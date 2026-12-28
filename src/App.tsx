import { useCallback, useEffect, useRef, useState } from 'react';
import type { Demo, Prefs } from './model';
import { blankDemo, DEFAULT_PREFS, runSections, uid } from './model';
import { store } from './lib/store';
import { ACCEPT, canImport, sourceKind } from './lib/source';
import { subscribe, send } from './lib/events';
import { prefsNoticeText, updatePrefs } from './lib/prefs';
import { hint, iconHint } from './lib/hints';
import { onceUntilFixed, scriptProblemText } from './lib/library';
import { closePrompter, openPrompter } from './lib/prompterWindow';
import { NO_SAFETY, onSafety, prompterVisibility, registerSafetyShortcuts, safetyState, setClickThrough, type SafetyState } from './lib/safety';
import { prettyAccel } from './lib/shortcuts';
import { DialogHost, ProgressOverlay, useDialogs } from './components/Dialogs';
import { Icon } from './components/Icon';
import { Home } from './screens/Home';
import { EditorScreen } from './screens/EditorScreen';
import { SettingsModal } from './screens/Settings';

type Route = { name: 'home' } | { name: 'editor'; id: string };

export default function App() {
  return <DialogHost><Shell /></DialogHost>;
}

export interface AppActions {
  importFile(file: File): Promise<void>;
  pickFile(): Promise<File | null>;
  createBlank(): Promise<void>;
  open(id: string): void;
  rename(d: Demo): Promise<void>;
  duplicate(d: Demo): Promise<void>;
  remove(d: Demo): Promise<void>;
  start(d: Demo): Promise<void>;
  /** Meeting Mode: compact teleprompter under the webcam, protected from capture */
  startMeeting(d: Demo): Promise<void>;
  runImport(bytes: Uint8Array, fileName: string): Promise<Demo | null>;
  refresh(): Promise<void>;
}

function Shell() {
  const dlg = useDialogs();
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [demos, setDemos] = useState<Demo[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [route, setRoute] = useState<Route>({ name: 'home' });
  const [settings, setSettings] = useState(false);
  const [progress, setProgress] = useState<{ message: string; fraction: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const pickResolver = useRef<((f: File | null) => void) | null>(null);
  const [safety, setSafety] = useState<SafetyState>(NO_SAFETY);
  const [prompterInfo, setPrompterInfo] = useState<{ demoId?: string; meeting?: boolean }>({});

  const newProblems = useRef(onceUntilFixed());
  const refresh = useCallback(async () => {
    const { demos: list, problems } = await store.listDemos();
    list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    setDemos(list);
    newProblems.current(problems).forEach(p => dlg.toast(scriptProblemText(p), 'error'));
  }, [dlg]);

  useEffect(() => {
    // Tell the user once if a damaged settings file had to be repaired.
    const showPrefsNotice = () => { const n = store.takePrefsNotice(); if (n) dlg.toast(prefsNoticeText(n), 'error'); };
    (async () => {
      try { setPrefs(await store.loadPrefs()); showPrefsNotice(); await refresh(); }
      catch (e) { dlg.toast(`Could not load your library: ${errMsg(e)}`, 'error'); }
      finally { setLoaded(true); }
    })();
    return subscribe(async e => {
      if (e.type === 'prefs-changed') { setPrefs(await store.loadPrefs()); showPrefsNotice(); }
      if (e.type === 'prompter-state') {
        setPrompterInfo({ demoId: e.demoId, meeting: e.meeting });
        safetyState().then(s => setSafety(o => ({ ...s, panicError: o.panicError, clickError: o.clickError }))).catch(() => {});
      }
    });
  }, [refresh, dlg]);

  // Panic hide/show and click-through hotkeys are registered natively, from here,
  // so they exist before the teleprompter opens and keep working if it is busy.
  const safetyKeys = `${prefs.shortcuts.toggleVisible}|${prefs.shortcuts.clickThrough}|${loaded}`;
  useEffect(() => {
    if (!loaded) return;
    registerSafetyShortcuts(prefs.shortcuts.toggleVisible, prefs.shortcuts.clickThrough).then(setSafety).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safetyKeys]);
  useEffect(() => { safetyState().then(s => setSafety(o => ({ ...s, panicError: o.panicError, clickError: o.clickError }))).catch(() => {}); return onSafety(s => setSafety(o => ({ ...s, panicError: s.panicError ?? o.panicError, clickError: s.clickError ?? o.clickError }))); }, []);

  useEffect(() => { document.documentElement.dataset.theme = prefs.theme; }, [prefs.theme]);

  // Block browser-style reload / print shortcuts that would disrupt the app.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'F5' || (e.ctrlKey && !e.altKey && /^[rp]$/i.test(e.key))) e.preventDefault();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  const runImport = useCallback(async (bytes: Uint8Array, fileName: string) => {
    setProgress({ message: `Opening ${fileName}`, fraction: 0 });
    try {
      const kind = sourceKind(fileName, bytes);
      if (kind === 'word') {
        const { importDocx } = await import('./lib/office/docx');
        return importDocx(bytes, fileName);
      }
      if (kind === 'powerpoint') {
        const { importPptx } = await import('./lib/office/pptx');
        return importPptx(bytes, fileName);
      }
      if (kind !== 'pdf') {
        const { importText } = await import('./lib/text/import');
        return importText(bytes, fileName, kind);
      }
      const { importPdf } = await import('./lib/importer');
      return await importPdf(bytes, fileName, (message, fraction) => setProgress({ message, fraction }));
    } catch (e) {
      dlg.toast(`Could not read “${fileName}”: ${errMsg(e)}`, 'error');
      return null;
    } finally {
      setProgress(null);
    }
  }, [dlg]);

  const actions: AppActions = {
    async importFile(file) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const demo = await runImport(bytes, file.name);
      if (!demo) return;
      try {
        await store.saveSource(demo.id, demo.source?.kind ?? 'pdf', bytes);
        await store.saveDemo(demo);
        await refresh();
        const n = runSections(demo).length;
        dlg.toast(`Imported ${n} section${n === 1 ? '' : 's'}. Review the script before you present.`);
        setRoute({ name: 'editor', id: demo.id });
      } catch (e) { dlg.toast(`Could not save: ${errMsg(e)}`, 'error'); }
    },
    pickFile() {
      return new Promise(resolve => { pickResolver.current = resolve; fileInput.current?.click(); });
    },
    async createBlank() {
      const name = await dlg.prompt({ title: 'New script', label: 'Name', initial: 'Untitled script', confirmLabel: 'Create' });
      if (!name) return;
      const d = blankDemo(name);
      await store.saveDemo(d);
      await refresh();
      setRoute({ name: 'editor', id: d.id });
    },
    open(id) { setRoute({ name: 'editor', id }); },
    async rename(d) {
      const name = await dlg.prompt({ title: 'Rename script', initial: d.name, confirmLabel: 'Rename' });
      if (!name || name === d.name) return;
      const updated = { ...(await store.loadDemo(d.id)), name, updatedAt: new Date().toISOString() };
      await store.saveDemo(updated);
      send({ type: 'demo-updated', id: d.id });
      await refresh();
    },
    async duplicate(d) {
      const src = await store.loadDemo(d.id);
      const now = new Date().toISOString();
      const copy: Demo = { ...structuredClone(src), id: uid(), name: `${src.name} (copy)`, createdAt: now, updatedAt: now };
      copy.sections = copy.sections.map(s => ({ ...s, id: uid() }));
      await store.copySource(src.id, copy.id);
      await store.saveDemo(copy);
      await refresh();
      dlg.toast(`Duplicated as “${copy.name}”`);
    },
    async remove(d) {
      const ok = await dlg.confirm({
        title: `Delete “${d.name}”?`,
        body: <p>This permanently deletes the presenter script and any stored copy of the file you imported from this computer. Your original file is not touched. This cannot be undone.</p>,
        confirmLabel: 'Delete', danger: true,
      });
      if (!ok) return;
      try { await store.deleteDemo(d.id); }
      catch (e) { dlg.toast(errMsg(e), 'error'); await refresh(); return; }
      await updatePrefs(p => { delete p.sessions[d.id]; });
      if (route.name === 'editor' && route.id === d.id) setRoute({ name: 'home' });
      await refresh();
      dlg.toast('Deleted');
    },
    async start(d) {
      if (!runSections(d).length) { dlg.toast('Add at least one section that is part of the run-through first.', 'error'); return; }
      try { await updatePrefs(p => { p.lastOpenedDemo = d.id; }); await openPrompter(d.id); setPrompterInfo({ demoId: d.id, meeting: false }); }
      catch (e) { dlg.toast(`Could not open the teleprompter: ${errMsg(e)}`, 'error'); }
    },
    async startMeeting(d) {
      if (!runSections(d).length) { dlg.toast('Add at least one section that is part of the run-through first.', 'error'); return; }
      try {
        await updatePrefs(p => { p.lastOpenedDemo = d.id; });
        await openPrompter(d.id, true);
        setPrompterInfo({ demoId: d.id, meeting: true });
        dlg.toast(`Meeting Mode is ready. Join your meeting; ${prettyAccel(prefs.shortcuts.toggleVisible)} hides it instantly.`);
      } catch (e) { dlg.toast(`Could not start Meeting Mode: ${errMsg(e)}`, 'error'); }
    },
    runImport,
    refresh,
  };

  const goHome = useCallback(() => { setRoute({ name: 'home' }); refresh(); }, [refresh]);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = [...e.dataTransfer.files].find(x => canImport(x.name));
    if (f && route.name === 'home') actions.importFile(f);
    else if (f) dlg.toast('Go back to the library to import a new file, or use Replace file here.', 'error');
    else if (e.dataTransfer.files.length) dlg.toast('Undercue can import PDF, Word (.docx), PowerPoint (.pptx), text (.txt) and Markdown (.md) files.', 'error');
  };

  return (
    <div className="app" onDragOver={e => { e.preventDefault(); if ([...e.dataTransfer.types].includes('Files')) setDragging(true); }}
      onDragLeave={e => { if (e.currentTarget === e.target) setDragging(false); }} onDrop={onDrop}>
      <header className="topbar">
        <button className="brand" onClick={goHome} aria-label="Library">
          <span className="logo" aria-hidden="true"><span /></span>
          <span>Undercue</span>
        </button>
        <div className="topbar-spacer" />
        <button className="icon-btn" {...iconHint(prefs.theme === 'dark' ? 'Light theme' : 'Dark theme', `Switches Undercue to ${prefs.theme === 'dark' ? 'light' : 'dark'} colours.`)}
          onClick={async () => setPrefs(await updatePrefs(p => { p.theme = p.theme === 'dark' ? 'light' : 'dark'; }))}>
          <Icon name={prefs.theme === 'dark' ? 'sun' : 'moon'} />
        </button>
        <button className="icon-btn" {...iconHint('Settings', 'Text size, keyboard shortcuts, screen-sharing privacy and the AI assistant.')} onClick={() => setSettings(true)}><Icon name="settings" /></button>
      </header>

      {safety.open && (
        <div className={`meeting-bar${safety.clickThrough ? ' ct' : ''}`} role="region" aria-label="Teleprompter controls">
          <span className="meeting-dot" aria-hidden="true" />
          <strong>{prompterInfo.meeting ? 'Meeting Mode' : 'Teleprompter'}</strong>
          <span className="muted small meeting-name">{demos.find(d => d.id === prompterInfo.demoId)?.name ?? ''}</span>
          <span className="muted small">{safety.visible ? 'showing' : 'hidden'}{safety.clickThrough ? ' · click-through on' : ''}</span>
          <div className="topbar-spacer" />
          {safety.clickThrough && <button className="btn small" onClick={() => setClickThrough(false).catch(() => {})}>Turn off click-through</button>}
          <button className="btn small" onClick={() => prompterVisibility(safety.visible ? 'hide' : 'show').catch(() => {})}
            {...hint(safety.visible ? 'Hide' : 'Show', `${safety.visible ? 'Hides the teleprompter without closing it.' : 'Shows the teleprompter again.'} ${safety.panicRegistered ? `Shortcut: ${prettyAccel(prefs.shortcuts.toggleVisible)}.` : 'The hide/show shortcut is not available, so use this button.'}`)}>
            <Icon name={safety.visible ? 'eyeOff' : 'eye'} size={13} />{safety.visible ? 'Hide' : 'Show'}
          </button>
          <button className="btn small ghost" onClick={() => closePrompter().catch(() => {})}>End</button>
          {!safety.panicRegistered && <span className="pill warn" title={safety.panicError ?? undefined}>{prettyAccel(prefs.shortcuts.toggleVisible)} unavailable: use these buttons</span>}
        </div>
      )}

      <main className="main">
        {route.name === 'home' && loaded && <Home demos={demos} actions={actions} />}
        {route.name === 'editor' && (
          <EditorScreen key={route.id} id={route.id} actions={actions} onBack={goHome} prefs={prefs} onOpenSettings={() => setSettings(true)} />
        )}
      </main>

      {dragging && route.name === 'home' && (
        <div className="drop-overlay"><div><Icon name="upload" size={28} /><p>Drop your PDF, Word, PowerPoint, text or Markdown file to import it</p></div></div>
      )}
      {progress && <ProgressOverlay {...progress} />}
      {settings && <SettingsModal prefs={prefs} onChange={setPrefs} onClose={() => setSettings(false)} />}
      <input ref={fileInput} type="file" accept={ACCEPT} hidden
        onChange={e => {
          const f = e.target.files?.[0] ?? null; e.target.value = '';
          const r = pickResolver.current; pickResolver.current = null;
          if (r) r(f); else if (f) actions.importFile(f);
        }} />
    </div>
  );
}

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'string' ? e : 'Unknown error');
