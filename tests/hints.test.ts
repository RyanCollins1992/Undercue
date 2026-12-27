import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { hint, iconHint, placeHint } from '../src/lib/hints';

const src = fileURLToPath(new URL('../src', import.meta.url));
const files = (fs.readdirSync(src, { recursive: true }) as string[]).filter(f => f.endsWith('.tsx')).map(f => f.replaceAll('\\', '/'));

/** Every element written in the source, with its attributes and whether it holds an icon and any words. */
function elements(file: string) {
  const text = fs.readFileSync(path.join(src, file), 'utf8');
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: { at: string; tag: string; attrs: string; title: boolean; icon: boolean; words: boolean }[] = [];
  const visit = (n: ts.Node) => {
    const open = ts.isJsxElement(n) ? n.openingElement : ts.isJsxSelfClosingElement(n) ? n : null;
    if (open) {
      const kids = ts.isJsxElement(n) ? n.children.filter(c => !(ts.isJsxText(c) && !c.text.trim())) : [];
      const isIcon = (c: ts.Node) => ts.isJsxSelfClosingElement(c) && c.tagName.getText() === 'Icon';
      out.push({
        at: `${file}:${tree.getLineAndCharacterOfPosition(open.getStart()).line + 1}`,
        tag: open.tagName.getText(), attrs: open.attributes.getText(),
        title: open.attributes.properties.some(p => ts.isJsxAttribute(p) && p.name.getText() === 'title'),
        icon: kids.some(isIcon), words: kids.some(c => !isIcon(c)),
      });
    }
    ts.forEachChild(n, visit);
  };
  visit(tree);
  return out;
}
const all = files.flatMap(elements);

describe('hover hints', () => {
  it('every button that is only an icon has a name and says what it does', () => {
    const icons = all.filter(e => e.tag === 'button' && e.icon && !e.words);
    expect(icons.length).toBeGreaterThan(30);
    expect(icons.filter(e => !/\{\.\.\.iconHint\(/.test(e.attrs)).map(e => e.at)).toEqual([]);
  });

  it('every button with an icon and words has a hint, except menu and list entries and the empty library, which say it in words', () => {
    const buttons = all.filter(e => e.tag === 'button' && e.icon && e.words && !/role="menuitem"|className="empty-drop"|className="p-row"|className=\{`p-row/.test(e.attrs));
    expect(buttons.filter(e => !/\{\.\.\.hint\(/.test(e.attrs)).map(e => e.at)).toEqual([]);
  });

  it('the teleprompter never uses the browser hints, which can open outside its window', () => {
    const inPage = all.filter(e => /^(prompter\/|components\/SectionView)/.test(e.at) && /^[a-z]/.test(e.tag));
    expect(inPage.length).toBeGreaterThan(50);
    expect(inPage.filter(e => e.title).map(e => e.at)).toEqual([]);
  });

  it('gives screen readers the name of an icon and what it does', () => {
    expect(iconHint('Hide', 'Hides the window.')).toEqual({ 'data-hint': 'Hide', 'data-hint-text': 'Hides the window.', 'aria-label': 'Hide', 'aria-description': 'Hides the window.' });
    expect(hint('Notes')).toEqual({ 'data-hint': 'Notes' });
  });
});

describe('hint position', () => {
  const view = { width: 560, height: 250 }, size = { width: 200, height: 50 };
  const button = (left: number, top: number) => ({ left, top, width: 28, height: 28 });
  it('goes under the control, centred', () => {
    expect(placeHint(button(200, 10), size, view)).toEqual({ left: 114, top: 44 });
  });
  it('goes above when there is no room below', () => {
    expect(placeHint(button(200, 215), size, view)).toEqual({ left: 114, top: 159 });
  });
  it('stays inside the window at both sides, and in a very low window', () => {
    expect(placeHint(button(0, 10), size, view).left).toBe(4);
    expect(placeHint(button(530, 10), size, view).left).toBe(356);
    const low = placeHint(button(200, 30), size, { width: 560, height: 90 });
    expect(low.top).toBeGreaterThanOrEqual(4);
    expect(low.top + size.height).toBeLessThanOrEqual(86);
  });
});
