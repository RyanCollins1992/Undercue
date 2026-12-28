import { useEffect, useRef, useState } from 'react';
import type { Demo } from '../model';
import { referenceSections, runSections } from '../model';
import type { AppActions } from '../App';
import { Icon } from '../components/Icon';
import { hint, iconHint } from '../lib/hints';

export function Home({ demos, actions }: { demos: Demo[]; actions: AppActions }) {
  const importClick = async () => { const f = await actions.pickFile(); if (f) await actions.importFile(f); };
  return (
    <div className="home">
      <section className="hero">
        <div>
          <h1>Your scripts</h1>
          <p className="muted">Start a blank script or import a PDF, Word, PowerPoint, text or Markdown file, check the wording, then present from a floating teleprompter.</p>
        </div>
        <div className="hero-actions">
          <button className="btn ghost" {...hint('New blank', 'Starts an empty script for you to write.')} onClick={actions.createBlank}><Icon name="plus" />New blank</button>
          <button className="btn primary" {...hint('Import file', 'Makes a script from a PDF, Word, PowerPoint, text or Markdown file on this computer.')} onClick={importClick}><Icon name="upload" />Import file</button>
        </div>
      </section>

      <ol className="steps" aria-label="How Undercue works">
        {[['upload', 'Add a script', 'Start blank, or drop a file anywhere in this window'], ['file', 'Choose a script', 'Everything is saved on this computer'],
          ['edit', 'Review the script', 'Edit wording, reorder and split sections'], ['video', 'Start presenting', 'Use Meeting mode on a video call, or the teleprompter anywhere else']].map(([icon, t, d], i) => (
          <li key={t}><span className="step-num">{i + 1}</span><Icon name={icon as 'file'} /><div><strong>{t}</strong><span>{d}</span></div></li>
        ))}
      </ol>

      {demos.length === 0 ? (
        <button className="empty-drop" onClick={importClick}>
          <Icon name="upload" size={26} />
          <strong>Import your first script</strong>
          <span>Click to choose a PDF, Word, PowerPoint, text or Markdown file, or drag one into this window</span>
        </button>
      ) : (
        <div className="demo-grid">
          {demos.map(d => <DemoCard key={d.id} d={d} actions={actions} />)}
        </div>
      )}
    </div>
  );
}

function DemoCard({ d, actions }: { d: Demo; actions: AppActions }) {
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setMenu(false); };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [menu]);
  const run = runSections(d).length, ref_ = referenceSections(d).length;
  const flags = d.notes.length + d.sections.reduce((n, s) => n + s.flags.filter(f => f.level === 'warn').length, 0);
  return (
    <div className="demo-card" ref={ref}>
      <button className="demo-card-main" onClick={() => actions.open(d.id)}>
        <div className="demo-card-icon"><Icon name="file" size={18} /></div>
        <h3 title={d.name}>{d.name}</h3>
        <p className="muted small">
          {run} section{run === 1 ? '' : 's'}{ref_ ? ` · ${ref_} reference` : ''}{d.source ? ` · ${d.source.fileName}` : ' · written here'}
        </p>
        <p className="muted small">Edited {relTime(d.updatedAt)}{flags ? <span className="pill warn">{flags} to review</span> : null}</p>
      </button>
      <div className="demo-card-actions">
        <button className="btn small primary" onClick={() => actions.startMeeting(d)} {...hint('Meeting mode', 'Compact teleprompter under your webcam. It asks Windows to keep it out of screen sharing.')}><Icon name="video" size={13} />Meeting mode</button>
        <button className="btn small" {...hint('Present', 'Opens this script in the full teleprompter.')} onClick={() => actions.start(d)}><Icon name="play" size={13} />Present</button>
        <button className="btn small ghost" onClick={() => actions.open(d.id)}>Edit</button>
        <button className="icon-btn" {...iconHint('More', 'Rename, duplicate or delete this script.')} onClick={() => setMenu(m => !m)}><Icon name="more" /></button>
      </div>
      {menu && (
        <div className="menu" role="menu">
          <button role="menuitem" onClick={() => { setMenu(false); actions.rename(d); }}><Icon name="edit" />Rename</button>
          <button role="menuitem" onClick={() => { setMenu(false); actions.duplicate(d); }}><Icon name="copy" />Duplicate</button>
          <div className="menu-sep" />
          <button role="menuitem" className="danger" onClick={() => { setMenu(false); actions.remove(d); }}><Icon name="trash" />Delete…</button>
        </div>
      )}
    </div>
  );
}

export function relTime(iso: string) {
  const t = new Date(iso).getTime();
  if (!t) return 'a while ago';
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
