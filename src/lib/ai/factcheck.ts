// Deterministic fact check of an AI rewrite against the presenter's own
// material (no second AI call). Grounding rule from the course: no new claims.
//
//   added    – numbers, names, code and technical terms in the rewrite that do
//              not appear anywhere in the SOURCE  → shown in red
//   missing  – such terms from talking points / script / reminders that the
//              rewrite dropped                      → shown in amber
//   citations – each paragraph must cite real SOURCE ids that share wording

import type { AiOutput, AiTask, SourceItem } from './types';
import { echoesSuspicious, suspiciousItems } from './guard';

const STOP = new Set(('the a an and or but of to in on at for with from by is are was were be been it its this that these those you your we our i me my let us so as if then than there here have has had do does will can just also into about up out not no').split(' '));
const COMMON_CAPS = new Set(['I', "I'll", "I'm", "I've", "I'd", 'OK', 'Okay', "Let's", 'So', 'Now', 'Next', 'First', 'Then', 'Here', 'This', 'That', 'Today', 'Finally', 'And', 'But', 'Just', 'Before', 'After', 'When', 'Once', 'Again', 'Also', 'You', 'We', 'It', 'If', 'Thanks', 'Thank']);

const norm = (s: string) => s.toLowerCase().replace(/[’‘`]/g, "'").replace(/[“”]/g, '"');

/** Terms that carry facts: numbers, codes, technical tokens, proper nouns, quoted text. */
export function factTerms(text: string): string[] {
  const terms = new Set<string>();
  for (const m of text.matchAll(/\d+(?:[.,:]\d+)*%?/g)) terms.add(m[0].replace(/[.,]$/, ''));
  for (const m of text.matchAll(/[A-Za-z][A-Za-z0-9]*(?:[-_./][A-Za-z0-9]+)+/g)) if (/\d|[_/]|[a-z][A-Z]/.test(m[0]) || m[0].includes('.')) terms.add(m[0].replace(/\.$/, ''));
  for (const m of text.matchAll(/\b[a-z]+[A-Z][A-Za-z0-9]*\b|\b[A-Z][a-z]+[A-Z][A-Za-z0-9]*\b/g)) terms.add(m[0]);   // camelCase, ClaimCenter
  for (const m of text.matchAll(/\b[A-Z]{2,}[A-Z0-9]*\b/g)) terms.add(m[0]);                                         // RAG, API, JSON
  // Capitalised words that are not at the start of a sentence (Python, Streamlit, Kufri)
  for (const m of text.matchAll(/(?<![.!?]\s|^|["“(]\s?)\b[A-Z][a-z]{2,}\b/gm)) if (!COMMON_CAPS.has(m[0])) terms.add(m[0]);
  for (const m of text.matchAll(/["“]([^"”]{3,60})["”]/g)) terms.add(m[1]);
  return [...terms];
}

const contentWords = (s: string) => new Set(norm(s).split(/[^a-z0-9']+/).filter(w => w.length >= 4 && !STOP.has(w)).map(w => w.replace(/(ing|ed|es|s)$/, '')));

function present(term: string, haystack: string): boolean {
  const t = norm(term);
  if (haystack.includes(t)) return true;
  if (/^\d/.test(t)) return haystack.replace(/,/g, '').includes(t.replace(/,/g, ''));
  // tolerate simple plurals / possessives (Claim vs Claims, Python's)
  return haystack.includes(t.replace(/'s$/, '').replace(/s$/, ''));
}

export interface ParagraphCheck { added: string[]; badIds: string[]; noCitation: boolean; weakCitation: boolean; injected: boolean }
export interface FactCheck {
  paragraphs: ParagraphCheck[];
  missing: string[];
  notUsed: string[];
  unsure: string[];
  /** true when nothing needs the presenter's attention */
  clean: boolean;
}

export function factCheck(task: AiTask, out: AiOutput, items: SourceItem[], opts: { requireCitations?: boolean } = {}): FactCheck {
  const requireCitations = opts.requireCitations ?? true;
  const all = norm(items.map(i => i.text).join('\n'));
  const byId = new Map(items.map(i => [i.id, i]));
  const outText = norm(out.paragraphs.map(p => p.text).join('\n'));
  const suspicious = suspiciousItems(items);

  const paragraphs = out.paragraphs.map(p => {
    const added = factTerms(p.text).filter(t => !present(t, all));
    const badIds = p.sourceIds.filter(id => !byId.has(id));
    const cited = p.sourceIds.map(id => byId.get(id)).filter(Boolean) as SourceItem[];
    const noCitation = requireCitations && cited.length === 0;
    let weakCitation = false;
    if (requireCitations && cited.length) {
      const pw = contentWords(p.text);
      const cw = contentWords(cited.map(c => c.text).join(' '));
      weakCitation = ![...pw].some(w => cw.has(w));
    }
    return { added, badIds, noCitation, weakCitation, injected: echoesSuspicious(p.text, items, suspicious) };
  });

  // terms the presenter must get across (actions are optional to say)
  const mustKinds = task === 'speakable' ? new Set(['point', 'script', 'reminder']) : new Set<string>();
  const mustTerms = new Set(items.filter(i => mustKinds.has(i.kind) && !suspicious.includes(i.id)).flatMap(i => factTerms(i.text)));
  const missing = [...mustTerms].filter(t => !present(t, outText));

  const clean = paragraphs.every(p => !p.added.length && !p.badIds.length && !p.noCitation && !p.weakCitation && !p.injected) && !missing.length && !out.unsure.length;
  return { paragraphs, missing, notUsed: out.notUsed, unsure: out.unsure, clean };
}
