import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { App, DATA, end, ended, fixture, script, until } from './app.mjs';

const toast = script('toast-1', 'Toast speech', [['Welcome', 'Hello there friends'], ['Thanks', 'Thank you all for coming'], ['Close', 'Raise your glasses']]);

describe('presenting a script', () => {
  let app, prompter;
  before(async () => { app = await App.start({ scripts: [toast] }); });
  after(() => app?.stop());

  it('opens Meeting Mode on the script, kept out of screen capture', async () => {
    prompter = await app.present('Meeting mode', 'Hello there friends');
    assert.deepEqual(await app.look(), { visible: true, affinity: 17, clickThrough: false });
  });

  it('moves to the next section by button and by hotkey, and remembers the place', async () => {
    const place = n => until(`section ${n} to be saved`, () => app.saved().sessions?.['toast-1']?.current === n);
    await prompter.click('Next section');
    await place(1);
    await app.press('Control+Alt+PageDown');
    await place(2);
    assert.match(await prompter.text(), /Raise your glasses/);
  });

  it('hides at once with the panic hotkey, with no script left on the page, and comes back protected', async () => {
    await app.press('Control+Alt+H');
    await until('the window to hide', async () => !(await app.look()).visible);
    await until('the script to be blanked', async () => !(await prompter.text()).includes('glasses'));
    await app.press('Control+Alt+H');
    await until('the window to return', async () => (await app.look()).visible);
    assert.equal((await app.look()).affinity, 17);
    await until('the script to return', async () => (await prompter.text()).includes('glasses'));
  });

  it('turns click-through on and off with its hotkey', async () => {
    for (const on of [true, false]) {
      await app.press('Control+Alt+T');
      await until(`click-through ${on}`, async () => (await app.safety()).clickThrough === on && (await app.look()).clickThrough === on);
    }
  });

  it('explains an icon on hover, steadily, and takes the hint away on panic hide', async () => {
    const hint = () => prompter.run(() => { const h = document.querySelector('.hint'); return h.hidden ? '' : h.innerText; });
    await app.undisturbed(async () => {
      await prompter.hover('.p-track button:last-child');
      await until('the hint', hint, 3000);
      for (let i = 0; i < 15; i++) { assert.match(await hint(), /3\. Close/); await new Promise(r => setTimeout(r, 100)); }
    });
    await app.undisturbed(async () => {
      await prompter.hover('[aria-label="Hide"]');
      await until('the Hide hint', async () => /Ctrl \+ Alt \+ H shows it again/.test(await hint()), 3000);
    });
    await app.press('Control+Alt+H');
    await until('the hint to go', async () => !await hint());
    await app.press('Control+Alt+H');
    await until('the window to return', async () => (await app.look()).visible);
  });

  it('refuses the teleprompter commands it has no business using', async () => {
    for (const [command, args] of [['delete_demo', { id: 'toast-1' }], ['list_demos'], ['ai_models', { endpoint: 'http://127.0.0.1:1' }], ['plugin:window|destroy', { label: 'main' }], ['plugin:global-shortcut|unregister_all']]) {
      await assert.rejects(prompter.invoke(command, args), /not allowed/, command);
    }
    assert.ok(fs.existsSync(path.join(DATA, 'demos/toast-1/demo.json')));
  });

  it('runs one copy at a time', async () => {
    const second = app.launch();
    try { await until('the second copy to leave', () => ended(second)); } finally { await end(second); }
    assert.ok(!ended(app.process));
  });

  it('ran without errors on either page, and quits completely when the main window closes', async () => {
    assert.deepEqual([...app.main.errors, ...prompter.errors], []);
    await app.closeMain();
    await until('Undercue to quit', () => app.process.exitCode === 0);
  });
});

describe('library and settings', () => {
  let app, prompter;
  before(async () => { app = await App.start({ scripts: [toast] }); prompter = await app.present('Present', 'Hello there friends'); });
  after(() => app?.stop());

  const box = words => app.main.run(w => { const l = [...document.querySelectorAll('.settings label')].find(l => l.textContent.includes(w)); l.querySelector('input').click(); }, words);
  const checked = words => app.main.run(w => [...document.querySelectorAll('.settings label')].find(l => l.textContent.includes(w)).querySelector('input').checked, words);

  it('saves the tick boxes in Settings, and acts on the screen capture one', async () => {
    await app.main.click('Settings');
    await until('Settings to open', () => app.main.run(() => !!document.querySelector('.settings')));
    const timer = 'Show elapsed-time timer', capture = 'Hide the teleprompter from screen capture', keys = 'Work while another app';
    const boxes = [[timer, 'showTimer'], [capture, 'captureExclusion'], [keys, 'globalShortcuts']];
    for (const [words, key] of boxes) {
      await box(words);
      await until(`"${words}" to be saved as off`, async () => app.saved().prompter?.[key] === false && !await checked(words), 5000);
    }
    await until('Windows to stop hiding it from capture', async () => (await app.look()).affinity === 0);
    for (const [words, key] of boxes) {
      await box(words);
      await until(`"${words}" to be saved as on`, async () => app.saved().prompter?.[key] === true && await checked(words), 5000);
    }
    await until('Windows to hide it from capture again', async () => (await app.look()).affinity === 17);
    await app.main.click('Close');
  });

  it('imports a PDF, keeps the original, and saves an edit', async () => {
    const pdf = fixture('three-sections.pdf');
    await app.main.chooseFile('input[type=file]', pdf);
    const id = await until('the new script', () => fs.readdirSync(path.join(DATA, 'demos')).find(d => d !== 'toast-1'), 60_000);
    const file = name => path.join(DATA, 'demos', id, name);
    await until('the original PDF', () => fs.readFileSync(file('source.pdf')).equals(fs.readFileSync(pdf)));
    await until('the script', () => fs.existsSync(file('demo.json'))); // saved just after the PDF
    const made = () => JSON.parse(fs.readFileSync(file('demo.json'), 'utf8'));
    assert.equal(made().sections.filter(s => s.kind !== 'reference').length, 3);
    await until('the editor', () => app.main.run(() => !!document.querySelector('.editor-surface.large')));
    await app.main.run(() => { const e = document.querySelector('.editor-surface.large'); e.focus(); const s = getSelection(); s.selectAllChildren(e); s.collapseToEnd(); });
    await app.main.send('Input.insertText', { text: ' Typed by the test.' });
    await until('the edit to be saved', () => JSON.stringify(made()).includes('Typed by the test.'));
  });

  it('imports a Markdown file, keeps the original, and presents it', async () => {
    const talk = fixture('talk.md');
    await app.main.click('Library');
    await until('the library', () => app.main.run(() => !!document.querySelector('.home')));
    const before = fs.readdirSync(path.join(DATA, 'demos'));
    await app.main.chooseFile('input[type=file]', talk);
    const id = await until('the new script', () => fs.readdirSync(path.join(DATA, 'demos')).find(d => !before.includes(d)));
    const folder = path.join(DATA, 'demos', id);
    await until('the script to be saved', () => fs.existsSync(path.join(folder, 'demo.json')));
    assert.ok(fs.readFileSync(path.join(folder, 'source.md')).equals(fs.readFileSync(talk)));
    const made = JSON.parse(fs.readFileSync(path.join(folder, 'demo.json'), 'utf8'));
    assert.equal(made.name, 'Keeping Bees at Home');
    await until('the editor', () => app.main.run(() => !!document.querySelector('.editor')));
    await app.main.click('Teleprompter');
    await until('the talk in the teleprompter', async () => /I have kept bees for ten years/.test(await prompter.text()));
    assert.match(await prompter.text(), /<script>alert\(1\)<\/script>/);
  });

  it('imports a Word document, keeps the original, and presents it', async () => {
    const talk = fixture('labelled.docx');
    await app.main.click('Library');
    await until('the library', () => app.main.run(() => !!document.querySelector('.home')));
    const before = fs.readdirSync(path.join(DATA, 'demos'));
    await app.main.chooseFile('input[type=file]', talk);
    const id = await until('the new script', () => fs.readdirSync(path.join(DATA, 'demos')).find(d => !before.includes(d)));
    const folder = path.join(DATA, 'demos', id);
    await until('the script to be saved', () => fs.existsSync(path.join(folder, 'demo.json')));
    assert.ok(fs.readFileSync(path.join(folder, 'source.docx')).equals(fs.readFileSync(talk)));
    await until('the editor', () => app.main.run(() => !!document.querySelector('.editor')));
    await app.main.click('Teleprompter');
    await until('the plan in the teleprompter', async () => /Everything you see today runs on this laptop/.test(await prompter.text()));
  });

  it('imports a PowerPoint presentation, keeps the original, and presents its speaker notes', async () => {
    const talk = fixture('slides.pptx');
    await app.main.click('Library');
    await until('the library', () => app.main.run(() => !!document.querySelector('.home')));
    const before = fs.readdirSync(path.join(DATA, 'demos'));
    await app.main.chooseFile('input[type=file]', talk);
    const id = await until('the new script', () => fs.readdirSync(path.join(DATA, 'demos')).find(d => !before.includes(d)));
    const folder = path.join(DATA, 'demos', id);
    await until('the script to be saved', () => fs.existsSync(path.join(folder, 'demo.json')));
    assert.ok(fs.readFileSync(path.join(folder, 'source.pptx')).equals(fs.readFileSync(talk)));
    await until('the slide number in the editor', () => app.main.run(() => /Slide 1/.test(document.querySelector('.editor')?.textContent ?? '')));
    await app.main.click('Teleprompter');
    await until('the notes in the teleprompter', async () => /I have kept bees for ten years\./.test(await prompter.text()));
  });

  it('ran without errors on either page', () => assert.deepEqual([...app.main.errors, ...prompter.errors], []));
});

describe('a settings file where "next section" has the panic hotkey', () => {
  let app;
  before(async () => { app = await App.start({ scripts: [toast], prefs: { shortcuts: { next: 'Control+Alt+H' } } }); });
  after(() => app?.stop());

  it('still hides the script', async () => {
    const prompter = await app.present('Meeting mode', 'Hello there friends');
    await app.press('Control+Alt+H');
    await until('the window to hide', async () => !(await app.look()).visible, 5000);
    await until('the script to be blanked', async () => !(await prompter.text()).includes('friends'), 5000);
  });
});
