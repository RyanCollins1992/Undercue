// The files a script can be made from: a PDF, a Word document, a PowerPoint presentation, plain text or Markdown.

import type { SourceKind } from '../model';

export const KIND_NAME: Record<SourceKind, string> = { pdf: 'PDF', word: 'Word document', powerpoint: 'PowerPoint presentation', text: 'Text file', markdown: 'Markdown file' };
/** For the file picker. */
export const ACCEPT = 'application/pdf,.pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain,.txt,text/markdown,.md,.markdown';

// The same limits as src-tauri/src/storage.rs.
const MAX_TEXT_BYTES = 2 * 1024 * 1024;
const MAX_WORD_BYTES = 50 * 1024 * 1024;
const MAX_POWERPOINT_BYTES = 200 * 1024 * 1024; // mostly pictures, which aren't unpacked

/** True for a file name Undercue can import. */
export const canImport = (fileName: string) => /\.(pdf|docx|pptx|txt|md|markdown)$/i.test(fileName);

/** A PDF is known by its contents, other files by their name.
 * Throws for anything else. */
export function sourceKind(fileName: string, bytes: Uint8Array): SourceKind {
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return 'pdf';
  if (/\.pdf$/i.test(fileName)) throw new Error('This file does not look like a PDF.');
  if (/\.docx$/i.test(fileName)) {
    if (bytes.length > MAX_WORD_BYTES) throw new Error('This Word document is larger than 50 MB.');
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) return 'word';
    // Word keeps a document with a password in the older container.
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('This Word document has a password or is in the older format. Remove the password in Word, or save it as .docx.');
    throw new Error('This file does not look like a Word document.');
  }
  if (/\.doc$/i.test(fileName)) throw new Error('This is the older Word format. Open it in Word and save it as .docx.');
  if (/\.pptx$/i.test(fileName)) {
    if (bytes.length > MAX_POWERPOINT_BYTES) throw new Error('This PowerPoint presentation is larger than 200 MB.');
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) return 'powerpoint';
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('This PowerPoint presentation has a password or is in the older format. Remove the password in PowerPoint, or save it as .pptx.');
    throw new Error('This file does not look like a PowerPoint presentation.');
  }
  if (/\.ppt$/i.test(fileName)) throw new Error('This is the older PowerPoint format. Open it in PowerPoint and save it as .pptx.');
  if (/\.txt$/i.test(fileName)) return 'text';
  if (/\.(md|markdown)$/i.test(fileName)) return 'markdown';
  throw new Error('Please choose a PDF, Word (.docx), PowerPoint (.pptx), text (.txt) or Markdown (.md) file.');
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
