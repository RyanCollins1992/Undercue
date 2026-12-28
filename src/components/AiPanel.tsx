// AI assistant panel: shows exactly what will be sent, runs the task (local
// model or copy-prompt), and lets the presenter review every paragraph with
// the fact-check flags before anything is applied. Nothing is automatic.
import { useMemo, useRef, useState } from 'react';
import type { AiPrefs, Section } from '../model';
import { buildSources } from '../lib/ai/sources';
import { buildCopyText } from '../lib/ai/prompt';
import { parsePasted } from '../lib/ai/validate';
import { factCheck, type FactCheck } from '../lib/ai/factcheck';
import { suspiciousItems } from '../lib/ai/guard';
import { runTask, paragraphsToHtml, type Proposal } from '../lib/ai/assistant';
import { aiLog, localProvider } from '../lib/ai/local';
import type { AiTask } from '../lib/ai/types';
import { hint } from '../lib/hints';
import { Modal } from './Dialogs';
import { Icon } from './Icon';

interface Props {
  ai: AiPrefs;
  section: Section;
  next?: Section;
  onApply(field: 'script' | 'transition', html: string, how: 'replace' | 'append'): void;
  onClose(): void;
}

type Stage =
  | { k: 'choose' }
  | { k: 'running' }
  | { k: 'copy' }
  | { k: 'review'; proposal: Proposal; plain?: boolean }
  | { k: 'error'; message: string };

const TASKS: { k: AiTask; title: string; desc: string }[] = [
  { k: 'speakable', title: 'Make speakable', desc: 'Write the speaking script from this section’s notes, talking points and reminders.' },
  { k: 'transition', title: 'Suggest a transition', desc: 'One or two sentences to move into the next section.' },
];

export function AiPanel({ ai, section, next, onApply, onClose }: Props) {
  const [task, setTask] = useState<AiTask>('speakable');
  const [stage, setStage] = useState<Stage>({ k: 'choose' });
  const [texts, setTexts] = useState<string[]>([]);
  const [keep, setKeep] = useState<boolean[]>([]);
  const [pasted, setPasted] = useState('');
  const [copied, setCopied] = useState(false);
  const alive = useRef(true);
  const items = useMemo(() => buildSources(task, { section, next }), [task, section, next]);
  const copyText = useMemo(() => buildCopyText(task, section.title, items), [task, section.title, items]);
  const suspicious = useMemo(() => suspiciousItems(items), [items]);

  const close = () => { alive.current = false; onClose(); };
  const showReview = (proposal: Proposal, plain = false) => {
    setTexts(proposal.output.paragraphs.map(p => p.text));
    setKeep(proposal.output.paragraphs.map(() => true));
    setStage({ k: 'review', proposal, plain });
  };

  const run = async () => {
    if (ai.mode === 'copy') { setStage({ k: 'copy' }); return; }
    setStage({ k: 'running' });
    const r = await runTask(localProvider(ai.endpoint), task, { section, next }, ai.model);
    if (!alive.current) return;
    if (!r.ok) { aiLog({ task, model: ai.model, ok: false, error: r.error, attempts: r.attempts }); setStage({ k: 'error', message: r.error }); return; }
    aiLog({ task, ok: true, ...r.proposal.meta, clean: r.proposal.check.clean,
      ...(ai.logText ? { sent: r.proposal.items, received: r.proposal.output } : {}) });
    showReview(r.proposal);
  };

  const checkPasted = () => {
    const r = parsePasted(pasted, items, { singleParagraph: task === 'transition' });
    if (!r.ok) { setStage({ k: 'error', message: r.error }); return; }
    const plain = 'plain' in r && !!r.plain;
    const check = factCheck(task, r.value, items, { requireCitations: !plain });
    showReview({ task, items, output: r.value, check, meta: { model: 'pasted reply', promptVersion: '', attempts: 1, ms: 0, finishReason: 'stop' } }, plain);
  };

  // re-check edited paragraphs live, so edits that remove a problem clear its flag
  const liveCheck: FactCheck | null = useMemo(() => {
    if (stage.k !== 'review') return null;
    const out = { ...stage.proposal.output, paragraphs: stage.proposal.output.paragraphs.map((p, i) => ({ ...p, text: texts[i] ?? p.text })) };
    return factCheck(task, out, stage.proposal.items, { requireCitations: !stage.plain });
  }, [stage, texts, task]);

  const apply = (how: 'replace' | 'append') => {
    if (stage.k !== 'review') return;
    const chosen = texts.filter((_, i) => keep[i]);
    if (!chosen.length) return;
    aiLog({ task, model: stage.proposal.meta.model, accepted: true, how, kept: chosen.length, of: texts.length, edited: texts.some((t, i) => t !== stage.proposal.output.paragraphs[i].text) });
    onApply(task === 'transition' ? 'transition' : 'script', paragraphsToHtml(chosen), how);
    close();
  };
  const discard = () => {
    if (stage.k === 'review') aiLog({ task, model: stage.proposal.meta.model, accepted: false });
    close();
  };

  return (
    <Modal title="AI assistant" onClose={discard} wide>
      <div className="ai">
        <div className="ai-mode muted small">
          <Icon name="sparkle" size={13} />
          {ai.mode === 'local' ? <>Model: <b>{ai.model}</b>. Undercue sends your text only to the AI server on this computer, and refuses Ollama’s cloud models.</> : <>Copy-prompt mode. You paste the prompt into an AI tool your company approves.</>}
        </div>

        {(stage.k === 'choose' || stage.k === 'error') && (
          <>
            <div className="ai-tasks">
              {TASKS.map(t => (
                <button key={t.k} className={`ai-task${task === t.k ? ' on' : ''}`} onClick={() => setTask(t.k)} disabled={t.k === 'transition' && !next}>
                  <strong>{t.title}</strong><span>{t.k === 'transition' && next ? `To “${next.title}”.` : t.desc}</span>
                </button>
              ))}
            </div>
            <details className="ai-sent">
              <summary>What will be {ai.mode === 'local' ? 'sent to the model' : 'in the prompt'} ({items.length} item{items.length === 1 ? '' : 's'} from this section{task === 'transition' ? ' and the next' : ''})</summary>
              <ol>{items.map(i => <li key={i.id}><code>{i.id}</code> <span className="muted">{i.kind}</span> {i.text}</li>)}</ol>
            </details>
            {suspicious.length > 0 && <div className="flag warn"><Icon name="alert" size={15} /><span>{suspicious.join(', ')} {suspicious.length === 1 ? 'looks' : 'look'} like instructions aimed at an AI (possibly hidden in the file you imported). {suspicious.length === 1 ? 'It is' : 'They are'} sent as text only, and any suggestion that repeats {suspicious.length === 1 ? 'it' : 'them'} will be flagged. Consider removing {suspicious.length === 1 ? 'it' : 'them'} from the section first.</span></div>}
            {stage.k === 'error' && <div className="flag warn"><Icon name="alert" size={15} /><span>{stage.message}</span></div>}
            <div className="modal-actions">
              <button className="btn ghost" onClick={close}>Cancel</button>
              <button className="btn primary" {...hint(ai.mode === 'copy' ? 'Get prompt' : 'Write it', ai.mode === 'copy' ? 'Makes a prompt from your notes for you to copy.' : 'Asks the AI model on this computer for wording. You review it before it is used.')} onClick={run} disabled={!items.length}><Icon name="sparkle" size={14} />{ai.mode === 'copy' ? 'Get prompt' : 'Write it'}</button>
            </div>
          </>
        )}

        {stage.k === 'running' && (
          <div className="ai-running"><div className="spinner" /><p>Writing with <b>{ai.model}</b>…</p><p className="muted small">On a laptop without a graphics card this can take up to a minute.</p></div>
        )}

        {stage.k === 'copy' && (
          <>
            <p className="small">1. Copy this prompt into an AI tool your company approves. Don’t paste confidential material into tools that aren’t approved.</p>
            <textarea className="ai-text" readOnly value={copyText} rows={7} onFocus={e => e.target.select()} />
            <button className="btn small ghost" {...hint('Copy prompt', 'Copies this text so you can paste it into an AI tool.')} onClick={async () => { await navigator.clipboard.writeText(copyText).catch(() => {}); setCopied(true); }}><Icon name={copied ? 'check' : 'copy'} size={13} />{copied ? 'Copied' : 'Copy prompt'}</button>
            <p className="small">2. Paste its reply here. Undercue checks it against your notes before you use it.</p>
            <textarea className="ai-text" rows={6} value={pasted} onChange={e => setPasted(e.target.value)} placeholder='{"paragraphs": [...]} or plain text' />
            <div className="modal-actions">
              <button className="btn ghost" onClick={() => setStage({ k: 'choose' })}>Back</button>
              <button className="btn primary" onClick={checkPasted} disabled={!pasted.trim()}>Check reply</button>
            </div>
          </>
        )}

        {stage.k === 'review' && liveCheck && (
          <>
            <Summary check={liveCheck} plain={!!stage.plain} />
            <div className="ai-paras">
              {texts.map((t, i) => {
                const pc = liveCheck.paragraphs[i];
                return (
                  <div key={i} className={`ai-para${keep[i] ? '' : ' off'}`}>
                    <label className="check-row small"><input type="checkbox" checked={keep[i]} onChange={e => setKeep(k => k.map((v, j) => (j === i ? e.target.checked : v)))} />Use paragraph {i + 1}</label>
                    <textarea className="ai-text" rows={Math.min(6, Math.max(2, Math.ceil(t.length / 80)))} value={t} onChange={e => setTexts(x => x.map((v, j) => (j === i ? e.target.value : v)))} />
                    <div className="ai-flags">
                      {pc.added.length > 0 && <span className="ai-chip bad" title="These do not appear anywhere in your notes. Check them or remove them.">Not in your notes: {pc.added.join(', ')}</span>}
                      {(pc.badIds.length > 0 || pc.noCitation) && !stage.plain && <span className="ai-chip warn">No valid source given</span>}
                      {pc.injected && <span className="ai-chip bad" title="This paragraph repeats a line that looked like instructions to an AI.">Repeats suspicious instructions</span>}
                      {pc.weakCitation && <span className="ai-chip warn">Doesn’t match the source it cites</span>}
                      {!stage.plain && stage.proposal.output.paragraphs[i].sourceIds.length > 0 && <span className="ai-chip">From {stage.proposal.output.paragraphs[i].sourceIds.join(', ')}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="modal-actions">
              <button className="btn ghost" onClick={discard}>Discard</button>
              <button className="btn ghost" {...hint('Try again', 'Goes back so you can ask for new wording.')} onClick={() => setStage({ k: 'choose' })}><Icon name="refresh" size={13} />Try again</button>
              {task === 'speakable' && <button className="btn ghost" onClick={() => apply('append')} disabled={!keep.some(Boolean)}>Add to end of script</button>}
              <button className="btn primary" onClick={() => apply('replace')} disabled={!keep.some(Boolean)}>{task === 'speakable' ? 'Replace script' : 'Use as transition'}</button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

function Summary({ check, plain }: { check: FactCheck; plain: boolean }) {
  const added = check.paragraphs.reduce((n, p) => n + p.added.length, 0);
  return (
    <div className="ai-summary">
      {check.clean && !plain
        ? <div className="flag info"><Icon name="check" size={15} /><span>Fact check passed: every number, name and technical term comes from your notes. Still read it before you use it.</span></div>
        : (
          <>
            {check.paragraphs.some(p => p.injected) && <div className="flag bad"><Icon name="alert" size={15} /><span>A suggestion repeats text that looked like instructions to an AI. Don’t use it as is.</span></div>}
            {added > 0 && <div className="flag bad"><Icon name="alert" size={15} /><span>{added} term{added === 1 ? '' : 's'} not found in your notes (red). The model may have invented them.</span></div>}
            {check.missing.length > 0 && <div className="flag warn"><Icon name="info" size={15} /><span>Left out from your notes: {check.missing.slice(0, 12).join(', ')}{check.missing.length > 12 ? '…' : ''}</span></div>}
            {check.unsure.length > 0 && <div className="flag warn"><Icon name="info" size={15} /><span>The model was unsure about {check.unsure.join(', ')} (or found instructions in them and ignored them).</span></div>}
            {plain && <div className="flag info"><Icon name="info" size={15} /><span>Plain-text reply: no source references, so only the “not in your notes” check applies.</span></div>}
          </>
        )}
    </div>
  );
}
