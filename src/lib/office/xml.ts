// A small reader for the XML inside Word and PowerPoint files. It reports each tag and piece
// of text in order. It never loads anything, and refuses a file that brings
// its own definitions (DOCTYPE), so nothing can be expanded or fetched.

import { DamagedFile } from './zip';

export interface Tag {
  name: string;
  /** The value of an attribute, or undefined. */
  attr(name: string): string | undefined;
}
export interface Handler {
  open(tag: Tag): void;
  close(name: string): void;
  text?(text: string): void;
}

const TAG = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
const ATTRIBUTE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const decode = (s: string) => (s.includes('&') ? s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{1,8}));/gi, (_, dec, hex, name) => {
  if (name) { if (NAMED[name]) return NAMED[name]; throw new DamagedFile(); }
  const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
  const half = code >= 0xd800 && code <= 0xdfff; // half a character, which can't be saved
  return code > 0 && code <= 0x10ffff && !half ? String.fromCodePoint(code) : '';
}) : s);

export function readXml(xml: string, on: Handler): void {
  const open: string[] = [];
  let i = 0, root = false;
  while (i < xml.length) {
    const next = xml.indexOf('<', i);
    const end = next < 0 ? xml.length : next;
    if (end > i && open.length) on.text?.(decode(xml.slice(i, end)));
    if (next < 0) break;
    i = next;
    const skipTo = (mark: string, from: number) => {
      const at = xml.indexOf(mark, from);
      if (at < 0) throw new DamagedFile();
      return at;
    };
    if (xml.startsWith('<?', i)) { i = skipTo('?>', i) + 2; continue; }
    if (xml.startsWith('<!--', i)) { i = skipTo('-->', i + 4) + 3; continue; }
    if (xml.startsWith('<![CDATA[', i)) {
      const close = skipTo(']]>', i);
      if (open.length) on.text?.(xml.slice(i + 9, close));
      i = close + 3;
      continue;
    }
    TAG.lastIndex = i;
    const m = TAG.exec(xml);
    if (!m) throw new DamagedFile();
    i = TAG.lastIndex;
    const [, closing, name, attributes, empty] = m;
    if (closing) {
      if (open.pop() !== name) throw new DamagedFile();
      on.close(name);
      continue;
    }
    root = true;
    on.open({
      name,
      attr: wanted => {
        for (const a of attributes.matchAll(ATTRIBUTE)) if (a[1] === wanted) return decode(a[2] ?? a[3]);
        return undefined;
      },
    });
    if (empty) on.close(name);
    else open.push(name);
  }
  if (open.length || !root) throw new DamagedFile();
}
