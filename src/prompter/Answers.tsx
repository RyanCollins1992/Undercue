// Quick answers: type a word, choose a line from the Reference sections.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Section } from '../model';
import { findAnswers, type Answer } from '../lib/answers';
import { Icon } from '../components/Icon';

export function Answers({ refs, needsClick, onTyping, onChoose, onClose }: { refs: Section[]; needsClick: boolean; onTyping: () => void; onChoose: (a: Answer) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  /** Enter or Esc, held down. It counts when let go: a held key would carry on into the meeting app. */
  const held = useRef<string | null>(null);
  const found = useMemo(() => findAnswers(refs, query), [refs, query]);
  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => { list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [at, found]);

  if (!refs.length) return <p className="p-note">This script has no Reference sections yet. In the editor, set a section's type to Reference, and you can search it here.</p>;
  const move = (d: number) => setAt(i => Math.max(0, Math.min(found.length - 1, i + d)));
  return (
    <>
      <input ref={input} className="p-search" type="text" placeholder="Type a word from the question" aria-label="Search your Reference sections" role="combobox" aria-expanded="true" aria-controls="answers"
        aria-activedescendant={found.length ? `answer-${at}` : undefined} value={query} onChange={e => { setQuery(e.target.value); setAt(0); onTyping(); }}
        onBlur={() => { held.current = null; }}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
          else if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); held.current = e.key; }
        }}
        onKeyUp={e => {
          if (e.key !== held.current) return;
          held.current = null;
          if (e.key === 'Escape') onClose(); else if (found[at]) onChoose(found[at]);
        }} />
      {needsClick && <p className="p-note warn" role="alert">Click the box to type. Windows kept the keyboard in your other app.</p>}
      <div id="answers" role="listbox" aria-label="Answers" ref={list}>
        {found.map((a, i) => (
          <button key={`${a.section}-${i}`} id={`answer-${i}`} role="option" aria-selected={i === at} tabIndex={-1} className={`p-row${i === at ? ' cur' : ''}`} onClick={() => onChoose(a)}>
            <Icon name="book" size={13} />
            <span className="p-answer"><span className="p-row-title">{a.text ?? a.title}</span>{a.text && <span className="p-answer-from">{a.title}</span>}</span>
          </button>
        ))}
      </div>
      {!found.length && <p className="p-note" role="status">Nothing found. Try fewer words, or just the start of one.</p>}
      <p className="p-note">↑ ↓ to move, Enter to open, Esc to close. Your place in the script is kept.</p>
    </>
  );
}
