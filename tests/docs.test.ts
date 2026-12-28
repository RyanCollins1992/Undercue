// GLOSSARY.md and docs/architecture.md must keep up with the code. These checks
// catch names and files that are gone, and new native files, src/lib folders and
// stored files. They can't notice a new term or connection, or an explanation that
// has become wrong: that is for whoever makes the change.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
  .flatMap(e => (e.isDirectory() ? files(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

const glossary = read('GLOSSARY.md');
const architecture = read('docs/architecture.md');
const code = [...files('src'), ...files('src-tauri/src'), ...files('scripts'), 'src-tauri/tauri.conf.json'].map(read).join('\n');
/** Text in `backticks`. */
const quoted = (text: string) => [...text.matchAll(/`([^`\n]+)`/g)].map(m => m[1]);
const isPath = (s: string) => /^(src|src-tauri|docs|scripts|tests|\.github)\//.test(s);
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whether `text` has this file name, and not only a longer one that ends with it. */
const names = (text: string, file: string) => new RegExp(`(?<![\\w.-])${escaped(file)}(?![\\w-])`).test(text);

describe('the glossary and the architecture document keep up with the code', () => {
  it('every name the glossary quotes is still in the code', () => {
    // In the glossary, `backticks` are only for paths and names in the code.
    // `section.script` is looked up as `script`, and `CUE_*` as anything starting with CUE_.
    const terms = quoted(glossary).filter(n => !isPath(n)).map(n => n.replace(/^section\./, '').replace(/^<(\w+)>$/, '$1'));
    expect(terms.length).toBeGreaterThan(20);
    const inCode = (n: string) => new RegExp(`(?<![A-Za-z])${n.endsWith('*') ? escaped(n.slice(0, -1)) : `${escaped(n)}(?![A-Za-z])`}`).test(code);
    expect(terms.filter(n => !inCode(n))).toEqual([]);
  });

  it('every file and folder they mention exists', () => {
    const paths = [glossary, architecture].flatMap(quoted).filter(isPath);
    expect(paths.length).toBeGreaterThan(8);
    expect(paths.filter(p => !existsSync(p))).toEqual([]);
    for (const [from, text] of [['.', glossary], ['docs', architecture]]) {
      for (const [, link] of text.matchAll(/\]\((?![a-z]+:)([^)#]+)/gi)) expect(existsSync(path.join(from, link)), link).toBe(true);
    }
  });

  it('every native source file is described', () => {
    const rust = readdirSync('src-tauri/src').filter(f => f.endsWith('.rs') && f !== 'main.rs');
    expect(rust.filter(f => !architecture.includes(`\`${f}\``))).toEqual([]);
  });

  it('every group of modules in src/lib is mentioned', () => {
    const groups = readdirSync('src/lib', { withFileTypes: true }).filter(e => e.isDirectory()).map(e => `src/lib/${e.name}/`);
    expect(groups.filter(g => !architecture.includes(`\`${g}\``))).toEqual([]);
  });

  it('every file the app stores is listed', () => {
    // Names of files as the native code writes them. Backups and damaged copies are described together.
    const native = readdirSync('src-tauri/src').filter(f => f.endsWith('.rs')).map(f => read(`src-tauri/src/${f}`).split('#[cfg(test)]')[0].replace(/^\s*\/\/.*$/gm, '')).join('\n');
    const stored = [...native.matchAll(/"([\w.-]+\.(?:json|jsonl|pdf|txt|md|csv|log))"/g)].map(m => m[1]).filter(f => !f.includes('.damaged.'));
    expect(stored).toContain('prefs.json');
    expect(stored.filter(f => !names(architecture, f))).toEqual([]);
  });
});
