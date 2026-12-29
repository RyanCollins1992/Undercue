import { useEffect, useState } from 'react';
import type { Prefs, Shortcuts } from '../model';
import { DEFAULT_SHORTCUTS, DEFAULT_AI, type AiMode } from '../model';
import { localProvider } from '../lib/ai/local';
import { store } from '../lib/store';
import { updatePrefs } from '../lib/prefs';
import { PACE_RANGE } from '../lib/readTime';
import { accelFromEvent, prettyAccel, reservedReason, SHORTCUT_LABELS } from '../lib/shortcuts';
import { Modal } from '../components/Dialogs';
import { Icon } from '../components/Icon';

export function SettingsModal({ prefs, onChange, onClose }: { prefs: Prefs; onChange: (p: Prefs) => void; onClose: () => void }) {
  const [dir, setDir] = useState('');
  useEffect(() => { store.dataDir().then(setDir).catch(() => setDir('(unavailable)')); }, []);
  // `fn` runs a moment later, so read the control's new value before calling this.
  const set = async (fn: (p: Prefs) => void) => onChange(await updatePrefs(fn));
  const pp = prefs.prompter;

  return (
    <Modal title="Settings" onClose={onClose} wide>
      <div className="settings">
        <section>
          <h3>Appearance</h3>
          <div className="row">
            <span>Theme</span>
            <div className="seg small">
              {(['dark', 'light'] as const).map(t => <button key={t} className={prefs.theme === t ? 'on' : ''} onClick={() => set(p => { p.theme = t; })}>{t === 'dark' ? 'Dark' : 'Light'}</button>)}
            </div>
          </div>
        </section>

        <section>
          <h3>Teleprompter</h3>
          <Slider label="Text size" value={pp.fontSize} min={14} max={44} step={1} suffix="px" onChange={v => set(p => { p.prompter.fontSize = v; })} />
          <Slider label="Line spacing" value={pp.lineHeight} min={1.2} max={2.2} step={0.05} onChange={v => set(p => { p.prompter.lineHeight = v; })} />
          <Slider label="Background opacity" value={Math.round(pp.opacity * 100)} min={30} max={100} step={1} suffix="%" onChange={v => set(p => { p.prompter.opacity = v / 100; })} />
          <Slider label="Auto-scroll speed" value={pp.autoScrollSpeed} min={5} max={120} step={1} suffix=" px/s" onChange={v => set(p => { p.prompter.autoScrollSpeed = v; })} />
          <Slider label="Speaking pace" value={pp.pace} min={PACE_RANGE.min} max={PACE_RANGE.max} step={5} suffix=" words/min" onChange={v => set(p => { p.prompter.pace = v; })} />
          <p className="muted small">Used to estimate how long your scripts take to say. Voice following replaces it with your own pace once it has followed you for a minute.</p>
          <label className="check-row"><input type="checkbox" checked={pp.showTimer} onChange={e => { const on = e.target.checked; set(p => { p.prompter.showTimer = on; }); }} />Show elapsed-time timer</label>
        </section>

        <section>
          <h3><Icon name="shield" size={15} /> Screen-sharing privacy</h3>
          <label className="check-row"><input type="checkbox" checked={pp.captureExclusion} onChange={e => { const on = e.target.checked; set(p => { p.prompter.captureExclusion = on; }); }} />
            Hide the teleprompter from screen capture</label>
          <p className="muted small">
            Uses the Windows setting that excludes a window from screen capture (Windows 10 version 2004 or later).
            The teleprompter shows whether Windows accepted the request and re-checks it every few seconds. That tells
            you what Windows accepted, not what your meeting's viewers receive. Protection depends on the sharing app using
            standard Windows capture. <strong>It is not guaranteed.</strong> Test it before you present by sharing
            your screen to a test meeting and checking what attendees see. The safest setup is to share only the
            application window you want people to see, not your whole screen. On macOS 15 and later many apps still
            capture the window, so Undercue shows protection there as "Limited".
          </p>
        </section>

        <section>
          <h3>Keyboard shortcuts</h3>
          <label className="check-row"><input type="checkbox" checked={pp.globalShortcuts} onChange={e => { const on = e.target.checked; set(p => { p.prompter.globalShortcuts = on; }); }} />
            Work while another app (e.g. Teams or your browser) is focused</label>
          <p className="muted small">When on, Undercue asks Windows to reserve only the key combinations listed below, and only while the teleprompter is open. It does not see or record any other keys.</p>
          <p className="muted small"><strong>Panic hide / show</strong> and <strong>Click-through</strong> are safety controls: they are always reserved while Undercue is running, even with the option above off, so you can hide the script or regain the mouse at any moment. If another app already uses one of them, Undercue says so and the buttons in the bar at the top of this window do the same job.</p>
          <div className="shortcut-grid">
            {(Object.keys(SHORTCUT_LABELS) as (keyof Shortcuts)[]).map(k => (
              <ShortcutRow key={k} label={SHORTCUT_LABELS[k]} value={prefs.shortcuts[k]}
                taken={Object.entries(prefs.shortcuts).filter(([kk]) => kk !== k).map(([, v]) => v)}
                onChange={v => set(p => { p.shortcuts[k] = v; })} />
            ))}
          </div>
          <button className="btn ghost small" onClick={() => set(p => { p.shortcuts = { ...DEFAULT_SHORTCUTS }; })}>Reset to defaults</button>
        </section>

        <AiSettings prefs={prefs} set={set} />

        <section>
          <h3>Your data</h3>
          <p className="muted small">Everything is stored only on this computer, in:</p>
          <code className="path">{dir}</code>
          <p className="muted small">Undercue works offline, sends no telemetry and has no account or sign-in. Its only connection is to an AI program on this computer, and only if you turn on Local model.</p>
        </section>
      </div>
    </Modal>
  );
}

function AiSettings({ prefs, set }: { prefs: Prefs; set: (fn: (p: Prefs) => void) => Promise<void> }) {
  const ai = prefs.ai;
  const [endpoint, setEndpoint] = useState(ai.endpoint);
  // What is typed shows at once; the saved name follows a moment later.
  const [model, setModel] = useState(ai.model);
  const saveModel = (name: string) => { setModel(name); set(p => { p.ai.model = name.trim(); }); };
  const [models, setModels] = useState<string[] | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const check = async () => {
    setStatus({ ok: true, msg: 'Checking…' });
    try {
      const list = await localProvider(endpoint).listModels();
      setModels(list);
      let used = model;
      await set(p => { p.ai.endpoint = endpoint; if (list.length && !list.includes(p.ai.model)) p.ai.model = list.find(m => m.startsWith('phi4-mini')) ?? list[0]; used = p.ai.model; });
      setModel(used);
      setStatus(list.length ? { ok: true, msg: `Connected. ${list.length} model${list.length === 1 ? '' : 's'} available.` } : { ok: false, msg: 'Connected, but no local models are installed. Run: ollama pull phi4-mini' });
    } catch (e) { setModels(null); setStatus({ ok: false, msg: e instanceof Error ? e.message : String(e) }); }
  };
  const MODES: { k: AiMode; label: string }[] = [{ k: 'off', label: 'Off' }, { k: 'local', label: 'Local model' }, { k: 'copy', label: 'Copy prompt' }];
  return (
    <section>
      <h3><Icon name="sparkle" size={15} /> AI assistant (optional)</h3>
      <div className="row"><span>Mode</span>
        <div className="seg small">{MODES.map(m => <button key={m.k} className={ai.mode === m.k ? 'on' : ''} onClick={() => set(p => { p.ai.mode = m.k; })}>{m.label}</button>)}</div>
      </div>
      {ai.mode === 'off' && <p className="muted small">The assistant can turn a section’s notes into words to say, and suggest transitions. You review every suggestion and a fact check flags anything that is not in your notes. It is off until you choose a mode.</p>}
      {ai.mode === 'local' && (
        <>
          <p className="muted small">Uses a free model running on this computer through <b>Ollama</b> (installs without admin rights). One-off setup: install Ollama, then run <code>ollama pull phi4-mini</code>. Undercue connects only to this computer (127.0.0.1) and refuses Ollama’s cloud models, which would send your text to Ollama’s servers.</p>
          <div className="row"><span>Address</span><input className="input" style={{ height: 30 }} value={endpoint} onChange={e => setEndpoint(e.target.value)} onBlur={() => set(p => { p.ai.endpoint = endpoint.trim() || DEFAULT_AI.endpoint; })} />
            <button className="btn small" onClick={check}>Check</button></div>
          <div className="row"><span>Model</span>
            {models && models.length
              ? <select className="input" style={{ height: 30 }} value={ai.model} onChange={e => saveModel(e.target.value)}>{models.map(m => <option key={m}>{m}</option>)}</select>
              : <input className="input" style={{ height: 30 }} value={model} onChange={e => saveModel(e.target.value)} />}
          </div>
          {status && <p className={`small ${status.ok ? 'muted' : 'err'}`}>{status.msg}</p>}
        </>
      )}
      {ai.mode === 'copy' && <p className="muted small">Undercue builds the prompt; you paste it into an AI tool your company approves and paste the reply back. Undercue checks the reply against your notes before you use it. Undercue itself makes no network connection.</p>}
      {ai.mode !== 'off' && (
        <label className="check-row small"><input type="checkbox" checked={ai.logText} onChange={e => { const on = e.target.checked; set(p => { p.ai.logText = on; }); }} />Include the text sent and received in the local AI log (off: only timings and counts are logged)</label>
      )}
    </section>
  );
}

function Slider({ label, value, min, max, step, suffix, onChange }: { label: string; value: number; min: number; max: number; step: number; suffix?: string; onChange: (v: number) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <label className="row slider">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={v} onChange={e => setV(Number(e.target.value))} onPointerUp={() => onChange(v)} onKeyUp={() => onChange(v)} />
      <span className="val">{Number.isInteger(step) ? v : v.toFixed(2)}{suffix}</span>
    </label>
  );
}

function ShortcutRow({ label, value, taken, onChange }: { label: string; value: string; taken: string[]; onChange: (v: string) => void }) {
  const [rec, setRec] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!rec) return;
    const k = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') { setRec(false); return; }
      const acc = accelFromEvent(e);
      if (!acc) return;
      const why = reservedReason(acc) ?? (taken.includes(acc) ? 'Already used by another Undercue shortcut' : null);
      if (why) { setErr(`${prettyAccel(acc)}: ${why}`); return; }
      setErr(null); setRec(false); onChange(acc);
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [rec, taken, onChange]);
  return (
    <div className="shortcut-row">
      <span>{label}</span>
      <button className={`kbd-btn${rec ? ' rec' : ''}`} onClick={() => { setErr(null); setRec(r => !r); }}>
        {rec ? 'Press keys… (Esc to cancel)' : prettyAccel(value)}
      </button>
      {err && <span className="err small">{err}</span>}
    </div>
  );
}
