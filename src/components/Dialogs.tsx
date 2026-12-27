// Minimal promise-based dialogs (confirm / prompt) and a progress overlay.
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import { iconHint } from '../lib/hints';

interface ConfirmOpts { title: string; body?: ReactNode; confirmLabel?: string; danger?: boolean; checkbox?: string }
interface PromptOpts { title: string; label?: string; initial?: string; confirmLabel?: string }

interface DialogApi {
  confirm(o: ConfirmOpts): Promise<false | { checked: boolean }>;
  prompt(o: PromptOpts): Promise<string | null>;
  toast(msg: string, kind?: 'ok' | 'error'): void;
}

const Ctx = createContext<DialogApi | null>(null);
export const useDialogs = () => useContext(Ctx)!;

type Open =
  | { kind: 'confirm'; o: ConfirmOpts; resolve: (v: false | { checked: boolean }) => void }
  | { kind: 'prompt'; o: PromptOpts; resolve: (v: string | null) => void };

export function DialogHost({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<Open | null>(null);
  const [toasts, setToasts] = useState<{ id: number; msg: string; kind: 'ok' | 'error' }[]>([]);
  const confirm = useCallback((o: ConfirmOpts) => new Promise<false | { checked: boolean }>(resolve => setOpen({ kind: 'confirm', o, resolve })), []);
  const prompt = useCallback((o: PromptOpts) => new Promise<string | null>(resolve => setOpen({ kind: 'prompt', o, resolve })), []);
  const toast = useCallback((msg: string, kind: 'ok' | 'error' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts(t => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), kind === 'error' ? 6000 : 2600);
  }, []);
  // stable value: showing a toast must not re-render (or re-run effects in) the whole app
  const api = useMemo(() => ({ confirm, prompt, toast }), [confirm, prompt, toast]);
  return (
    <Ctx.Provider value={api}>
      {children}
      {open?.kind === 'confirm' && <ConfirmDialog o={open.o} done={v => { open.resolve(v); setOpen(null); }} />}
      {open?.kind === 'prompt' && <PromptDialog o={open.o} done={v => { open.resolve(v); setOpen(null); }} />}
      <div className="toasts" aria-live="polite">
        {toasts.map(t => <div key={t.id} className={`toast ${t.kind}`}><Icon name={t.kind === 'ok' ? 'check' : 'alert'} size={15} />{t.msg}</div>)}
      </div>
    </Ctx.Provider>
  );
}

export function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} {...iconHint('Close', 'Closes this window. You can also press Esc.')}><Icon name="close" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ConfirmDialog({ o, done }: { o: ConfirmOpts; done: (v: false | { checked: boolean }) => void }) {
  const [checked, setChecked] = useState(true);
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => ok.current?.focus(), []);
  return (
    <Modal title={o.title} onClose={() => done(false)}>
      {o.body && <div className="modal-body">{o.body}</div>}
      {o.checkbox && (
        <label className="check-row"><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} />{o.checkbox}</label>
      )}
      <div className="modal-actions">
        <button className="btn ghost" onClick={() => done(false)}>Cancel</button>
        <button ref={ok} className={`btn ${o.danger ? 'danger' : 'primary'}`} onClick={() => done({ checked })}>{o.confirmLabel ?? 'OK'}</button>
      </div>
    </Modal>
  );
}

function PromptDialog({ o, done }: { o: PromptOpts; done: (v: string | null) => void }) {
  const [v, setV] = useState(o.initial ?? '');
  return (
    <Modal title={o.title} onClose={() => done(null)}>
      <form onSubmit={e => { e.preventDefault(); if (v.trim()) done(v.trim()); }}>
        <label className="field-label">{o.label ?? 'Name'}</label>
        <input className="input" autoFocus value={v} onChange={e => setV(e.target.value)} onFocus={e => e.target.select()} maxLength={200} />
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={() => done(null)}>Cancel</button>
          <button type="submit" className="btn primary" disabled={!v.trim()}>{o.confirmLabel ?? 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}

export function ProgressOverlay({ message, fraction }: { message: string; fraction: number }) {
  return (
    <div className="scrim">
      <div className="modal progress-modal" role="status" aria-live="polite">
        <div className="spinner" />
        <div className="progress-msg">{message}</div>
        <div className="bar"><div style={{ width: `${Math.round(Math.min(1, Math.max(0.04, fraction)) * 100)}%` }} /></div>
        <p className="muted small">Processed on this computer. Nothing is uploaded.</p>
      </div>
    </div>
  );
}
