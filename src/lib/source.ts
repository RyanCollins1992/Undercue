// The files a script can be made from: a PDF, plain text or Markdown.

import type { SourceKind } from '../model';

export const KIND_NAME: Record<SourceKind, string> = { pdf: 'PDF', text: 'Text file', markdown: 'Markdown file' };
/** For the file picker. */
export const ACCEPT = 'application/pdf,.pdf,text/plain,.txt,text/markdown,.md,.markdown';

const MAX_TEXT_BYTES = 2 * 1024 * 1024; // the same limit as src-tauri/src/storage.rs

/** True for a file name Undercue can import. */
export const canImport = (fileName: string) => /\.(pdf|txt|md|markdown)$/i.test(fileName);

/** A PDF is known by its contents, text by its name. Throws for anything else. */
export function sourceKind(fileName: string, bytes: Uint8Array): SourceKind {
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return 'pdf';
  if (/\.pdf$/i.test(fileName)) throw new Error('This file does not look like a PDF.');
  if (/\.txt$/i.test(fileName)) return 'text';
  if (/\.(md|markdown)$/i.test(fileName)) return 'markdown';
  throw new Error('Please choose a PDF, text (.txt) or Markdown (.md) file.');
}

/** Reads UTF-8, UTF-16 with its marker, or the older Windows encoding. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes.length > MAX_TEXT_BYTES) throw new Error('This file is larger than 2 MB, which is too large for a text script.');
  const [a, b] = bytes;
  let text: string;
  if (a === 0xff && b === 0xfe) text = new TextDecoder('utf-16le').decode(bytes);
  else if (a === 0xfe && b === 0xff) text = new TextDecoder('utf-16be').decode(bytes);
  else {
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { text = new TextDecoder('windows-1252').decode(bytes); }
  }
  if (text.includes('\0')) throw new Error('This is not a text file.');
  return text;
}
