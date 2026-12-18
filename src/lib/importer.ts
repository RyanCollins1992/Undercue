// Orchestrates a PDF import inside the app: pdf.js (bundled worker, offline),
// optional OCR, structure detection and script generation.

import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Demo } from '../model';
import { extractPdf } from './pdf/extract';
import { structure } from './pdf/structure';
import { buildDemo } from './pdf/script';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const DOC_PARAMS = {
  standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
  cMapUrl: '/vendor/pdfjs/cmaps/',
  cMapPacked: true,
  wasmUrl: '/vendor/pdfjs/wasm/',
  useSystemFonts: false,
};

export type Progress = (msg: string, fraction: number) => void;

export async function importPdf(bytes: Uint8Array, fileName: string, onProgress: Progress): Promise<Demo> {
  if (!(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) {
    throw new Error('This file does not look like a PDF.');
  }
  let usedOcr = false;
  const ex = await extractPdf(pdfjs, bytes.slice(), {
    docParams: DOC_PARAMS,
    onProgress,
    ocrPage: async (doc, n) => {
      const { ocrPage } = await import('./pdf/ocr');
      usedOcr = true;
      try { return await ocrPage(doc, n); } catch (e) { console.warn('OCR failed', e); return null; }
    },
  });
  if (usedOcr) { const { terminateOcr } = await import('./pdf/ocr'); await terminateOcr(); }
  const st = structure(ex.pages);
  return buildDemo(st, {
    fileName, sizeBytes: bytes.length, pageCount: ex.pageCount,
    ocrUsed: ex.ocrPages.length > 0, images: ex.images, unreadablePages: ex.unreadablePages,
  });
}
