// Offline OCR for scanned PDF pages. Loaded on demand only.
// tesseract.js runs in a Web Worker from files bundled with the app
// (public/vendor/ocr) — workerPath, corePath and langPath all point to the
// app's own origin, so nothing is downloaded.

import type { Frag } from './layout';

/* eslint-disable @typescript-eslint/no-explicit-any */
let workerPromise: Promise<any> | null = null;

async function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      return createWorker('eng', 1, {
        workerPath: '/vendor/ocr/worker.min.js',
        corePath: '/vendor/ocr/tesseract-core-simd-lstm.wasm.js',
        langPath: '/vendor/ocr',
        gzip: true,
        workerBlobURL: false,
        cacheMethod: 'none',
      });
    })();
  }
  return workerPromise;
}

export async function terminateOcr() {
  if (workerPromise) { const w = await workerPromise; await w.terminate(); workerPromise = null; }
}

/** Renders one page and returns OCR words as positioned fragments in PDF units. */
export async function ocrPage(doc: any, pageNumber: number): Promise<Frag[] | null> {
  const page = await doc.getPage(pageNumber);
  const scale = 2.5;
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(vp.width);
  canvas.height = Math.ceil(vp.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
  const worker = await getWorker();
  const { data } = await worker.recognize(canvas, {}, { blocks: true });
  canvas.width = canvas.height = 0;
  const frags: Frag[] = [];
  for (const block of data.blocks ?? []) for (const para of block.paragraphs ?? []) for (const line of para.lines ?? []) {
    const lh = (line.bbox.y1 - line.bbox.y0) / scale;
    const size = Math.max(4, lh * 0.78);
    for (const w of line.words ?? []) {
      if (!w.text?.trim() || w.confidence < 20) continue;
      frags.push({ text: w.text, x: w.bbox.x0 / scale, y: line.baseline ? Math.max(line.baseline.y0, line.baseline.y1) / scale : w.bbox.y1 / scale, w: (w.bbox.x1 - w.bbox.x0) / scale, size });
    }
  }
  return frags;
}
