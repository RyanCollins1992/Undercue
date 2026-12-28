// Word and PowerPoint files are made of parts that point to each other.

import { readXml } from './xml';

export interface Link { id: string; kind: string; path: string }

/** Where a part in `folder` points to. Anything outside the file is ignored. */
export function links(rels: string | undefined, folder: string): Link[] {
  const found: Link[] = [];
  if (rels) readXml(rels, {
    open(t) {
      const kind = t.attr('Type')?.split('/').pop(), target = t.attr('Target');
      if (!kind || !target || t.attr('TargetMode') === 'External') return;
      const path: string[] = target.startsWith('/') ? [] : folder.split('/').filter(Boolean);
      for (const step of target.split('/')) {
        if (step === '..') path.pop();
        else if (step && step !== '.') path.push(step);
      }
      found.push({ id: t.attr('Id') ?? '', kind, path: path.join('/') });
    },
    close() {},
  });
  return found;
}

export const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
/** The part that holds the links of the part at `path`. */
export const relsOf = (path: string) => `${folderOf(path)}_rels/${path.slice(folderOf(path).length)}.rels`;
