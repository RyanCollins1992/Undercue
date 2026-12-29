// Reads the reply of the native `list_demos` command and words the messages for
// scripts that were repaired or can't be opened.

import { validateDemo, type Demo } from '../model';

export interface ScriptProblem {
  id: string;
  name?: string;
  kind: 'restored' | 'unrepaired' | 'damaged' | 'unreadable';
}

export interface Library { demos: Demo[]; problems: ScriptProblem[] }

const KINDS: unknown[] = ['restored', 'unrepaired', 'damaged', 'unreadable'];

export function parseLibrary(raw: unknown): Library {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { demos?: unknown; problems?: unknown };
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  return {
    demos: list(r.demos).map(validateDemo).filter((d): d is Demo => !!d),
    problems: list(r.problems).flatMap(p => {
      const { id, name, kind } = (p ?? {}) as Record<string, unknown>;
      if (typeof id !== 'string' || !KINDS.includes(kind)) return [];
      return [{ id, name: typeof name === 'string' && name ? name : undefined, kind: kind as ScriptProblem['kind'] }];
    }),
  };
}

export function scriptProblemText(p: ScriptProblem): string {
  const name = p.name ? `“${p.name}”` : 'A script';
  if (p.kind === 'unrepaired') return `${name} is damaged. Undercue opened the last good copy but could not repair the file. Check that the disk isn't full.`;
  if (p.kind === 'restored') return `${name} was damaged or missing, so Undercue put back the last good copy, which may be from before your most recent changes. Check it before you present.`;
  if (p.kind === 'damaged') return `A script is damaged and there is no good copy to put back, so it is not in your library. Its files were left in demos\\${p.id} in the data folder.`;
  return `A script can't be read right now, so it is not in your library. Another program may be using demos\\${p.id} in the data folder.`;
}

/** The library is listed often: a script that still can't be opened is
 *  mentioned once, while every repair is worth a message. */
export function onceUntilFixed(): (problems: ScriptProblem[]) => ScriptProblem[] {
  let told = new Set<string>();
  return problems => {
    const key = (p: ScriptProblem) => `${p.kind} ${p.id}`;
    const fresh = problems.filter(p => p.kind === 'restored' || !told.has(key(p)));
    told = new Set(problems.map(key));
    return fresh;
  };
}
