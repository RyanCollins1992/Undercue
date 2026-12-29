// Earlier versions of one script: choose one, read it, put it back.
import { useEffect, useRef, useState } from 'react';
import type { Demo } from '../model';
import { store, type ScriptVersion } from '../lib/store';
import { SectionView } from './SectionView';
import { Modal } from './Dialogs';
import { errMsg } from '../App';

export function Versions({ id, onClose, onRestore }: { id: string; onClose: () => void; onRestore: (old: Demo) => void }) {
  const [versions, setVersions] = useState<ScriptVersion[] | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [shown, setShown] = useState<Demo | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    store.listVersions(id).then(v => { setVersions(v); setChosen(v[0]?.version ?? null); }).catch(e => setError(errMsg(e)));
  }, [id]);
  useEffect(() => { list.current?.querySelector('button')?.focus(); }, [versions]);
  useEffect(() => {
    if (chosen === null) return;
    let stale = false;
    setShown(null); setError(null);
    store.loadVersion(id, chosen).then(d => { if (!stale) setShown(d); }).catch(e => { if (!stale) setError(errMsg(e)); });
    return () => { stale = true; };
  }, [id, chosen]);

  return (
    <Modal title="Previous versions" onClose={onClose} wide>
      <p className="muted small">Undercue keeps up to ten: one when you start changing a script, then about every ten minutes while you edit, and one before you rebuild it, delete a section or restore a version. When there are more, older ones are thinned out.</p>
      {versions?.length === 0 && <p className="versions-empty">No earlier versions yet.</p>}
      {!!versions?.length && (
        <div className="versions">
          <ul className="versions-list" ref={list}>
            {versions.map(v => (
              <li key={v.version}>
                <button aria-pressed={chosen === v.version} className={chosen === v.version ? 'on' : ''} onClick={() => setChosen(v.version)}>
                  {new Date(v.updatedAt || v.version).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' })}
                  <span className="muted small">{v.sections} section{v.sections === 1 ? '' : 's'}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="versions-text">
            {!shown && !error && <p className="muted small">Loading…</p>}
            {shown?.sections.map(s => <article key={s.id}><h3>{s.title}</h3><SectionView s={s} mode="full" /></article>)}
          </div>
        </div>
      )}
      {error && <p className="versions-error" role="alert">{error}</p>}
      <div className="modal-actions">
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        {!!versions?.length && <button className="btn primary" disabled={!shown} onClick={() => shown && onRestore(shown)}>Restore this version</button>}
      </div>
    </Modal>
  );
}
