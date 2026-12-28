// Sorts the pieces of a text, Markdown or Word file into a title and sections.

import type { Block, RawSection, Structured } from '../pdf/structure';

export type Part = { heading: string; level: number } | { divider: true } | { block: Block } | { image: true };

/** `title` is for a file that marks its title, as Word does. */
export function sectionsFrom(parts: Part[], title?: string): Structured {
  const levels = parts.flatMap(p => ('heading' in p ? [p.level] : []));
  const sections: RawSection[] = [];
  let imagesBefore = 0; // a picture above the first section, such as a logo
  const start = (name: string, preamble = false) => {
    const s: RawSection = { title: name, page: 0, blocks: [], pages: [], preamble, images: imagesBefore };
    imagesBefore = 0;
    sections.push(s);
    return s;
  };
  const add = (s: RawSection, p: Part) => {
    if ('block' in p) s.blocks.push(p.block);
    else if ('image' in p) s.images = (s.images ?? 0) + 1;
  };

  if (!levels.length) {
    let next = true, dividers = false;
    for (const p of parts) {
      if ('divider' in p) { next = true; continue; }
      if (next) { dividers ||= sections.length > 0; start(`Section ${sections.length + 1}`); next = false; }
      add(sections[sections.length - 1], p);
    }
    return { title, sections: sections.filter(s => s.blocks.length || s.images), method: dividers ? 'dividers' : 'single', bodySize: 0 };
  }

  // One heading above all the others is the title; the next level down makes
  // the sections, and anything deeper is a smaller heading inside one.
  const highest = (list: number[]) => list.reduce((a, b) => Math.min(a, b));
  const top = highest(levels);
  const alone = levels[0] === top && levels.filter(l => l === top).length === 1;
  const lower = levels.filter(l => l > top);
  const sectionLevel = alone && lower.length ? highest(lower) : top;
  const named = title !== undefined; // then a heading on its own is only a heading
  let current: RawSection | null = null, inSection = false;
  for (const p of parts) {
    if ('heading' in p) {
      if (alone && !named && p.level === top) { title = p.heading; if (lower.length) continue; }
      if (p.level <= sectionLevel || !inSection) { current = start(p.heading); inSection = true; }
      else current!.blocks.push({ type: 'subheading', text: p.heading, page: 0 });
    } else if ('image' in p && !current) imagesBefore++;
    else if (!('divider' in p)) add(current ??= start('Overview', true), p);
  }
  return { title, sections, method: 'headings', bodySize: 0 };
}
