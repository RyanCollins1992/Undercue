// Golden rule 4: nothing leaves this computer. Each window tries every way we
// know of to send data out, to listeners on this PC, and none may arrive.
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import net from 'node:net';
import { after, before, describe, it } from 'node:test';
import { App, script, sleep, until } from './app.mjs';

/** Each function runs in the page. `at` is the listener's address, such as localhost:5000. */
const ROUTES = {
  fetch: at => { fetch(`http://${at}/`).catch(() => {}); },
  image: at => { new Image().src = `http://${at}/`; },
  beacon: at => { navigator.sendBeacon(`http://${at}/`, 'x'); },
  websocket: at => { try { new WebSocket(`ws://${at}/`); } catch { /* refused */ } },
  prefetch: at => { for (const rel of ['prefetch', 'prerender', 'preload', 'preconnect']) { const l = document.createElement('link'); l.rel = rel; l.href = `http://${at}/`; document.head.append(l); } },
  'webrtc over udp': async at => { const c = new RTCPeerConnection({ iceServers: [{ urls: `stun:${at}` }] }); c.createDataChannel('x'); await c.setLocalDescription(await c.createOffer()); },
  'webrtc over tcp': async at => { const c = new RTCPeerConnection({ iceServers: [{ urls: `turn:${at}?transport=tcp`, username: 'u', credential: 'p' }] }); c.createDataChannel('x'); await c.setLocalDescription(await c.createOffer()); },
  ping: at => { const a = document.createElement('a'); a.href = '#x'; a.ping = `http://${at}/`; document.body.append(a); a.click(); },
  'window.open': at => { window.open(`http://${at}/`); },
  'new tab': at => { const a = document.createElement('a'); a.href = `http://${at}/`; a.target = '_blank'; document.body.append(a); a.click(); },
  'blank window': at => { const w = window.open('about:blank'); if (w) w.location = `http://${at}/`; },
  form: at => { const f = document.createElement('form'); f.action = `http://${at}/`; document.body.append(f); f.submit(); },
  'create a window': at => { window.__TAURI_INTERNALS__.invoke('plugin:webview|create_webview_window', { options: { label: 'other', url: `http://${at}/`, visible: false } }).catch(() => {}); },
  download: at => { const a = document.createElement('a'); a.href = `http://${at}/`; a.download = 'x'; document.body.append(a); a.click(); },
  'move the page': at => { location.href = `http://${at}/?data=x`; },
};
// These replace the page if they work, so each needs the page to itself.
const MOVES = ['form', 'download', 'move the page'];

const arrived = new Set();
const open = [];
/** A listener of its own for one route, so whatever arrives can be named. */
async function listener(name, udp) {
  const got = () => arrived.add(name);
  const s = udp ? dgram.createSocket('udp4').on('message', got) : net.createServer(c => { got(); c.on('error', () => {}); c.destroy(); });
  await new Promise(r => (udp ? s.bind(0, '127.0.0.1', r) : s.listen(0, '127.0.0.1', r)));
  open.push(s);
  return s.address().port;
}

describe('nothing leaves this computer', () => {
  let app;
  before(async () => {
    app = await App.start({ scripts: [script('toast-1', 'Toast speech', [['Welcome', 'Hello there friends']])] });
    await app.present('Meeting mode', 'Hello there friends');
  });
  after(async () => { for (const s of open) s.close(); await app?.stop(); });

  it('the listeners do notice what arrives', async () => {
    const tcp = await listener('control tcp'), udp = await listener('control udp', true);
    net.connect(tcp, '127.0.0.1').on('error', () => {});
    const s = dgram.createSocket('udp4'); s.send('x', udp, '127.0.0.1', () => s.close());
    await until('both to arrive', () => arrived.has('control tcp') && arrived.has('control udp'));
    arrived.clear();
  });

  for (const host of ['localhost', '127.0.0.1']) {
    it(`by any route, to ${host}`, async () => {
      const attempt = async (window, route) => {
        const port = await listener(`${window}: ${route}`, route === 'webrtc over udp');
        await app[window].run(ROUTES[route], `${host}:${port}`).catch(e => {
          // A route that moves the page can cut off its own answer. Anything else means it was never tried.
          if (!/context|navigated|closed/i.test(e.message)) throw e;
        });
      };
      const windows = ['main', 'prompter'];
      for (const w of windows) for (const route of Object.keys(ROUTES)) if (!MOVES.includes(route)) await attempt(w, route);
      await sleep(4000);
      for (const route of MOVES) { for (const w of windows) await attempt(w, route); await sleep(1500); }
      assert.deepEqual([...arrived], []);
    });
  }

  it('and both windows are still on Undercue\'s own pages', async () => {
    assert.deepEqual((await app.urls()).map(t => new URL(t.url).origin), ['http://tauri.localhost', 'http://tauri.localhost']);
  });
});
