// Opens the zip container that Word and PowerPoint files are kept in. Only the named parts
// are unpacked, in memory, up to a fixed size. Nothing is written to disk.

import { unzipSync } from 'fflate';

/** Far more than the text of a long book. */
const MAX_PART_BYTES = 20 * 1024 * 1024;
/** For the parts read together, such as all the slides. */
const MAX_TOTAL_BYTES = 60 * 1024 * 1024;

export class DamagedFile extends Error {
  constructor() { super('This file is damaged and can’t be read.'); }
}

/** The text of the parts of `zip` with these names. Missing ones are left out. */
export function readParts(zip: Uint8Array, names: string[]): Map<string, string> {
  let tooLarge = false, total = 0;
  const wanted = new Set(names);
  const seen = new Set<string>();
  let parts: Record<string, Uint8Array>;
  try {
    // fflate never unpacks more than the size a part claims, so checking the
    // claim is enough, even if it is a lie.
    parts = unzipSync(zip, {
      filter: part => {
        if (!wanted.has(part.name)) return false;
        // Listing one part many times would unpack it many times.
        if (seen.has(part.name)) throw new DamagedFile();
        seen.add(part.name);
        total += Math.max(part.originalSize, part.size);
        if (part.originalSize > MAX_PART_BYTES || part.size > MAX_PART_BYTES || total > MAX_TOTAL_BYTES) tooLarge = true;
        return !tooLarge;
      },
    });
  } catch {
    throw new DamagedFile();
  }
  if (tooLarge) throw new Error('The text in this file is too large to import.');
  return new Map(Object.entries(parts).map(([name, bytes]) => {
    const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
    return [name, new TextDecoder(utf16).decode(bytes)];
  }));
}
