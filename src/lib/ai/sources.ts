// Turns a section's rich text into numbered SOURCE items for the model.
// Pure string processing (no DOM), so it runs in tests too.

import type { Section } from '../../model';
import type { AiTask, SourceItem, SourceKind } from './types';

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

/** Splits editor HTML into plain-text blocks (paragraphs, list items, headings). */
export function htmlBlocks(html: string): { text: string; cue: boolean }[] {
  if (!html) return [];
  const out: { text: string; cue: boolean }[] = [];
  const re = /<(p|li|h2|h3)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m: RegExpExecArray | null;
  // list items contain <p>; take the innermost blocks only
  const flat = html.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner: string) =>
    `<li>${inner.replace(/<\/p>\s*<p>/gi, ' — ').replace(/<\/?p\b[^>]*>/gi, '')}</li>`);
  while ((m = re.exec(flat))) {
    const text = m[2].replace(/<[^>]+>/g, '').replace(/&[a-z#0-9]+;/gi, e => ENTITIES[e] ?? e).replace(/\s+/g, ' ').trim();
    if (text) out.push({ text, cue: m[1].toLowerCase() === 'h3' });
  }
  return out;
}

export interface TaskContext {
  section: Section;
  next?: Section;
}

/** Builds the SOURCE list for a task. Action cues are included as context. */
export function buildSources(task: AiTask, ctx: TaskContext): SourceItem[] {
  const items: SourceItem[] = [];
  let n = 0;
  const add = (kind: SourceKind, text: string, prefix = 'S') => items.push({ id: `${prefix}${++n}`, kind, text: text.slice(0, 1200) });
  const s = ctx.section;
  if (task === 'speakable') {
    for (const b of htmlBlocks(s.script)) add(b.cue ? 'action' : 'script', b.text);
    for (const b of htmlBlocks(s.points)) add('point', b.text);
    for (const b of htmlBlocks(s.reminders)) add('reminder', b.text);
    for (const b of htmlBlocks(s.actions)) add('action', b.text);
  } else {
    const script = htmlBlocks(s.script).filter(b => !b.cue);
    const tail = script.slice(-2);
    for (const b of (tail.length ? tail : htmlBlocks(s.points).slice(-2))) add('script', b.text);
    n = 0;
    if (ctx.next) {
      add('next', `Next section title: ${ctx.next.title}`, 'N');
      for (const b of htmlBlocks(ctx.next.points).slice(0, 3)) add('next', b.text, 'N');
      if (n < 2) for (const b of htmlBlocks(ctx.next.script).filter(x => !x.cue).slice(0, 1)) add('next', b.text, 'N');
    }
  }
  return items.slice(0, 60);
}

/** All source text joined, used by the fact check. */
export const sourceText = (items: SourceItem[]) => items.map(i => i.text).join('\n');
