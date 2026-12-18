// Validates the model's reply against the output contract. Model text is not
// data until it passes this check.

import type { AiOutput, SourceItem } from './types';

export type Parsed = { ok: true; value: AiOutput } | { ok: false; error: string };

/** Extracts the JSON object from a reply that may be wrapped in code fences or prose. */
export function extractJson(content: string): string | null {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : content;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  return start >= 0 && end > start ? body.slice(start, end + 1) : null;
}

const strList = (v: unknown) => Array.isArray(v) && v.every(x => typeof x === 'string');

export function parseOutput(content: string, items: SourceItem[], opts: { singleParagraph?: boolean } = {}): Parsed {
  const json = extractJson(content);
  if (!json) return { ok: false, error: 'The reply did not contain a JSON object.' };
  let raw: unknown;
  try { raw = JSON.parse(json); } catch (e) { return { ok: false, error: `The JSON could not be read: ${(e as Error).message}` }; }
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'The reply is not a JSON object.' };
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.paragraphs) || !r.paragraphs.length) return { ok: false, error: '"paragraphs" must be a non-empty list.' };
  const ids = new Set(items.map(i => i.id));
  const paragraphs = [];
  for (const [i, p] of r.paragraphs.entries()) {
    if (!p || typeof p !== 'object') return { ok: false, error: `paragraphs[${i}] is not an object.` };
    const pp = p as Record<string, unknown>;
    if (typeof pp.text !== 'string' || !pp.text.trim()) return { ok: false, error: `paragraphs[${i}].text must be non-empty text.` };
    if (pp.text.length > 2000) return { ok: false, error: `paragraphs[${i}].text is too long.` };
    if (pp.sourceIds !== undefined && !strList(pp.sourceIds)) return { ok: false, error: `paragraphs[${i}].sourceIds must be a list of ids.` };
    paragraphs.push({ text: pp.text.trim(), sourceIds: ((pp.sourceIds as string[]) ?? []).map(s => s.trim()) });
  }
  if (paragraphs.length > 12) return { ok: false, error: 'Too many paragraphs (more than 12).' };
  if (opts.singleParagraph && paragraphs.length !== 1) {
    // be forgiving: join into one paragraph rather than failing
    const joined = { text: paragraphs.map(p => p.text).join(' '), sourceIds: [...new Set(paragraphs.flatMap(p => p.sourceIds))] };
    paragraphs.splice(0, paragraphs.length, joined);
  }
  const keep = (v: unknown) => (strList(v) ? (v as string[]).filter(x => ids.has(x)) : []);
  return { ok: true, value: { paragraphs, notUsed: keep(r.notUsed), unsure: keep(r.unsure) } };
}

/** Copy-prompt mode: accepts the JSON reply, or plain text (then without citations). */
export function parsePasted(text: string, items: SourceItem[], opts: { singleParagraph?: boolean } = {}): Parsed & { plain?: boolean } {
  const asJson = parseOutput(text, items, opts);
  if (asJson.ok) return asJson;
  const paras = text.split(/\n\s*\n/).map(t => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!paras.length) return { ok: false, error: 'Nothing was pasted.' };
  const list = opts.singleParagraph ? [paras.join(' ')] : paras.slice(0, 12);
  return { ok: true, plain: true, value: { paragraphs: list.map(t => ({ text: t.slice(0, 2000), sourceIds: [] })), notUsed: [], unsure: [] } };
}
