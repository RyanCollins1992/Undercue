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

  it('keeps the version from before the edit, puts it back, and can undo that', async () => {
    const id = fs.readdirSync(path.join(DATA, 'demos')).find(d => d !== 'toast-1');
    const made = () => fs.readFileSync(path.join(DATA, 'demos', id, 'demo.json'), 'utf8');
    const versions = () => fs.readdirSync(path.join(DATA, 'demos', id, 'versions'));
    const words = 'Typed by the test.';
    assert.equal(versions().length, 1);
    const open = async n => {
      await app.main.click('Previous versions');
      await until(`${n} in the list`, () => app.main.run(x => document.querySelectorAll('.versions-list li').length === x, n));
      await until('the text of the newest', () => app.main.run(() => !!document.querySelector('.versions-text article')));
    };
    await open(1);
    assert.ok(!(await app.main.run(() => document.querySelector('.versions-text').textContent)).includes(words));
    await app.main.click('Restore this version');
    await until('the edit to be gone', () => !made().includes(words));
    assert.equal(versions().length, 2);
    await open(2);
    assert.ok((await app.main.run(() => document.querySelector('.versions-text').textContent)).includes(words));
    await app.main.click('Restore this version');
    await until('the edit to be back', () => made().includes(words));
    await until('it on the page', async () => (await app.main.text()).includes(words));
  });

  const pdfScript = () => {
    const folder = path.join(DATA, 'demos', fs.readdirSync(path.join(DATA, 'demos')).find(d => d !== 'toast-1'));
    return {
      versions: path.join(folder, 'versions'),
      text: () => JSON.stringify(JSON.parse(fs.readFileSync(path.join(folder, 'demo.json'), 'utf8')).sections),
      count: () => fs.readdirSync(path.join(folder, 'versions')).length,
      newest: () => fs.readFileSync(path.join(folder, 'versions', fs.readdirSync(path.join(folder, 'versions')).sort().at(-1)), 'utf8'),
    };
  };
  const answer = async title => {
    await until(`"${title}"`, () => app.main.run(t => document.querySelector('.modal h2')?.textContent.startsWith(t), title));
    await app.main.run(() => document.querySelector('.modal .btn.danger, .modal .btn.primary').click());
  };
  const type = async text => {
    await app.main.run(() => { const e = document.querySelector('.editor-surface.large'); e.focus(); const s = getSelection(); s.selectAllChildren(e); s.collapseToEnd(); });
    await app.main.send('Input.insertText', { text });
  };
  const rebuild = async () => {
    await app.main.run(() => document.querySelector('.source-menu > button').click());
    await app.main.click('Rebuild script from file…');
    await until('the question', () => app.main.run(() => !!document.querySelector('.modal')));
    await app.main.run(() => { const box = document.querySelector('.modal input[type=checkbox]'); if (box.checked) box.click(); });
    await answer('Rebuild');
  };

  it('keeps the latest words before deleting a section, and brings it back', async () => {
    const s = pdfScript(), count = s.count();
    await type(' Before the delete.');
    await app.main.click('Delete section');
    await answer('Delete section');
    await until('the copy, then the section to go', () => s.count() === count + 1 && !s.text().includes('Before the delete.'));
    assert.match(s.newest(), /Before the delete\./);
    await app.main.click('Previous versions');
    await until('the version with it', () => app.main.run(() => document.querySelector('.versions-text')?.textContent.includes('Before the delete.')));
    await app.main.click('Restore this version');
    await until('the section to come back', () => s.text().includes('Before the delete.'));
  });

  it('keeps the latest words before rebuilding from the file', async () => {
    const s = pdfScript(), count = s.count();
    await type(' Before the rebuild.');
    await rebuild();
    await until('the rebuilt script', () => !s.text().includes('Before the rebuild.') && !s.text().includes('Typed by the test.') && s.count() === count + 1, 60_000);
    assert.match(s.newest(), /Before the rebuild\./);
  });

  it('changes nothing when it cannot keep a copy, and asks again before deleting', async () => {
    const s = pdfScript();
    await type(' No copy of this.');
    await until('it to be saved', () => s.text().includes('No copy of this.'));
    fs.renameSync(s.versions, s.versions + '-aside');
    fs.writeFileSync(s.versions, 'in the way');
    try {
      await rebuild();
      await until('the message', async () => /Nothing was changed/.test(await app.main.text()), 60_000);
      assert.match(s.text(), /No copy of this\./);
      await app.main.click('Delete section');
      await answer('Delete section');
      await until('the second question', () => app.main.run(() => document.querySelector('.modal h2')?.textContent === 'Delete without a copy?'));
      await app.main.run(() => document.querySelector('.modal .btn.ghost').click());
      await new Promise(r => setTimeout(r, 1000));
      assert.match(s.text(), /No copy of this\./);
    } finally {
      fs.rmSync(s.versions);
      fs.renameSync(s.versions + '-aside', s.versions);
    }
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

describe('merging sections', () => {
  let app;
  before(async () => { app = await App.start({ scripts: [toast] }); });
  after(() => app?.stop());

  it('keeps the first transition, between the two scripts', async () => {
    const sections = () => JSON.parse(fs.readFileSync(path.join(DATA, 'demos/toast-1/demo.json'), 'utf8')).sections;
    await app.main.click('Edit');
    await until('the editor', () => app.main.run(() => !!document.querySelector('.tone-transition .editor-surface')));
    await app.main.run(() => { const e = document.querySelector('.tone-transition .editor-surface'); e.focus(); const s = getSelection(); s.selectAllChildren(e); s.collapseToEnd(); });
    await app.main.send('Input.insertText', { text: 'Now for the thanks.' });
    await app.main.click('Merge');
    await until('the question', () => app.main.run(() => !!document.querySelector('.modal .btn.primary')));
    await app.main.run(() => document.querySelector('.modal .btn.primary').click());
    await until('one section fewer', () => sections().length === 2);
    assert.match(sections()[0].script, /Hello there friends.*Now for the thanks\..*Thanks.*Thank you all for coming/s);
    assert.deepEqual(app.main.errors, []);
  });
});

describe('reading time', () => {
  let app, prompter;
  const say = n => `<p>${Array(n).fill('word').join(' ')}</p>`;
  const talk = { ...toast, id: 'timed-1', name: 'Timed talk', sections: [
    { ...toast.sections[0], id: 't1', title: 'First', script: say(150) + '<h3>Click the big button</h3>', minutes: 2 },
    { ...toast.sections[0], id: 't2', title: 'Second', script: say(100), minutes: 0.1 },
    { ...toast.sections[0], id: 't3', title: 'Third', script: say(200), minutes: undefined },
  ] };
  before(async () => { app = await App.start({ scripts: [talk], prefs: { prompter: { pace: 100 } } }); });
  after(() => app?.stop());
  const has = (page, css) => page.run(c => document.querySelector(c)?.textContent ?? null, css);

  it('shows how long each section and the whole talk take to say', async () => {
    await app.main.click('Edit');
    await until('the section estimate', async () => (await has(app.main, '.section-meta .say-time')) === 'About 1 min 30 sec to say');
    assert.equal((await has(app.main, '.sidebar-time')).trim(), 'About 4 min 30 sec to say · 4 min 10 sec planned');
    await app.main.click('Library');
  });

  it('shows ahead or behind, and changes colour when a section runs short of time, then over', async () => {
    prompter = await app.present('Meeting mode', 'word word');
    await until('on time', async () => (await has(prompter, '.p-keeping')) === 'On time');
    assert.ok(await prompter.run(() => !!document.querySelector('.p-remind.ok')));
    await prompter.click('Next section');
    await until('ahead', async () => (await has(prompter, '.p-keeping.ahead')) === '2 min ahead');
    await until('the warning', () => prompter.run(() => !!document.querySelector('.p-remind.soon')), 4000);
    await until('the over-time colour', () => prompter.run(() => !!document.querySelector('.p-remind.over')), 10_000);
  });

  it('holds the section time while the timer is paused', async () => {
    const time = () => has(prompter, '.p-remind-time');
    await prompter.run(() => document.querySelector('.p-timer').click());
    await until('the pause', () => prompter.run(() => !!document.querySelector('.p-timer.paused')));
    const held = await time();
    await new Promise(r => setTimeout(r, 2500));
    assert.equal(await time(), held);
    await prompter.run(() => document.querySelector('.p-timer').click());
  });

  it('compares from the section a reopened talk starts at', async () => {
    await prompter.click('Next section');
    await until('the third section', async () => /Third/.test(await prompter.text()));
    await until('the place to be saved', () => app.saved().sessions?.['timed-1']?.current === 2);
    await prompter.run(() => { location.reload(); });
    await until('on time at section 3', async () => /Third/.test(await prompter.text()) && (await has(prompter, '.p-keeping')) === 'On time');
  });

  it('shows the time planned from there, starts again from an earlier section, and restarts', async () => {
    prompter = await app.present('Present', 'Third');
    const planned = () => has(prompter, '.p-planned');
    await until('the third section alone', async () => /^\/ 2:0[0-3]$/.test(await planned()));
    await prompter.click('Prev');
    await until('the second section and the third', async () => /^\/ 2:(0[6-9]|[12]\d)$/.test(await planned()));
    await prompter.run(() => document.querySelector('.p-jump').click());
    await prompter.click('Restart from the beginning…');
    await prompter.click('Restart');
    await until('the whole talk', async () => (await planned()) === '/ 4:06');
    assert.equal(await has(prompter, '.p-badge.p-keeping'), 'On time');
  });

  it('keeps the plan it opened with when the pace is changed in Settings', async () => {
    await app.main.click('Settings');
    await until('Settings to open', () => app.main.run(() => !!document.querySelector('.settings')));
    await app.main.run(() => {
      const i = [...document.querySelectorAll('.settings label')].find(l => l.textContent.includes('Speaking pace')).querySelector('input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '200');
      i.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await app.main.run(() => { [...document.querySelectorAll('.settings label')].find(l => l.textContent.includes('Speaking pace')).querySelector('input').dispatchEvent(new KeyboardEvent('keyup', { bubbles: true })); });
    await until('the pace to be saved', () => app.saved().prompter?.pace === 200);
    await new Promise(r => setTimeout(r, 1500));
    assert.equal(await has(prompter, '.p-planned'), '/ 4:06');
    await app.main.click('Close');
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
