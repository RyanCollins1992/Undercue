import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Demo, Prefs, ReviewFlag, Section, SectionKind, SourceKind } from '../model';
import { blankSection, runSections } from '../model';
import { store } from '../lib/store';
import { decodeText, KIND_NAME, sourceKind } from '../lib/source';
import { send } from '../lib/events';
import type { AppActions } from '../App';
import { errMsg } from '../App';
import { useDialogs } from '../components/Dialogs';
import { Icon } from '../components/Icon';
import { hint, iconHint } from '../lib/hints';
import { planTalk, sayTime, sectionSeconds } from '../lib/readTime';
import { RichEditor, type RichEditorHandle } from '../components/RichEditor';
import { SectionView } from '../components/SectionView';
import { AiPanel } from '../components/AiPanel';
import { Versions } from '../components/Versions';

type Field = 'script' | 'actions' | 'points' | 'reminders' | 'transition';
const FIELDS: { key: Field; label: string; hint: string; tone: string }[] = [
  { key: 'script', label: 'Speaking script', hint: 'The words you will say. Use the ▸ Cue button for on-screen steps inside the script.', tone: 'script' },
  { key: 'actions', label: 'Actions', hint: 'What to do, click, open or show.', tone: 'action' },
  { key: 'points', label: 'Key talking points', hint: 'Information you must get across.', tone: 'point' },
  { key: 'reminders', label: 'Important reminders', hint: 'Things you must not forget to mention or do.', tone: 'remind' },
  { key: 'transition', label: 'Transition', hint: 'How you move into the next section. If empty, the teleprompter shows “Up next”.', tone: 'transition' },
];
const KIND_LABEL: Record<SectionKind, string> = { intro: 'Opening', main: 'Main', conclusion: 'Closing', reference: 'Reference' };

export function EditorScreen({ id, actions, onBack, prefs, onOpenSettings }: { id: string; actions: AppActions; onBack: () => void; prefs: Prefs; onOpenSettings: () => void }) {
  const dlg = useDialogs();
  const [demo, setDemo] = useState<Demo | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [rev, setRev] = useState(0); // bump to remount editors after structural changes
  const [saving, setSaving] = useState<'saved' | 'saving' | 'error'>('saved');
  const [preview, setPreview] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [aiUndo, setAiUndo] = useState<{ sectionId: string; field: 'script' | 'transition'; html: string } | null>(null);
  const scriptRef = useRef<RichEditorHandle>(null);
  const saveTimer = useRef<number | undefined>(undefined);
  const latest = useRef<Demo | null>(null);

  // Load once per script. (Callbacks go through refs so that a parent
  // re-render can never reload the file and throw away the current selection or edits.)
  const onBackRef = useRef(onBack); onBackRef.current = onBack;
  const dlgRef = useRef(dlg); dlgRef.current = dlg;
  useEffect(() => {
    store.loadDemo(id).then(d => { setDemo(d); latest.current = d; setSel(d.sections[0]?.id ?? null); })
      .catch(e => { dlgRef.current.toast(errMsg(e), 'error'); onBackRef.current(); });
  }, [id]);

  const flush = useCallback(async () => {
    window.clearTimeout(saveTimer.current);
    const d = latest.current;
    if (!d) return false;
    try { await store.saveDemo(d); setSaving('saved'); send({ type: 'demo-updated', id: d.id }); return true; }
    catch (e) { setSaving('error'); dlg.toast(`Could not save: ${errMsg(e)}`, 'error'); return false; }
  }, [dlg]);

  useEffect(() => () => { void flush(); }, [flush]); // save on leave

  /** Before a big change: saves what is there now and keeps a copy of it. False if there is no copy. */
  const keepThis = async () => {
    let saved: Demo | null;
    do {
      saved = latest.current;
      if (!await flush()) return false;
      try { await store.keepVersion(id); } catch { return false; }
    } while (latest.current !== saved); // something was typed meanwhile
    return true;
  };
  const NOT_KEPT = 'Nothing was changed, because Undercue could not keep a copy of your current version first. Check that the disk is not full.';

  /** Applies a change and schedules an automatic save. */
  const update = useCallback((fn: (d: Demo) => Demo, structural = false) => {
    setDemo(prev => {
      if (!prev) return prev;
      const next = { ...fn(prev), updatedAt: new Date().toISOString() };
      latest.current = next;
      return next;
    });
    if (structural) setRev(r => r + 1);
    setSaving('saving');
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(flush, 600);
  }, [flush]);

  const section = useMemo(() => demo?.sections.find(s => s.id === sel) ?? null, [demo, sel]);
  const idx = demo && section ? demo.sections.indexOf(section) : -1;

  if (!demo) return <div className="center muted">Loading…</div>;

  /** Updates one section, identified by id (never by "whatever is selected now"). */
  const patchSection = (id: string, patch: Partial<Section>, structural = false) =>
    update(d => ({ ...d, sections: d.sections.map(s => (s.id === id ? { ...s, ...patch } : s)) }), structural);
  const setSection = (patch: Partial<Section>, structural = false) => { if (section) patchSection(section.id, patch, structural); };

  const move = (from: number, to: number) => {
    if (to < 0 || to >= demo.sections.length || from === to) return;
    update(d => { const a = [...d.sections]; const [x] = a.splice(from, 1); a.splice(to, 0, x); return { ...d, sections: a }; });
  };

  const addSection = () => {
    const s = blankSection();
    update(d => { const a = [...d.sections]; a.splice(idx + 1, 0, s); return { ...d, sections: a }; }, true);
    setSel(s.id);
  };

  const deleteSection = async () => {
    if (!section) return;
    if (demo.sections.length === 1) { dlg.toast('A script needs at least one section.', 'error'); return; }
    const ok = await dlg.confirm({ title: `Delete section “${section.title}”?`, body: <p>Its words and notes will be removed from this script. The original file is not changed. You can get them back from Previous versions.</p>, confirmLabel: 'Delete section', danger: true });
    if (!ok) return;
    if (!await keepThis()) {
      const anyway = await dlg.confirm({ title: 'Delete without a copy?', body: <p>Undercue could not keep a copy of this version, so you may not be able to get the section back.</p>, confirmLabel: 'Delete anyway', danger: true });
      if (!anyway) return;
    }
    const nextSel = demo.sections[idx + 1]?.id ?? demo.sections[idx - 1]?.id ?? null;
    update(d => ({ ...d, sections: d.sections.filter(s => s.id !== section.id) }), true);
    setSel(nextSel);
  };

  const mergeNext = async () => {
    const nx = demo.sections[idx + 1];
    if (!section || !nx) return;
    const ok = await dlg.confirm({ title: 'Merge sections?', body: <p>“{nx.title}” will be merged into “{section.title}”. All text is kept.</p>, confirmLabel: 'Merge' });
    if (!ok) return;
    const join = (a: string, b: string) => (a && b ? a + b : a || b);
    update(d => ({
      ...d,
      sections: d.sections.filter(s => s.id !== nx.id).map(s => s.id !== section.id ? s : {
        ...s,
        script: join(s.script, nx.script.trim() ? `<h2>${escapeHtml(nx.title)}</h2>${nx.script}` : ''),
        actions: join(s.actions, nx.actions), points: join(s.points, nx.points),
        reminders: join(s.reminders, nx.reminders), transition: nx.transition || s.transition,
        flags: [...s.flags, ...nx.flags], pages: [...new Set([...s.pages, ...nx.pages])].sort((a, b) => a - b),
        minutes: s.minutes || nx.minutes ? (s.minutes ?? 0) + (nx.minutes ?? 0) : undefined,
      }),
    }), true);
  };

  const split = () => {
    const parts = scriptRef.current?.splitAtCursor();
    if (!section || !parts) {
      dlg.toast('Click inside the speaking script where the new section should start (not on the first paragraph), then choose Split.', 'error');
      return;
    }
    const ns: Section = { ...blankSection(`${section.title} (continued)`, section.kind), script: parts[1], pages: section.pages };
    update(d => {
      const a = d.sections.map(s => (s.id === section.id ? { ...s, script: parts[0] } : s));
      a.splice(idx + 1, 0, ns);
      return { ...d, sections: a };
    }, true);
    dlg.toast('Section split. Move any actions or notes that belong to the new section.');
  };

  const dismissFlag = (f: ReviewFlag) => setSection({ flags: section!.flags.filter(x => x.id !== f.id) });

  const replaceFile = async () => {
    const f = await actions.pickFile();
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    let kind: SourceKind;
    try {
      kind = sourceKind(f.name, bytes);
      if (kind === 'text' || kind === 'markdown') decodeText(bytes);
      await store.saveSource(demo.id, kind, bytes);
    } catch (e) { dlg.toast(errMsg(e), 'error'); return; }
    // Saved at once: the script must say which kind of file is now stored with it.
    const source = { kind, fileName: f.name, sizeBytes: bytes.length, pageCount: 0, importedAt: new Date().toISOString(), ocrUsed: false };
    update(d => ({ ...d, source }));
    latest.current = { ...(latest.current ?? demo), source };
    await flush();
    const again = await dlg.confirm({ title: 'Source file replaced', body: <p>Your current script has not changed. Do you want to rebuild the script from the new file now?</p>, confirmLabel: 'Rebuild script' });
    if (again) await reprocess(bytes, f.name);
    else dlg.toast('File replaced. Use Rebuild script any time.');
  };

  const reprocess = async (bytesIn?: Uint8Array, fileName?: string) => {
    let bytes = bytesIn;
    if (!bytes) {
      const ok = await dlg.confirm({
        title: 'Rebuild script from the file?',
        body: <p>This replaces the current script and sections with a fresh conversion of the stored file. The one you have now is kept in Previous versions.</p>,
        checkbox: 'Keep a copy of my current version first', confirmLabel: 'Rebuild',
      });
      if (!ok) return;
      if (ok.checked) await actions.duplicate(demo);
      try { bytes = await store.readSource(demo.id, demo.source?.kind ?? 'pdf'); } catch (e) { dlg.toast(errMsg(e), 'error'); return; }
    }
    await flush();
    const fresh = await actions.runImport(bytes, fileName ?? demo.source?.fileName ?? 'source.pdf');
    if (!fresh) return;
    if (!await keepThis()) { dlg.toast(NOT_KEPT, 'error'); return; }
    update(d => ({ ...d, sections: fresh.sections, notes: fresh.notes, source: fresh.source }), true);
    setSel(fresh.sections[0]?.id ?? null);
    dlg.toast('Script rebuilt from the file.');
  };

  const restoreVersion = async (old: Demo) => {
    setVersionsOpen(false);
    if (!await keepThis()) { dlg.toast(NOT_KEPT, 'error'); return; }
    // The name and the imported file stay: only the script itself goes back.
    update(d => ({ ...d, sections: old.sections, notes: old.notes }), true);
    setSel(old.sections[0]?.id ?? null);
    setAiUndo(null);
    dlg.toast('Version restored. The one you had is in Previous versions.');
  };

  const run = runSections(demo);
  const plan = planTalk(run, prefs.prompter.pace);
  const toSay = run.reduce((n, s) => n + sectionSeconds(s, prefs.prompter.pace), 0);
  const sayFor = (s: Section) => {
    const secs = s.kind === 'reference' ? 0 : sectionSeconds(s, prefs.prompter.pace);
    return secs > 0 && <span className="muted small say-time" {...hint('Reading time', 'Estimated from the number of words and your speaking pace, which you can change in Settings. Action cues are not counted.')}>About {sayTime(secs)} to say</span>;
  };
  const warnCount = demo.notes.length + demo.sections.reduce((n, s) => n + s.flags.filter(f => f.level === 'warn').length, 0);

  return (
    <div className="editor">
      <div className="editor-head">
        <button className="icon-btn" onClick={async () => { await flush(); onBack(); }} {...iconHint('Back to library', 'Saves this script and returns to your list of scripts.')}><Icon name="back" /></button>
        <input className="title-input" value={demo.name} aria-label="Script name" maxLength={200}
          onChange={e => update(d => ({ ...d, name: e.target.value }))}
          onBlur={() => { if (!demo.name.trim()) update(d => ({ ...d, name: 'Untitled script' })); }} />
        <span className={`save-state ${saving}`}>{saving === 'saving' ? 'Saving…' : saving === 'error' ? 'Not saved' : 'Saved'}</span>
        <button className="icon-btn" onClick={async () => { await flush(); setVersionsOpen(true); }} {...iconHint('Previous versions', 'Shows earlier versions of this script, so you can get one back.')}><Icon name="history" /></button>
        <div className="topbar-spacer" />
        <SourceMenu demo={demo} onReplace={replaceFile} onReprocess={() => reprocess()} />
        <div className="seg" role="tablist" aria-label="View">
          <button role="tab" aria-selected={!preview} className={!preview ? 'on' : ''} {...hint('Edit', 'Change the wording of this script.')} onClick={() => setPreview(false)}><Icon name="edit" size={14} />Edit</button>
          <button role="tab" aria-selected={preview} className={preview ? 'on' : ''} {...hint('Preview', 'Read the whole script as it will be presented.')} onClick={async () => { await flush(); setPreview(true); }}><Icon name="eye" size={14} />Preview</button>
        </div>
        <button className="btn" {...hint('Teleprompter', 'Opens this script in the full teleprompter.')} onClick={async () => { await flush(); actions.start(demo); }}><Icon name="play" size={14} />Teleprompter</button>
        <button className="btn primary" {...hint('Meeting mode', 'Compact teleprompter under your webcam. It asks Windows to keep it out of screen sharing.')} onClick={async () => { await flush(); actions.startMeeting(demo); }}><Icon name="video" size={14} />Meeting mode</button>
      </div>

      <div className="editor-body">
        <aside className="sidebar">
          <div className="sidebar-head">
            <span>Sections <span className="muted">· {run.length} in run-through</span></span>
            <button className="icon-btn" onClick={addSection} {...iconHint('Add section', 'Adds an empty section after the selected one.')}><Icon name="plus" /></button>
          </div>
          <ol className="section-list">
            {demo.sections.map((s, i) => {
              const runIdx = run.indexOf(s);
              const warn = s.flags.some(f => f.level === 'warn');
              return (
                <li key={s.id} draggable
                  onDragStart={e => { setDragId(s.id); e.dataTransfer.effectAllowed = 'move'; }}
                  onDragOver={e => { if (dragId) e.preventDefault(); }}
                  onDrop={e => { e.preventDefault(); e.stopPropagation(); if (dragId) move(demo.sections.findIndex(x => x.id === dragId), i); setDragId(null); }}
                  onDragEnd={() => setDragId(null)}
                  className={`${s.id === sel ? 'on' : ''} ${s.kind === 'reference' ? 'ref' : ''} ${dragId === s.id ? 'dragging' : ''}`}>
                  <button onClick={() => { setSel(s.id); setPreview(false); }}>
                    <span className="grip" aria-hidden="true" {...hint('Move section', 'Drag to change the order of the sections.')}><Icon name="grip" size={14} /></span>
                    <span className="sl-num">{s.kind === 'reference' ? <span {...hint('Reference', 'Kept to hand while you present, but not part of the run-through.')}><Icon name="book" size={13} /></span> : runIdx + 1}</span>
                    <span className="sl-title">{s.title || 'Untitled'}</span>
                    {s.optional && <span className="pill">opt</span>}
                    {warn && <span className="dot warn" title="Needs review" />}
                  </button>
                </li>
              );
            })}
          </ol>
          {toSay > 0 && <p className="sidebar-time small" {...hint('Reading time', 'Estimated from the words in your run-through and your speaking pace, which you can change in Settings. Action cues are not counted. In the planned time, a section with no planned minutes counts as its estimate.')}>
            About {sayTime(toSay)} to say{plan.planned ? ` · ${sayTime(plan.total)} planned` : ''}</p>}
          <p className="sidebar-foot muted small">Drag to reorder. Reference sections (cheat sheets, Q&amp;A) are kept out of the run-through and open from the teleprompter’s Reference menu.</p>
        </aside>

        <div className="pane">
          {preview ? (
            <div className="preview">
              <p className="muted small">Preview of the teleprompter in Full Notes mode.</p>
              {demo.sections.map((s, i) => (
                <article key={s.id} className={`preview-section ${s.kind}`}>
                  <header><span className="pill">{s.kind === 'reference' ? 'Reference' : `${run.indexOf(s) + 1} / ${run.length}`}</span><h2>{s.title}</h2>{s.minutes ? <span className="muted small">~{s.minutes} min</span> : null}{sayFor(s)}</header>
                  <SectionView s={s} next={s.kind === 'reference' ? undefined : run[run.indexOf(s) + 1]} mode="full" />
                  {i < demo.sections.length - 1 && <hr />}
                </article>
              ))}
            </div>
          ) : section ? (
            <div className="section-edit" key={`${section.id}-${rev}`}>
              {demo.notes.length > 0 && idx === 0 && (
                <div className="flags doc">
                  {demo.notes.map(n => (
                    <div key={n.id} className={`flag ${n.level}`}><Icon name={n.level === 'warn' ? 'alert' : 'info'} size={15} /><span>{n.message}</span>
                      <button className="link" onClick={() => update(d => ({ ...d, notes: d.notes.filter(x => x.id !== n.id) }))}>Dismiss</button></div>
                  ))}
                </div>
              )}
              <div className="section-top">
                <input className="section-title" value={section.title} onChange={e => setSection({ title: e.target.value })} aria-label="Section title" placeholder="Section title" />
                <div className="section-tools">
                  <button className="icon-btn" {...iconHint('Move up', 'Moves this section one place earlier.')} disabled={idx === 0} onClick={() => move(idx, idx - 1)}><Icon name="chevronUp" /></button>
                  <button className="icon-btn" {...iconHint('Move down', 'Moves this section one place later.')} disabled={idx === demo.sections.length - 1} onClick={() => move(idx, idx + 1)}><Icon name="chevronDown" /></button>
                  <button className="icon-btn" {...iconHint('Merge', 'Joins this section with the next one. All text is kept.')} disabled={idx === demo.sections.length - 1} onClick={mergeNext}><Icon name="merge" /></button>
                  <button className="icon-btn" {...iconHint('Split', 'Cuts this section in two at the cursor in the speaking script.')} onClick={split}><Icon name="split" /></button>
                  <button className="icon-btn" {...iconHint('AI assistant', prefs.ai.mode === 'off' ? 'Suggests wording from your notes. It is off; click to turn it on in Settings.' : 'Suggests wording from your notes. Nothing changes until you accept it.')}
                    onClick={() => (prefs.ai.mode === 'off' ? onOpenSettings() : setAiOpen(true))}><Icon name="sparkle" /></button>
                  <button className="icon-btn danger" {...iconHint('Delete section', 'Removes this section from the script. It asks you first.')} onClick={deleteSection}><Icon name="trash" /></button>
                </div>
              </div>
              <div className="section-meta">
                <div className="seg small" role="radiogroup" aria-label="Section type">
                  {(['intro', 'main', 'conclusion', 'reference'] as SectionKind[]).map(k => (
                    <button key={k} role="radio" aria-checked={section.kind === k} className={section.kind === k ? 'on' : ''} onClick={() => setSection({ kind: k })}>{KIND_LABEL[k]}</button>
                  ))}
                </div>
                <label className="check-row small"><input type="checkbox" checked={!!section.optional} onChange={e => setSection({ optional: e.target.checked || undefined })} />Optional</label>
                <label className="minutes small">Planned
                  <input type="number" min={0} max={240} step={0.5} value={section.minutes ?? ''} placeholder="–"
                    onChange={e => setSection({ minutes: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })} />min</label>
                {sayFor(section)}
                {section.pages.length > 0 && (demo.source?.kind === 'pdf' || demo.source?.kind === 'powerpoint') && <span className="muted small">{demo.source.kind === 'pdf' ? 'PDF page' : 'Slide'} {section.pages.join(', ')}</span>}
              </div>

              {aiUndo && aiUndo.sectionId === section.id && (
                <div className="ai-undo"><Icon name="sparkle" size={14} /><span>AI wording applied to the {aiUndo.field === 'script' ? 'speaking script' : 'transition'}.</span>
                  <button className="btn small ghost" onClick={() => { patchSection(aiUndo.sectionId, { [aiUndo.field]: aiUndo.html } as Partial<Section>, true); setAiUndo(null); }}>Undo</button>
                  <button className="icon-btn" {...iconHint('Dismiss', 'Closes this message and keeps the AI wording.')} onClick={() => setAiUndo(null)}><Icon name="close" size={14} /></button>
                </div>
              )}
              {section.flags.length > 0 && (
                <div className="flags">
                  {section.flags.map(f => (
                    <div key={f.id} className={`flag ${f.level}`}><Icon name={f.level === 'warn' ? 'alert' : 'info'} size={15} /><span>{f.message}</span>
                      <button className="link" onClick={() => dismissFlag(f)}>Dismiss</button></div>
                  ))}
                </div>
              )}

              {FIELDS.map(f => (
                <div key={f.key} className={`field tone-${f.tone}`}>
                  <div className="field-head"><span className="field-dot" /><label>{f.label}</label><span className="muted small">{f.hint}</span></div>
                  <RichEditor ref={f.key === 'script' ? scriptRef : undefined} large={f.key === 'script'} value={section[f.key]}
                    onChange={html => patchSection(section.id, { [f.key]: html } as Partial<Section>)} placeholder={f.key === 'script' ? 'Write what you will say…' : 'Add notes…'} />
                </div>
              ))}
              {warnCount > 0 && <p className="muted small center-text">{warnCount} item{warnCount === 1 ? '' : 's'} in this script still marked for review.</p>}
            </div>
          ) : <div className="center muted">No section selected</div>}
        </div>
      </div>
      {versionsOpen && <Versions id={demo.id} onClose={() => setVersionsOpen(false)} onRestore={restoreVersion} />}
      {aiOpen && section && (
        <AiPanel ai={prefs.ai} section={section} next={demo.sections[idx + 1]} onClose={() => setAiOpen(false)}
          onApply={(field, html, how) => {
            setAiUndo({ sectionId: section.id, field, html: section[field] });
            patchSection(section.id, { [field]: how === 'append' ? section[field] + html : html } as Partial<Section>, true);
            dlg.toast('AI wording applied. You can undo it above the section.');
          }} />
      )}
    </div>
  );
}

function SourceMenu({ demo, onReplace, onReprocess }: { demo: Demo; onReplace: () => void; onReprocess: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const c = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('mousedown', c);
    return () => window.removeEventListener('mousedown', c);
  }, [open]);
  return (
    <div className="source-menu" ref={ref}>
      <button className="btn ghost" onClick={() => setOpen(o => !o)} {...hint('Source file', demo.source ? 'The file this script came from. Replace it or rebuild the script from it.' : 'This script has no file. Click to attach one.')}>
        <Icon name="file" size={14} /><span className="truncate">{demo.source?.fileName ?? 'No file'}</span><Icon name="chevronDown" size={13} />
      </button>
      {open && (
        <div className="menu right" role="menu">
          {demo.source && <div className="menu-info small muted">{demo.source.pageCount > 0 ? `${demo.source.pageCount} ${demo.source.kind === 'powerpoint' ? 'slide' : 'page'}${demo.source.pageCount === 1 ? '' : 's'}` : KIND_NAME[demo.source.kind ?? 'pdf']} · {(demo.source.sizeBytes / 1024).toFixed(0)} KB{demo.source.ocrUsed ? ' · OCR' : ''}<br />Imported {new Date(demo.source.importedAt).toLocaleString()}</div>}
          <button role="menuitem" onClick={() => { setOpen(false); onReplace(); }}><Icon name="upload" />{demo.source ? 'Replace file…' : 'Attach file…'}</button>
          <button role="menuitem" disabled={!demo.source} onClick={() => { setOpen(false); onReprocess(); }}><Icon name="refresh" />Rebuild script from file…</button>
        </div>
      )}
    </div>
  );
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
