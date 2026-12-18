import fs from 'node:fs';
import path from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { extractPdf } from '../src/lib/pdf/extract';
import { structure } from '../src/lib/pdf/structure';
import { buildDemo } from '../src/lib/pdf/script';

const fontDir = path.resolve(__dirname, '../node_modules/pdfjs-dist/standard_fonts/') + '/';

export async function importFile(file: string) {
  const data = new Uint8Array(fs.readFileSync(file));
  const ex = await extractPdf(pdfjs, data, { docParams: { standardFontDataUrl: fontDir } });
  const st = structure(ex.pages);
  const demo = buildDemo(st, { fileName: path.basename(file), sizeBytes: data.length, pageCount: ex.pageCount, ocrUsed: false, images: ex.images, unreadablePages: ex.unreadablePages });
  return { ex, st, demo };
}
