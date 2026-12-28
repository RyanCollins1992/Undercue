// Makes a script from a plain text or Markdown file.

import type { Demo } from '../../model';
import { buildDemo } from '../pdf/script';
import { decodeText } from '../source';
import { parseText } from './markdown';

export function importText(bytes: Uint8Array, fileName: string, kind: 'text' | 'markdown'): Demo {
  const st = parseText(decodeText(bytes), kind);
  if (!st.sections.length) throw new Error('There is no text in this file.');
  return buildDemo(st, { kind, fileName, sizeBytes: bytes.length, pageCount: 0, ocrUsed: false, images: new Map() });
}
