// Read-only rendering of a section, shared by the editor preview and the
// teleprompter. Content is always passed through the allow-list sanitiser.
import { useMemo } from 'react';
import type { Density, DisplayMode, Section } from '../model';
import { condenseHtml } from '../lib/condense';
import { isEmptyHtml, sanitize } from '../lib/sanitize';

export function Rich({ html, className }: { html: string; className?: string }) {
  const clean = useMemo(() => sanitize(html), [html]);
  return <div className={`rich ${className ?? ''}`} dangerouslySetInnerHTML={{ __html: clean }} />;
}

/** Short view of the script: one line per paragraph. `data-para` matches voice following's paragraph index. */
function Condensed({ html, density }: { html: string; density: 'prompts' | 'keywords' }) {
  const items = useMemo(() => condenseHtml(sanitize(html), density), [html, density]);
  return (
    <ul className={`sv-condensed ${density}`}>
      {items.map(it => <li key={it.para} data-para={it.para} className={it.cue ? 'cue' : undefined}>{it.text}</li>)}
    </ul>
  );
}

export function SectionView({ s, next, mode, density = 'full', hideReminders }: { s: Section; next?: Section; mode: DisplayMode; density?: Density; hideReminders?: boolean }) {
  const has = (h: string) => !isEmptyHtml(h);
  const condensed = density !== 'full' && has(s.script);
  const showActions = mode !== 'focus' && has(s.actions);
  // smart prompts always include the reminders; keywords show only the essentials
  const showReminders = density === 'keywords' || hideReminders ? false : (mode !== 'focus' || density === 'prompts') && has(s.reminders);
  const showPoints = mode === 'full' && density !== 'keywords' && has(s.points);
  const fallbackScript = !has(s.script);
  return (
    <div className="sv">
      {showReminders && (
        <div className="sv-block remind"><div className="sv-label">Don’t forget</div><Rich html={s.reminders} /></div>
      )}
      {/* In the short views the full script stays in the page, hidden, so voice following can still track it. */}
      {has(s.script) && <Rich html={s.script} className={`sv-script${condensed ? ' is-hidden' : ''}`} />}
      {condensed && <Condensed html={s.script} density={density as 'prompts' | 'keywords'} />}
      {fallbackScript && has(s.points) && mode !== 'full' && <Rich html={s.points} className="sv-script sv-fallback" />}
      {fallbackScript && !has(s.points) && <p className="sv-empty">No script for this section.</p>}
      {showActions && (
        <div className="sv-block action"><div className="sv-label">Do</div><Rich html={s.actions} /></div>
      )}
      {showPoints && (
        <div className="sv-block point"><div className="sv-label">Key points</div><Rich html={s.points} /></div>
      )}
      {mode === 'full' && next && has(next.points) && (
        <div className="sv-block upcoming"><div className="sv-label">Coming up in “{next.title}”</div><Rich html={next.points} /></div>
      )}
      {mode === 'full' && (has(s.transition) || next) && (
        <div className="sv-block transition">
          <div className="sv-label">Transition</div>
          {has(s.transition) ? <Rich html={s.transition} /> : <p className="rich">Up next: <strong>{next!.title}</strong></p>}
        </div>
      )}
    </div>
  );
}
