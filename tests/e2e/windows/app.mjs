// Starts the real app and drives its pages, using only what Node includes.
// WebView2 is started with a debugging port, for these tests only.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../../..');
const EXE = process.env.UNDERCUE_E2E_APP ?? path.join(root, 'src-tauri/target/debug/undercue.exe');
const { identifier } = JSON.parse(fs.readFileSync(path.join(here, 'test-build.json'), 'utf8'));
export const DATA = path.join(process.env.LOCALAPPDATA, identifier);

export const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Waits until `check` gives a true value, and returns it. Fails with `what` if it never does. */
export async function until(what, check, ms = 15_000) {
  const end = Date.now() + ms;
  let last;
  do {
    try { if ((last = await check())) return last; } catch (e) { last = e; }
    await sleep(100);
  } while (Date.now() < end);
  throw new Error(`Gave up waiting: ${what} (last: ${last})`);
}

const freePort = () => new Promise(resolve => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

/** Has it stopped, by itself or by being killed? */
export const ended = p => p.exitCode !== null || p.signalCode !== null;
/** Stops a program these tests started, and waits until it has gone. */
export async function end(p) {
  if (ended(p)) return;
  const gone = new Promise(r => p.once('exit', r));
  p.kill();
  await gone;
}

/** One of the app's pages. */
class Page {
  static async open(url) {
    const page = new Page();
    page.socket = new WebSocket(url);
    page.waiting = new Map();
    page.errors = [];
    await new Promise((ok, fail) => { page.socket.onopen = ok; page.socket.onerror = () => fail(new Error('Could not reach the page')); });
    page.socket.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (m.id) { page.waiting.get(m.id)?.(m); page.waiting.delete(m.id); }
      else if (m.method === 'Runtime.exceptionThrown') page.errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    };
    page.socket.onclose = () => {
      page.closed = true;
      for (const answer of page.waiting.values()) answer({ error: { message: 'The page has gone' } });
      page.waiting.clear();
    };
    await page.send('Runtime.enable');
    return page;
  }
  send(method, params = {}) {
    const id = (this.next = (this.next ?? 0) + 1);
    return new Promise((ok, fail) => {
      if (this.closed) return fail(new Error('The page has gone'));
      const late = setTimeout(() => { this.waiting.delete(id); fail(new Error('The page did not answer in 10 seconds')); }, 10_000);
      this.waiting.set(id, m => { clearTimeout(late); if (m.error) fail(new Error(m.error.message)); else ok(m.result); });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
  /** Runs `fn` in the page with JSON arguments, and returns its result. */
  async run(fn, ...args) {
    const r = await this.send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
  text() { return this.run(() => document.body.innerText); }
  /** Calls a native command the way the page does. Refusals become errors. */
  invoke(command, args = {}) {
    return this.run((c, a) => window.__TAURI_INTERNALS__.invoke(c, a).catch(e => { throw new Error(String(e?.message ?? e)); }), command, args);
  }
  /** Presses the button with this name or text, once it is there. */
  click(name) {
    return until(`a button called "${name}"`, () => this.run(n => {
      const b = [...document.querySelectorAll('button')].find(b => !b.disabled && [b.getAttribute('aria-label'), b.title, b.textContent.trim()].includes(n));
      b?.click();
      return !!b;
    }, name));
  }
  /** The centre of the first element matching `css`. */
  centre(css) {
    return this.run(c => { const r = document.querySelector(c).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, css);
  }
  /** Moves the page's own idea of the mouse. The real pointer stays where it is. */
  async hover(css) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...await this.centre(css) });
  }
  async chooseFile(css, file) {
    const { root } = await this.send('DOM.getDocument');
    const { nodeId } = await this.send('DOM.querySelector', { nodeId: root.nodeId, selector: css });
    await this.send('DOM.setFileInputFiles', { nodeId, files: [path.resolve(file)] });
  }
}

/** How Windows numbers a hotkey: Ctrl+Alt, then the key's place in the hotkey library's list. */
export const HOTKEY = { 'Control+Alt+H': 589850, 'Control+Alt+T': 589862, 'Control+Alt+Q': 589859, 'Control+Alt+P': 589858, 'Control+Alt+V': 589864, 'Control+Alt+X': 589866, 'Control+Alt+PageDown': 589901 };
const TELEPROMPTER = 'Undercue Teleprompter';

export class App {
  /** Starts Undercue with an empty data folder of its own, plus `scripts` and `prefs`. */
  static async start({ scripts = [], prefs } = {}) {
    if (!fs.existsSync(EXE)) throw new Error(`${EXE} is missing. Run: npm run e2e:build`);
    // Never open the owner's scripts: an ordinary build doesn't contain the test build's name.
    if (!identifier.endsWith('.e2e') || !fs.readFileSync(EXE).includes(identifier)) throw new Error(`${EXE} is not the test build. Run: npm run e2e:build`);
    const app = new App();
    fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); // test data only
    for (const s of scripts) {
      fs.mkdirSync(path.join(DATA, 'demos', s.id), { recursive: true });
      fs.writeFileSync(path.join(DATA, 'demos', s.id, 'demo.json'), JSON.stringify(s));
    }
    if (prefs) { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, 'prefs.json'), JSON.stringify(prefs)); }
    app.port = process.env.UNDERCUE_E2E_PORT ?? await freePort();
    app.process = app.launch();
    app.helper = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'win.ps1')], { stdio: ['pipe', 'pipe', 'inherit'] });
    app.answers = readline.createInterface({ input: app.helper.stdout })[Symbol.asyncIterator]();
    try {
      app.main = await app.page(u => !u.includes('prompter.html'));
      // The same again, from the app itself.
      const folder = await until('the data folder', () => app.main.invoke('data_dir'));
      if (path.resolve(folder) !== path.resolve(DATA)) throw new Error(`This is not the test build: it uses ${folder}. Run: npm run e2e:build`);
      const s = await until('the hotkeys', async () => { const s = await app.safety(); return s.panicRegistered && s; }, 5000)
        .catch(() => { throw new Error('Ctrl+Alt+H is taken. Close Undercue, or any other program that uses it, and run this again.'); });
      if (!s.clickRegistered) throw new Error('Ctrl+Alt+T is taken by another program.');
    } catch (e) { await app.stop(); throw e; }
    return app;
  }
  launch() {
    return spawn(EXE, { stdio: 'ignore', env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${this.port}` } });
  }
  async urls() {
    return (await (await fetch(`http://127.0.0.1:${this.port}/json`)).json()).filter(t => t.type === 'page');
  }
  page(match) {
    return until('the page to be reachable. If this runs as administrator, see docs/TESTING.md', async () => { const t = (await this.urls()).find(t => match(t.url)); return t && Page.open(t.webSocketDebuggerUrl); }, 30_000);
  }
  /** Opens the teleprompter with a button in the main window, and waits for the script. */
  async present(button, words) {
    await this.main.click(button);
    this.prompter = await this.page(u => u.includes('prompter.html'));
    await until('the script in the teleprompter', async () => (await this.prompter.text()).includes(words));
    await until('the teleprompter to show', async () => (await this.safety()).visible);
    return this.prompter;
  }
  safety() { return this.main.invoke('safety_state'); }
  saved() { return JSON.parse(fs.readFileSync(path.join(DATA, 'prefs.json'), 'utf8')); }
  async ask(question) {
    this.helper.stdin.write(JSON.stringify({ id: this.process.pid, ...question }) + '\n');
    return JSON.parse((await this.answers.next()).value).answer;
  }
  async press(keys) { if (!await this.ask({ do: 'hotkey', key: HOTKEY[keys] })) throw new Error('Undercue has no hotkey window'); }
  /** What Windows says about the teleprompter window: is it showing, is it kept out of screen capture (17), do clicks pass through it? */
  async look() {
    const answer = await this.ask({ do: 'look', title: TELEPROMPTER });
    const [visible, affinity, through] = answer.split(' ');
    if (!through) throw new Error(`Windows has no teleprompter window (${answer})`); // gone is not the same as hidden
    return { visible: visible === 'True', affinity: Number(affinity), clickThrough: through === 'True' };
  }
  /** Runs a check that a real mouse or a switch to another window would upset. Repeats it only if that happened. */
  async undisturbed(check) {
    for (let tries = 5; ; tries--) {
      const before = await this.ask({ do: 'person' });
      try { return await check(); } catch (e) {
        if (tries === 1 || await this.ask({ do: 'person' }) === before) throw e;
      }
    }
  }
  closeMain() { return this.ask({ do: 'close', title: 'Undercue' }); }
  async stop() {
    this.helper.kill();
    await end(this.process);
    await sleep(1000); // WebView2 lets go of its files a moment later
    fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 });
  }
}

export function script(id, name, sections) {
  const now = '2026-01-01T00:00:00Z';
  return { schemaVersion: 1, id, name, createdAt: now, updatedAt: now, sections: sections.map(([title, words], i) => ({ id: `s${i + 1}`, title, kind: 'main', script: words, pages: [] })) };
}
export const fixture = name => path.join(root, 'tests/fixtures', name);
