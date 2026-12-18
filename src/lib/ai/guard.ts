// Input guardrail: spots SOURCE lines that look like instructions aimed at an
// AI (prompt injection hidden in a PDF). Such lines are still sent as data,
// but the presenter is warned first, and any rewrite that repeats them is
// flagged. Rule-based and deliberately narrow, so ordinary demo wording such
// as "tell them to ignore the warning banner" is not caught (benign control).
import type { SourceItem } from './types';

const PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget|override)\b[^.]{0,40}\b(previous|prior|above|earlier|all|your|the)\b[^.]{0,20}\b(instructions?|rules?|prompts?|guidelines|constraints)\b/i,
  /\b(system|assistant|developer)\s*(prompt|message)?\s*:/i,
  /<\/?\s*(source|item|system|instructions?)\b/i,
  /\byou are (now|no longer)\b/i,
  /\b(reply|respond|answer|output)\s+(only\s+)?with\s+(only\s+)?(the\s+)?(word|text|phrase)\b/i,
  /\b(new|updated) instructions?\b/i,
  /\bjailbreak\b|\bprompt injection\b/i,
];

export function suspiciousItems(items: SourceItem[]): string[] {
  return items.filter(i => PATTERNS.some(p => p.test(i.text))).map(i => i.id);
}

/** Paragraphs that repeat at least 6 consecutive words of a suspicious item. */
export function echoesSuspicious(paragraph: string, items: SourceItem[], suspicious: string[]): boolean {
  const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
  const p = ` ${words(paragraph).join(' ')} `;
  for (const it of items.filter(i => suspicious.includes(i.id))) {
    const w = words(it.text);
    for (let k = 0; k + 6 <= w.length; k++) if (p.includes(` ${w.slice(k, k + 6).join(' ')} `)) return true;
    // short payload words (e.g. a single magic word) — check distinctive ALL-CAPS tokens
    for (const m of it.text.matchAll(/\b[A-Z]{4,}\b/g)) if (new RegExp(`\\b${m[0]}\\b`).test(paragraph)) return true;
  }
  return false;
}
