// The golden rules (docs/golden-rules.md) that a computer can check.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS } from '../src/model';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const rules = read('docs/golden-rules.md');
const pkg = JSON.parse(read('package.json'));

/**
 * Every crate in Cargo.toml as [name, value]. Accepts only the plain
 * `name = value` layout the project uses and throws on any other, so a
 * dependency can't slip past these checks by being written differently.
 */
function cargoCrates(text: string): [string, string][] {
  const out: [string, string][] = [];
  let inDeps = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('[')) {
      inDeps = /dependencies/.test(line);
      if (inDeps && !/^\[(build-|dev-|target\.'[^']+'\.)?dependencies\]$/.test(line)) throw new Error(`Unrecognised section: ${line}`);
    } else if (inDeps) {
      const m = /^([\w-]+) = ("[^"]*"|\{.*\})$/.exec(line);
      if (!m) throw new Error(`Unrecognised dependency: ${line}`);
      out.push([m[1], m[2]]);
    } else if (/dependencies/.test(line)) throw new Error(`Unrecognised dependency: ${line}`);
  }
  return out;
}
const crates = cargoCrates(read('src-tauri/Cargo.toml'));
const packages = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].flatMap(k => Object.keys(pkg[k] ?? {}));

describe('rule 4: everything stays on this computer', () => {
  it('both windows cut the built-in browser off from every network', () => {
    // Each of these was seen to stop a real leak, or backs one up. See docs/TESTING.md.
    const windows: { label: string; additionalBrowserArgs?: string }[] = JSON.parse(read('src-tauri/tauri.conf.json')).app.windows;
    expect(windows.map(w => w.label)).toEqual(['main', 'prompter']);
    for (const { label, additionalBrowserArgs: args } of windows) {
      expect(args?.split(/ (?=--)/), label).toEqual([
        // the window library's own defaults, which setting anything replaces
        '--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection', '--autoplay-policy=no-user-gesture-required',
        '--host-resolver-rules="MAP * ~NOTFOUND"',
        // the second is an older name for the first
        '--webrtc-ip-handling-policy=disable_non_proxied_udp', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
        '--proxy-server=socks5://127.0.0.1:1', '--proxy-bypass-list=<-loopback>',
      ]);
    }
    // Windows refuses to open the teleprompter if they differ.
    expect(windows[1].additionalBrowserArgs).toBe(windows[0].additionalBrowserArgs);
  });

  it('the content policy is exactly the one that keeps the windows offline', () => {
    // Changing this on purpose? It needs the owner's approval, and docs/SECURITY.md must match.
    expect(JSON.parse(read('src-tauri/tauri.conf.json')).app.security.csp).toEqual({
      'default-src': "'self'",
      'script-src': "'self' 'wasm-unsafe-eval'",
      'style-src': "'self' 'unsafe-inline'",
      'img-src': "'self' data: blob:",
      'font-src': "'self' data:",
      'worker-src': "'self' blob:",
      'connect-src': "'self' ipc: http://ipc.localhost",
      'object-src': "'none'",
      'base-uri': "'none'",
      'form-action': "'none'",
      'frame-src': "'none'",
    });
  });
  it('the one HTTP client cannot make HTTPS connections', () => {
    expect(crates.filter(([name]) => name === 'ureq')).toEqual([['ureq', '{ version = "3", default-features = false, features = ["json"] }']]);
  });
  it('no network, updater or shell plugin is included', () => {
    const names = [...crates.map(([n]) => n), ...packages].join(' ');
    expect(names).not.toMatch(/plugin-(http|updater|shell|websocket|upload|opener)|reqwest|hyper|sentry|analytics|telemetry/);
  });
});

describe('rule 5: the microphone is off until the user turns it on', () => {
  it('both features that use it are off by default', () => {
    expect(DEFAULT_PREFS.prompter).toMatchObject({ voiceConsent: false, pauseOnSilence: false });
  });
});

describe('rule 14: every dependency is documented', () => {
  // Exact names from the first column of the tables, without notes in brackets.
  const listed = new Set(read('docs/DEPENDENCIES.md').split('\n').filter(l => l.startsWith('|'))
    .flatMap(l => l.split('|')[1].replace(/\(.*?\)/g, '').split(',')).map(s => s.trim()));
  it.each([...new Set([...crates.map(([n]) => n), ...packages])])('%s is in DEPENDENCIES.md', name => {
    expect([...listed]).toContain(name);
  });
  it('refuses dependencies written in a way these checks cannot read', () => {
    for (const bad of ['[dependencies.reqwest]\nversion = "1"', '[dependencies]\nreqwest.version = "1"', '[dependencies] # note\nx = "1"', 'dependencies.reqwest = "1"']) {
      expect(() => cargoCrates(bad), bad).toThrow(/Unrecognised/);
    }
  });
});

describe('the rules themselves', () => {
  it('only name files that exist', () => {
    const files = [...rules.matchAll(/`((?:src|src-tauri|tests)\/[\w./-]*)`/g)].map(m => m[1]);
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) expect(existsSync(new URL(`../${f}`, import.meta.url)), f).toBe(true);
  });
  it('are numbered in order', () => {
    const n = [...rules.matchAll(/^(\d+)\. \*\*/gm)].map(m => Number(m[1]));
    expect(n).toEqual(n.map((_, i) => i + 1));
  });
});
