// Reads a PDF with pdf.js (bundled, offline) into positioned text.
// The pdf.js module is passed in so the same code runs in the app and in tests.

import type { Frag, PageLayout } from './layout';
import { buildLines, stripRepeated } from './layout';

/* eslint-disable @typescript-eslint/no-explicit-any */
type PdfJs = any;
type PdfDoc = any;

export interface ExtractOptions {
  onProgress?: (msg: string, fraction: number) => void;
  /** Called for pages with no text layer. Returns OCR fragments or null. */
  ocrPage?: (doc: PdfDoc, pageNumber: number) => Promise<Frag[] | null>;
  docParams?: Record<string, unknown>;
}

export interface Extracted {
  pages: PageLayout[];
  pageCount: number;
  ocrPages: number[];
  /** pages with no text layer that OCR could not read either */
  unreadablePages: number[];
  images: Map<number, number>;
}

const BOLD_RE = /bold|black|heavy|semibold|demibold|extrabold|ultrabold/i;
const ITALIC_RE = /italic|oblique/i;
const MONO_RE = /courier|mono|consol|menlo|inconsolata|source ?code|lucida ?console/i;

export async function extractPdf(pdfjs: PdfJs, data: Uint8Array, opts: ExtractOptions = {}): Promise<Extracted> {
  const task = pdfjs.getDocument({
    data,
    isEvalSupported: false,
    enableXfa: false,
    fontExtraProperties: true,
    ...(opts.docParams ?? {}),
  });
  const doc: PdfDoc = await task.promise;
  const pages: PageLayout[] = [];
  const ocrPages: number[] = [];
  const unreadablePages: number[] = [];
  const images = new Map<number, number>();
  const imageOps = new Set([pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintInlineImageXObject, pdfjs.OPS.paintImageXObjectRepeat].filter((x: unknown) => x !== undefined));

  try {
    for (let n = 1; n <= doc.numPages; n++) {
      opts.onProgress?.(`Reading page ${n} of ${doc.numPages}`, (n - 1) / doc.numPages);
      const page = await doc.getPage(n);
      const vp = page.getViewport({ scale: 1 });
      const ops = await page.getOperatorList();
      let imgCount = 0;
      for (const f of ops.fnArray) if (imageOps.has(f)) imgCount++;
      const tc = await page.getTextContent();
      const fontInfo = new Map<string, { bold: boolean; italic: boolean; mono: boolean }>();
      const info = (fontName: string) => {
        let fi = fontInfo.get(fontName);
        if (fi) return fi;
        let name = '';
        let mono = false;
        try {
          if (page.commonObjs.has(fontName)) {
            const f = page.commonObjs.get(fontName);
            name = `${f?.name ?? ''} ${f?.loadedName ?? ''}`;
            mono = !!f?.isMonospace;
            fi = { bold: BOLD_RE.test(name) || !!f?.bold || !!f?.black, italic: ITALIC_RE.test(name) || !!f?.italic, mono: mono || MONO_RE.test(name) };
          }
        } catch { /* font not resolved — fall back to style info */ }
        if (!fi) {
          const st = tc.styles?.[fontName];
          const fam = `${st?.fontFamily ?? ''}`;
          fi = { bold: BOLD_RE.test(fam), italic: ITALIC_RE.test(fam), mono: /monospace/.test(fam) || MONO_RE.test(fam) };
        }
        fontInfo.set(fontName, fi);
        return fi;
      };

      const frags: Frag[] = [];
      for (const it of tc.items as any[]) {
        if (typeof it.str !== 'string' || !it.transform) continue;
        const [a, b, , d, e, f] = it.transform;
        if (Math.abs(b) > Math.abs(a) * 0.5) continue; // skip rotated text (watermarks, side labels)
        const size = it.height || Math.hypot(a, b) || Math.abs(d);
        if (!it.str.trim() && !size) continue;
        const fi = info(it.fontName);
        frags.push({ text: it.str, x: e, y: vp.height - f, w: it.width, size, ...fi });
      }

      let usable = frags.filter(fr => fr.text.trim()).length > 3;
      if (!usable && opts.ocrPage) {
        opts.onProgress?.(`Page ${n} has no text layer — reading it with OCR`, (n - 1) / doc.numPages);
        const ocr = await opts.ocrPage(doc, n);
        if (ocr && ocr.length) { frags.splice(0, frags.length, ...ocr); usable = true; ocrPages.push(n); }
      }
      if (!usable && !frags.some(fr => fr.text.trim())) unreadablePages.push(n);
      if (imgCount && !ocrPages.includes(n)) images.set(n, imgCount);
      pages.push({ page: n, width: vp.width, height: vp.height, lines: buildLines(n, frags), images: imgCount });
      page.cleanup();
    }
    opts.onProgress?.('Finding sections', 1);
    return { pages: stripRepeated(pages), pageCount: doc.numPages, ocrPages, unreadablePages, images };
  } finally {
    await task.destroy();
  }
}
