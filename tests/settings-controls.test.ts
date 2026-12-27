// Settings are saved a moment after a change. By then React has put a tick box
// back to its old value, so a callback that reads the box again saves nothing.
// The new value must be read first and passed in.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { expect, it } from 'vitest';

const src = fileURLToPath(new URL('../src', import.meta.url));
const SAVERS = ['set', 'savePrompter', 'updatePrefs'];

function lateReads(name: string, text: string): { calls: number; late: string[] } {
  const tree = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const late: string[] = [];
  let calls = 0;
  const visit = (n: ts.Node, saving: boolean) => {
    if (saving && ts.isPropertyAccessExpression(n) && /^(target|currentTarget)$/.test(n.name.text)) {
      late.push(`${name}:${tree.getLineAndCharacterOfPosition(n.getStart()).line + 1}`);
    }
    const saver = ts.isCallExpression(n) && ts.isIdentifier(n.expression) && SAVERS.includes(n.expression.text);
    if (saver) calls++;
    ts.forEachChild(n, c => visit(c, saving || (saver && ts.isFunctionLike(c))));
  };
  visit(tree, false);
  return { calls, late };
}

it('spots a value read too late, and accepts one read first', () => {
  expect(lateReads('a.tsx', '<input onChange={e => set(p => { p.x = e.target.checked; })} />').late).toEqual(['a.tsx:1']);
  expect(lateReads('a.tsx', '<input onChange={e => { const v = e.target.checked; set(p => { p.x = v; }); }} />')).toEqual({ calls: 1, late: [] });
});

it('no setting reads its control after the change has been handed over', () => {
  const files = (fs.readdirSync(src, { recursive: true }) as string[]).filter(f => f.endsWith('.tsx'));
  const found = files.map(f => lateReads(f.replaceAll('\\', '/'), fs.readFileSync(path.join(src, f), 'utf8')));
  expect(found.reduce((n, f) => n + f.calls, 0)).toBeGreaterThan(20);
  expect(found.flatMap(f => f.late)).toEqual([]);
});
