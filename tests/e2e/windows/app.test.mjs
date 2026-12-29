import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { App, DATA, end, ended, fixture, script, sleep, until } from './app.mjs';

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

describe('quick answers', () => {
  let app, prompter;
  const lines = Array.from({ length: 40 }, (_, i) => `<p>Line ${i + 1} of the talk goes here.</p>`).join('');
  const questions = Array.from({ length: 20 }, (_, i) => `<h2>Question number ${i + 1}?</h2><p>Reply ${i + 1}.</p>`).join('');
  const talk = { ...toast, id: 'answers-1', name: 'Talk with answers', sections: [
    { ...toast.sections[0], id: 'a1', title: 'First', script: lines, reminders: '<p>Smile</p><p>Breathe</p><p>Slow down</p>' },
    { ...toast.sections[0], id: 'a2', title: 'Second', script: '<p>The second part.</p>' },
    { ...toast.sections[0], id: 'a3', title: 'Questions', kind: 'reference', script: '<h2>Is the tent included?</h2><p>Yes, of course.</p>' + questions + '<h2>Is the stove included?</h2><p>Yes, of course.</p><p>Small kettle<br>or large kettle.</p><h2>Does it need the internet?</h2><p>No, it works offline.</p>' },
  ] };
  before(async () => { app = await App.start({ scripts: [talk] }); prompter = await app.present('Meeting mode', 'Line 1 of the talk'); });
  after(() => app?.stop());
  const has = css => prompter.run(c => !!document.querySelector(c), css);
  const top = () => prompter.run(() => Math.round(document.querySelector('.p-body').scrollTop));
  const key = async k => { for (const type of ['keyDown', 'keyUp']) await prompter.send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38 }[k] }); };
  const type = async text => { await until('the search box', () => prompter.run(() => document.activeElement?.className === 'p-search')); await prompter.send('Input.insertText', { text }); };

  it('opens with the hotkey, finds the line and shows it, then goes back to the same place', async () => {
    await prompter.run(() => { document.querySelector('.p-body').scrollTop = 300; });
    assert.equal(await top(), 300);
    await app.press('Control+Alt+Q');
    await type('internet');
    await until('one result', () => prompter.run(() => document.querySelectorAll('[role=option]').length === 1));
    await key('Enter');
    await until('the answer', async () => /No, it works offline/.test(await prompter.text()));
    assert.ok(!(await has('.p-search')));
    // the question is on screen, not somewhere below
    assert.ok(await prompter.run(() => { const b = document.querySelector('.p-body').getBoundingClientRect(), l = document.querySelector('.answer-line').getBoundingClientRect(); return l.top >= b.top && l.bottom <= b.bottom; }));
    await app.press('Control+Alt+Q');
    await until('the script', async () => /Line 1 of the talk/.test(await prompter.text()));
    assert.equal(await top(), 300);
    assert.equal(app.saved().sessions?.['answers-1']?.current ?? 0, 0);
  });

  it('moves with the arrow keys, and Esc closes it', async () => {
    await app.press('Control+Alt+Q');
    await type('question');
    await key('ArrowDown'); await key('ArrowDown'); await key('ArrowUp');
    await until('the second result', () => prompter.run(() => document.querySelector('[role=option][aria-selected=true]')?.id === 'answer-1'));
    await key('Escape');
    await until('it to close', async () => !(await has('.p-search')));
    assert.match(await prompter.text(), /Line 1 of the talk/);
  });

  it('works in both sizes of the normal teleprompter', async () => {
    prompter = await app.present('Present', 'Line 1 of the talk');
    for (const change of ['Collapse', 'Expand']) {
      await prompter.click(change);
      await prompter.click('Quick answers');
      await type('offline');
      await key('Enter');
      await until('the answer', async () => /it works offline/.test(await prompter.text()));
      await app.press('Control+Alt+Q');
      await until('the script', async () => /Line 1 of the talk/.test(await prompter.text()));
    }
  });

  it('brings nothing up while the teleprompter is hidden', async () => {
    await app.press('Control+Alt+H');
    await until('it to hide', async () => !(await app.look()).visible);
    await app.press('Control+Alt+Q');
    await new Promise(r => setTimeout(r, 500));
    assert.ok(!(await app.look()).visible);
    assert.ok(!(await has('.p-search')));
    await app.press('Control+Alt+H');
    await until('the script', async () => (await app.look()).visible && /Line 1 of the talk/.test(await prompter.text()));
    assert.ok(!(await has('.p-search')));
  });

  // From here on the page's requests for the keyboard are answered in the page, and counted.
  const answerBorrow = reply => prompter.run(r => {
    window.calls = []; window.reply = r;
    if (window.plainFetch) return;
    window.plainFetch = window.fetch;
    window.fetch = (url, options) => {
      const command = String(url).split('/').pop();
      if (!['borrow_keyboard', 'return_keyboard'].includes(command)) return window.plainFetch(url, options);
      window.calls.push(command);
      return Promise.resolve(new Response(JSON.stringify(command === 'borrow_keyboard' ? window.reply : null), { headers: { 'Tauri-Response': 'ok', 'content-type': 'application/json' } }));
    };
  }, reply);
  const calls = () => prompter.run(() => window.calls.splice(0).join());
  const search = async (words, moves = 0) => { await app.press('Control+Alt+Q'); await type(words); for (; moves > 0; moves--) await key('ArrowDown'); };
  const closed = () => until('the search to close', async () => !(await has('.p-search')));
  const marked = () => prompter.run(() => { const l = document.querySelector('.answer-line'), b = document.querySelector('.p-body').getBoundingClientRect(), r = l?.getBoundingClientRect(); return l && r.top >= b.top && r.top < b.bottom ? `${l.textContent}|${l.previousElementSibling?.textContent}` : null; });
  const toScript = async () => { await app.press('Control+Alt+Q'); await until('the script', async () => !(await has('.p-answer-back, .p-badge.back'))); };

  it('borrows the keyboard once, and gives it back however the search closes', async () => {
    await answerBorrow(true);
    await search('internet');
    assert.equal(await calls(), 'borrow_keyboard');
    await key('Enter'); await closed();
    assert.equal(await calls(), 'return_keyboard');
    await toScript();
    assert.equal(await calls(), '');
    await search('internet'); await key('Escape'); await closed();
    assert.equal(await calls(), 'borrow_keyboard,return_keyboard');
    await search('internet'); await app.press('Control+Alt+Q'); await closed();
    assert.equal(await calls(), 'borrow_keyboard,return_keyboard');
    await search('internet'); await app.press('Control+Alt+H'); await until('it to hide', async () => !(await app.look()).visible);
    assert.equal(await calls(), 'borrow_keyboard,return_keyboard');
    await app.press('Control+Alt+H'); await until('it to show', async () => (await app.look()).visible);
  });

  it('keeps a held Enter to itself, so it cannot reach the meeting app', async () => {
    await search('internet'); await calls();
    const enter = type => prompter.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await enter('keyDown'); await enter('keyDown');
    assert.equal(await calls(), '');
    await enter('keyUp'); await closed();
    assert.equal(await calls(), 'return_keyboard');
    await toScript();
  });

  it('says to click the box when Windows keeps the keyboard elsewhere', async () => {
    await answerBorrow(false);
    const focused = yes => prompter.run(y => { document.hasFocus = () => y; }, yes);
    await focused(true); // the teleprompter was already in front
    await app.press('Control+Alt+Q');
    await until('the search box', () => has('.p-search'));
    await new Promise(r => setTimeout(r, 300));
    assert.doesNotMatch(await prompter.text(), /Click the box/);
    await key('Escape'); await closed();
    await focused(false);
    await app.press('Control+Alt+Q');
    await until('the message', async () => /Click the box/.test(await prompter.text()));
    await type('internet'); // typing shows that the box has the keyboard after all
    await until('the message to go', async () => !/Click the box/.test(await prompter.text()));
    await key('Escape'); await closed();
    await answerBorrow(true);
    await app.press('Control+Alt+Q');
    await until('the search box', () => has('.p-search'));
    await new Promise(r => setTimeout(r, 300));
    assert.doesNotMatch(await prompter.text(), /Click the box/);
    await key('Escape'); await closed();
    await prompter.run(() => { delete document.hasFocus; });
  });

  it('opens the chosen line, also when it has a line break or the same words as another', async () => {
    await search('kettle'); await key('Enter');
    await until('the line with a break', async () => (await marked())?.startsWith('Small kettle'));
    await toScript();
    await search('course'); await key('Enter');
    await until('the first one', async () => (await marked()) === 'Yes, of course.|Is the tent included?');
    await toScript();
    await search('course', 1); await key('Enter');
    await until('the second one', async () => (await marked()) === 'Yes, of course.|Is the stove included?');
  });

  it('keeps showing the line after hiding, changing size, or choosing it again', async () => {
    const second = async () => (await marked()) === 'Yes, of course.|Is the stove included?';
    await app.press('Control+Alt+H'); await until('it to hide', async () => !(await app.look()).visible);
    await app.press('Control+Alt+H'); await until('the line after hiding', second);
    await prompter.click('Collapse'); await until('the line in compact', second);
    await new Promise(r => setTimeout(r, 1000));
    await prompter.click('Expand'); await until('the line in expanded', second);
    await prompter.run(() => { document.querySelector('.p-body').scrollTop = 0; });
    await prompter.click('Quick answers'); await type('course'); await key('ArrowDown'); await key('Enter');
    await until('the line again', second);
    await toScript();
  });

  it('holds auto-scroll while an answer is open', async () => {
    await search('tent'); await key('Enter'); await until('the answer', marked);
    assert.ok(await prompter.run(() => { const b = document.querySelector('.p-body'); return b.scrollTop + b.clientHeight < b.scrollHeight - 200; })); // there is room to scroll
    await app.press('Control+Alt+P');
    await until('the reason', async () => /Paused while an answer is open/.test(await prompter.text()));
    const at = await top();
    await new Promise(r => setTimeout(r, 1000));
    assert.equal(await top(), at);
    await prompter.click('Stop auto-scroll');
    await toScript();
  });

  it('goes back to the same line when the size or script view changed meanwhile', async () => {
    const firstLine = () => prompter.run(() => { const top = document.querySelector('.p-body').getBoundingClientRect().top; return [...document.querySelectorAll('.sv-script p, .sv-condensed li')].find(n => n.getBoundingClientRect().bottom > top + 1)?.textContent.match(/Line \d+/)?.[0]; });
    const readLine20 = () => prompter.run(() => { const b = document.querySelector('.p-body'), p = [...document.querySelectorAll('.sv-script p')][19]; b.scrollTop += p.getBoundingClientRect().top - b.getBoundingClientRect().top; });
    const answer = async () => { await search('internet'); await key('Enter'); await until('the answer', marked); };
    await prompter.click('Presenter');
    await until('the reminders', async () => /Breathe/.test(await prompter.text()));
    await readLine20(); assert.equal(await firstLine(), 'Line 20');
    await answer();
    await prompter.click('Collapse'); await new Promise(r => setTimeout(r, 1000));
    await toScript(); assert.equal(await firstLine(), 'Line 20');
    await answer();
    await prompter.click('Expand'); await new Promise(r => setTimeout(r, 1000));
    await toScript(); assert.equal(await firstLine(), 'Line 20');
    await answer();
    await prompter.click('Smart prompts');
    await toScript(); assert.equal(await firstLine(), 'Line 20');
    await answer();
    await prompter.click('Full script');
    await toScript(); assert.equal(await firstLine(), 'Line 20');
    await prompter.click('Focus');
  });

  it('leaves the answer for the next section, for going back, and for the start of a restarted talk', async () => {
    const heading = () => prompter.run(() => document.querySelector('.p-body').innerText.trim().slice(0, 16));
    const answer = async () => { await search('internet'); await key('Enter'); await until('the answer', marked); };
    await answer();
    await app.press('Control+Alt+PageDown');
    await until('the second section', async () => (await heading()).startsWith('The second part'));
    await answer();
    await prompter.click('Go back');
    await until('the first section', async () => (await heading()).startsWith('Line 1 of'));
    await prompter.run(() => { document.querySelector('.p-body').scrollTop = 300; });
    await answer();
    await prompter.run(() => document.querySelector('.p-jump').click());
    await prompter.click('Restart from the beginning…');
    await prompter.click('Restart');
    await until('the script', async () => (await heading()).startsWith('Line 1 of'));
    assert.equal(await top(), 0);
  });

  it('does not reload the page from the search box', async () => {
    await search('internet');
    assert.ok(await prompter.run(() => !document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'F5', bubbles: true, cancelable: true }))));
    await key('Escape'); await closed();
  });

  it('refuses the keyboard when no hotkey was just pressed', async () => {
    await new Promise(r => setTimeout(r, 2100));
    await prompter.run(() => { window.fetch = window.plainFetch; });
    assert.equal(await prompter.invoke('borrow_keyboard'), false);
    assert.deepEqual([...app.main.errors, ...prompter.errors], []);
  });
});

describe('quick answers with nothing to search', () => {
  let app;
  before(async () => { app = await App.start({ scripts: [toast] }); });
  after(() => app?.stop());

  it('says so, and leaves the keyboard alone', async () => {
    const prompter = await app.present('Meeting mode', 'Hello there friends');
    await prompter.run(() => { window.calls = []; const plain = window.fetch; window.fetch = (u, o) => { window.calls.push(String(u).split('/').pop()); return plain(u, o); }; });
    await app.press('Control+Alt+Q');
    await until('the note', async () => /no Reference sections/.test(await prompter.text()));
    assert.ok(!(await prompter.run(() => window.calls)).includes('borrow_keyboard'));
    assert.deepEqual([...app.main.errors, ...prompter.errors], []);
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

// The page gets a stand-in microphone that these tests can "unplug", and a stand-in
// speech worker, so no real device or speech model is used.
describe('losing the microphone', () => {
  let app, prompter;
  const lines = Array.from({ length: 60 }, (_, i) => `<p>Line ${i + 1} of the talk goes here.</p>`).join('');
  const talk = { ...toast, id: 'mic-1', name: 'Garden talk', sections: [
    { ...toast.sections[0], id: 'm1', title: 'First', script: '<p>Welcome everyone to our honest garden workshop about growing tomatoes.</p>' + lines },
    { ...toast.sections[0], id: 'm2', title: 'Second', script: '<p>The second part.</p>' },
  ] };
  const standIns = () => prompter.run(() => {
    if (window.mics) return;
    window.mics = [];
    navigator.mediaDevices.getUserMedia = async () => {
      if (window.noMic) throw new DOMException('none', 'NotFoundError');
      const stream = new AudioContext().createMediaStreamDestination().stream; // silence
      window.mics.push(stream.getAudioTracks()[0]);
      return stream;
    };
    window.unplug = () => { const t = window.mics.at(-1); t.stop(); t.dispatchEvent(new Event('ended')); };
    const plain = window.fetch;
    window.fetch = (url, o) => (String(url).endsWith('model.tar.gz') ? Promise.resolve(new Response('')) : plain(url, o));
    window.Worker = class {
      constructor() { window.speech = this; }
      postMessage(m) {
        if (m.action === 'load') setTimeout(() => this.onmessage({ data: { event: 'load', result: true } }));
        if (m.action === 'create') this.id = m.recognizerId;
      }
      say(text) { this.onmessage({ data: { event: 'result', recognizerId: this.id, result: { text } } }); }
      terminate() {}
    };
  });
  const top = () => prompter.run(() => document.querySelector('.p-body').scrollTop);
  const says = words => until(`"${words}"`, async () => (await prompter.text()).includes(words), 5000);
  const openMics = () => prompter.run(() => window.mics.filter(t => t.readyState === 'live').length);
  const held = async () => { await sleep(700); const at = await top(); await sleep(700); assert.equal(await top(), at); };
  const moves = async () => { const at = await top(); await until('the script to move', async () => (await top()) > at + 3, 5000); };

  before(async () => { app = await App.start({ scripts: [talk], prefs: { prompter: { pauseOnSilence: true, pauseOnHover: false, voiceConsent: true } } }); });
  after(() => app?.stop());

  const loseWhileScrolling = async () => {
    await standIns();
    await app.press('Control+Alt+P');
    await until('the microphone', async () => (await openMics()) === 1);
    await prompter.run(() => window.unplug());
    await says('Microphone disconnected. Paused');
    assert.equal(await openMics(), 0);
    await held();
    // trying again too early changes nothing
    await prompter.run(() => { window.noMic = true; });
    await prompter.click('Use the microphone again');
    await says('Could not open the microphone. Paused');
    await held();
    await prompter.run(() => { window.noMic = false; });
    await prompter.click('Use the microphone again');
    await until('the message to go', async () => !/microphone/i.test(await prompter.text()));
    assert.equal(await openMics(), 1);
    await prompter.run(() => window.unplug());
    await says('Microphone disconnected. Paused');
    await prompter.click('Resume');
    await says('Microphone disconnected. Scrolling without it');
    await moves();
    assert.equal(await openMics(), 0);
    await prompter.click('Use the microphone again');
    await until('the message to go', async () => !/Microphone disconnected/.test(await prompter.text()));
    assert.equal(await openMics(), 1);
    await held(); // the stand-in is silent
  };

  it('pauses auto-scroll and says why in Meeting Mode, and carries on when asked', async () => {
    prompter = await app.present('Meeting mode', 'Line 1 of the talk');
    await loseWhileScrolling();
    // hiding stops it on purpose: no message afterwards
    await app.press('Control+Alt+H');
    await until('the microphone to be released', async () => (await openMics()) === 0);
    await app.press('Control+Alt+H');
    await says('Line 1 of the talk');
    assert.doesNotMatch(await prompter.text(), /disconnected/);
  });

  it('keeps the place when voice following loses it, and carries on with a click', async () => {
    const spoken = () => prompter.run(() => [...(CSS.highlights.get('cue-spoken') ?? [])].map(String).join(''));
    await prompter.click('Voice following');
    await says('Listening');
    await prompter.run(() => window.speech.say('welcome everyone to our honest garden workshop'));
    await until('the spoken words', async () => /garden workshop$/.test(await spoken()));
    await prompter.run(() => window.unplug());
    await says('Microphone disconnected. Your place is kept');
    assert.equal(await openMics(), 0);
    await prompter.click('Voice following');
    await says('Listening');
    assert.match(await spoken(), /^Welcome everyone.*garden workshop$/);
    // lost while paused: it follows again afterwards, instead of staying paused
    await app.press('Control+Alt+P');
    await says('Undercue is not following you');
    await prompter.run(() => window.unplug());
    await says('Microphone disconnected.');
    await prompter.click('Voice following');
    await says('Listening');
    await prompter.run(() => window.speech.say('about growing tomatoes'));
    await until('it to follow again', async () => /growing tomatoes$/.test(await spoken()), 5000);
    // starting auto-scroll instead clears the message
    await prompter.run(() => window.unplug());
    await says('Your place is kept');
    await app.press('Control+Alt+P');
    await until('the message to go', async () => !/Your place is kept/.test(await prompter.text()), 5000);
    await app.press('Control+Alt+H');
    await until('it to hide', async () => !(await app.look()).visible);
    await app.press('Control+Alt+H');
    await says('Welcome everyone');
    await prompter.click('Voice following');
    await says('Listening');
    await prompter.click('Stop voice following');
    await until('it to stop', async () => (await openMics()) === 0);
    assert.doesNotMatch(await prompter.text(), /disconnected/);
  });

  it('never opens the microphone while the teleprompter is hidden', async () => {
    const opened = () => prompter.run(() => window.mics.length);
    // the hotkey works while it is showing, and hiding lets the microphone go
    await app.press('Control+Alt+V');
    await says('Listening');
    await app.press('Control+Alt+H');
    await until('it to hide', async () => !(await app.look()).visible);
    await until('the microphone to be released', async () => (await openMics()) === 0);
    const before = await opened(), after = [];
    for (const keys of ['Control+Alt+V', 'Control+Alt+P']) {
      await app.press(keys);
      await sleep(700);
      after.push(await opened() - before);
    }
    assert.deepEqual(after, [0, 0], 'microphones opened by voice following, and by auto-scroll');
    // nothing was waiting to start when it comes back
    await app.press('Control+Alt+H');
    await says('Line 1 of the talk');
    await held();
    assert.equal(await opened(), before);
    assert.doesNotMatch(await prompter.text(), /Listening/);
    // and both work again
    await app.press('Control+Alt+V');
    await says('Listening');
    await prompter.click('Stop voice following');
  });

  it('does the same in both sizes of the normal teleprompter', async () => {
    prompter = await app.present('Present', 'Line 1 of the talk');
    await loseWhileScrolling();
    await prompter.click('Stop auto-scroll');
    await until('the microphone to be released', async () => (await openMics()) === 0);
    await prompter.click('Collapse');
    await loseWhileScrolling();
    assert.deepEqual(prompter.errors, []);
  });
});

describe('changing the size', () => {
  let app, prompter;
  const talk = script('size-1', 'Talk to resize', [['One', '<p>Line 1 of the talk.</p>']]);
  before(async () => { app = await App.start({ scripts: [talk] }); prompter = await app.present('Present', 'Line 1 of the talk'); await sleep(1000); });
  after(() => app?.stop());
  const size = () => prompter.run(() => `${innerWidth}x${innerHeight}`);
  /** Clicks each button as soon as it appears, faster than Windows resizes the window. */
  const quickly = (...names) => prompter.run(async names => {
    for (const n of names) {
      let b;
      for (let i = 0; i < 500 && !(b = document.querySelector(`button[aria-label="${n}"]`)); i++) await new Promise(r => setTimeout(r, 1));
      if (!b) throw new Error(`No ${n} button`);
      b.click();
    }
  }, names);
  const settles = async (what, want) => { await sleep(1200); assert.equal(await size(), want, what); }; // longer than the delayed save
  const saved = () => { const p = app.saved().prompter, f = r => `${r?.w}x${r?.h}`; return [f(p.expandedRect), f(p.compactRect)]; };

  it('keeps each size when it is changed again at once', async () => {
    const big = await size();
    await quickly('Collapse'); await sleep(1200);
    const small = await size();
    assert.notEqual(small, big);
    const sizes = saved();
    await quickly('Expand', 'Collapse'); await settles('compact, after a quick change', small);
    await quickly('Expand'); await settles('expanded', big);
    await quickly('Collapse', 'Expand'); await settles('expanded, after a quick change', big);
    await quickly('Collapse', 'Expand', 'Collapse', 'Expand', 'Collapse'); await settles('compact, after many', small);
    assert.deepEqual(saved(), sizes);
    await quickly('Expand'); await settles('expanded again', big);
    assert.deepEqual(prompter.errors, []);
  });

  it('leaves Meeting Mode alone, and its size out of the other two', async () => {
    const sizes = saved();
    prompter = await app.present('Meeting mode', 'Line 1 of the talk');
    await sleep(1200);
    const meeting = await size(), { expanded } = app.saved().prompter;
    await app.press('Control+Alt+X');
    await settles('Meeting Mode', meeting);
    assert.deepEqual(saved(), sizes);
    assert.equal(app.saved().prompter.expanded, expanded);
  });
});
