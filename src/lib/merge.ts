// Joins two sections into one, keeping every word of both.
import type { Section } from '../model';

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const blank = (html: string) => !html.replace(/<[^<>]*>|&nbsp;/g, '').trim();

export function mergeSections(s: Section, nx: Section): Section {
  // The first transition leads into the second section, so it is said between the two.
  // A reference section isn't presented: then it leads to what comes after, and stays last.
  const skipped = nx.kind === 'reference' && s.kind !== 'reference';
  const between = (blank(s.transition) || skipped ? '' : s.transition) + (nx.title.trim() ? `<h2>${escapeHtml(nx.title)}</h2>` : '');
  // With no script the teleprompter shows the key points instead, so then it goes there.
  const inPoints = blank(s.script + nx.script) && !blank(s.points + nx.points);
  return {
    ...s,
    script: inPoints ? '' : s.script + between + nx.script,
    actions: s.actions + nx.actions, points: s.points + (inPoints ? between : '') + nx.points, reminders: s.reminders + nx.reminders,
    transition: nx.transition + (skipped ? s.transition : ''),
    flags: [...s.flags, ...nx.flags], pages: [...new Set([...s.pages, ...nx.pages])].sort((a, b) => a - b),
    minutes: s.minutes || nx.minutes ? (s.minutes ?? 0) + (nx.minutes ?? 0) : undefined,
  };
}
