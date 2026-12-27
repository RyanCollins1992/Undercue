// The teleprompter window is granted exactly the built-in functions its page
// uses. A missing one often fails silently, so this follows the page's imports.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const granted: string[] = JSON.parse(read('src-tauri/capabilities/prompter.json')).permissions;
const kebab = (s: string) => s.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
const uses = (source: string, pattern: RegExp) => [...source.matchAll(pattern)].map(m => m[1]);

/** Every source file the page loads, with the modules each one imports. */
function pageFiles(entry: string): Map<string, string[]> {
  const files = new Map<string, string[]>();
  const visit = (file: string) => {
    if (files.has(file)) return;
    const imports = uses(read(file), /(?:from\s+|import\s*\(?\s*)['"]([^'"]+)['"]/g);
    files.set(file, imports);
    for (const name of imports.filter(i => i.startsWith('.'))) {
      const target = path.posix.join(path.posix.dirname(file), name);
      const found = ['', '.ts', '.tsx', '/index.ts'].map(end => target + end).find(f => /\.tsx?$/.test(f) && fs.existsSync(path.join(root, f)));
      if (found) visit(found);
      else if (!fs.existsSync(path.join(root, target.replace(/\?.*$/, '')))) throw new Error(`${file} imports ${name}, which was not found`);
    }
  };
  visit(entry);
  return files;
}

describe('teleprompter permissions', () => {
  const files = pageFiles('src/prompter/main.tsx');
  const importing = (module: string) => [...files].filter(([, imports]) => imports.includes(module)).map(([file]) => file);
  const win = read('src/prompter/win.ts');

  const names = (module: string) => importing(module).flatMap(file =>
    uses(read(file), new RegExp(`import \\{([^}]*)\\} from '${module}'`, 'g')).flatMap(list => list.split(',').map(n => n.trim())));

  it('uses built-in functions only where this test looks for them', () => {
    const modules = new Set([...files.values()].flat().filter(i => i.startsWith('@tauri-apps/')));
    expect([...modules].sort()).toEqual([
      '@tauri-apps/api/core', '@tauri-apps/api/event', '@tauri-apps/api/window', '@tauri-apps/plugin-global-shortcut',
    ]);
    expect(importing('@tauri-apps/api/window')).toEqual(['src/prompter/win.ts']);
    expect(names('@tauri-apps/api/window')).toEqual([
      'getCurrentWindow', 'PhysicalPosition', 'PhysicalSize', 'availableMonitors', 'primaryMonitor', 'currentMonitor',
    ]);
    expect(importing('@tauri-apps/plugin-global-shortcut')).toEqual(['src/prompter/Prompter.tsx']);
    for (const file of files.keys()) expect(read(file), file).not.toMatch(/['"`]plugin:/);
    // The window is only ever used as win().name( or, after const w = win(), as w.name(.
    // Passing w to another function would not be noticed.
    expect(uses(win, /(getCurrentWindow\(\).*)/g)).toEqual(['getCurrentWindow();']);
    expect(win.replace(/const w = win\(\);/g, '').replace(/\bwin\(\)\.\w+\(/g, '')).not.toContain('win()');
    expect(win).not.toMatch(/\bw\?\.|=\s*w\s*[;,]|\bw\[/);
  });

  it('grants exactly the window functions the page calls', () => {
    const called = [
      ...uses(win, /\b(?:w|win\(\))\.(\w+)\(/g).filter(f => f !== 'onMoved' && f !== 'onResized'), // events
      ...uses(win, /\b(availableMonitors|primaryMonitor|currentMonitor)\(\)/g),
      // dragging the header, and double-clicking it
      'startDragging', 'internalToggleMaximize',
    ].map(f => `core:window:allow-${kebab(f)}`);
    expect(granted.filter(p => p.startsWith('core:window:')).sort()).toEqual([...new Set(called)].sort());
    expect(read('src/prompter/Prompter.tsx')).toContain('data-tauri-drag-region');
  });

  it('grants no other built-in functions than events and single hotkeys', () => {
    const rest = granted.filter(p => p.includes(':') && !p.startsWith('core:window:'));
    expect(rest.sort()).toEqual([
      'core:event:allow-emit', 'core:event:allow-listen', 'core:event:allow-unlisten',
      'global-shortcut:allow-register', 'global-shortcut:allow-unregister',
    ]);
    expect(new Set(names('@tauri-apps/api/event'))).toEqual(new Set(['emit', 'listen', 'type UnlistenFn']));
    expect(names('@tauri-apps/plugin-global-shortcut')).toEqual(['register', 'unregister']);
  });
});
