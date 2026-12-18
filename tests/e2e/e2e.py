"""End-to-end test of the real desktop app through WebDriver (tauri-driver).
Linux only (Tauri's WebDriver support does not cover WebView2 automation here).

  npx tauri build --debug --no-bundle
  cargo install tauri-driver --locked
  sudo apt install webkit2gtk-driver xvfb && pip install selenium
  Xvfb :99 & export DISPLAY=:99; tauri-driver &
  CUE_SAMPLE_PDF=/path/to/a/demo-plan.pdf python tests/e2e/e2e.py

WARNING: deletes the app data folder (~/.local/share/io.github.ryancollins1992.undercue) first.
"""
import time, os, json, subprocess, hashlib, glob, sys
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.common.options import ArgOptions
from selenium.webdriver.remote.file_detector import UselessFileDetector

APP=os.environ.get('CUE_APP', os.path.join(os.path.dirname(__file__), '../../src-tauri/target/debug/undercue'))
SAMPLE=os.environ['CUE_SAMPLE_PDF']
DATA=os.path.expanduser('~/.local/share/io.github.ryancollins1992.undercue')
results=[]
def check(name, ok, info=''):
    results.append((name, ok)); print(('PASS ' if ok else 'FAIL ')+name+(' — '+str(info) if info else ''), flush=True)

def session():
    opts=ArgOptions(); opts.set_capability('browserName','wry'); opts.set_capability('tauri:options',{'application':APP})
    dr=webdriver.Remote('http://127.0.0.1:4444', options=opts); dr.file_detector=UselessFileDetector(); return dr

def wait(d, css, t=30):
    end=time.time()+t
    while time.time()<end:
        els=d.find_elements(By.CSS_SELECTOR, css)
        if els: return els[0]
        time.sleep(0.25)
    raise TimeoutError(css)

subprocess.run(['rm','-rf',DATA])
d=session()
try:
    wait(d,'.home')
    check('app starts and shows library', True)
    inp=d.find_element(By.CSS_SELECTOR,'input[type=file]')
    d.execute_script("arguments[0].hidden=false", inp)
    inp.send_keys(SAMPLE)
    wait(d,'.section-edit',60)
    time.sleep(1.5)
    demos=glob.glob(DATA+'/demos/*/demo.json')
    check('demo saved to app data folder', len(demos)==1, demos)
    ddir=os.path.dirname(demos[0]); demo_id=os.path.basename(ddir)
    src=open(SAMPLE,'rb').read(); stored=open(ddir+'/source.pdf','rb').read()
    check('original PDF stored byte-for-byte (raw binary IPC)', hashlib.sha256(src).digest()==hashlib.sha256(stored).digest())
    dj=json.load(open(demos[0]))
    check('run-through sections found', len([s for s in dj['sections'] if s['kind']!='reference'])>=2, [s['title'] for s in dj['sections']])
    # edit script → autosave
    items=d.find_elements(By.CSS_SELECTOR,'.section-list li button')
    d.execute_script('arguments[0].click()', items[3]); time.sleep(0.5)
    time.sleep(1.0); wait(d,'.editor-surface.large')
    # type at the end of the speaking script (insertText goes through the editor like real typing)
    d.execute_script("""const e=document.querySelector('.editor-surface.large'); e.focus();
      const s=document.getSelection(); s.selectAllChildren(e); s.collapseToEnd();
      document.execCommand('insertText', false, ' EDITED-BY-TEST');""")
    time.sleep(0.3)
    print('editor text tail:', d.execute_script("return document.querySelector('.editor-surface.large').innerText.slice(-80)"), '| save:', d.execute_script("return document.querySelector('.save-state').innerText"))
    time.sleep(1.8)
    dj=json.load(open(demos[0]))
    p1=dj['sections'][3]
    landed=[x['title'] for x in dj['sections'] if 'EDITED-BY-TEST' in x['script']]
    check('edit saved to the section being edited (and only that one)', landed==[p1['title']], landed)
    check('edits auto-save to disk', 'EDITED-BY-TEST' in p1['script'])
    check('original PDF unchanged after edit', open(ddir+'/source.pdf','rb').read()==src)
    # start prompter
    main=d.current_window_handle
    d.find_element(By.XPATH,"//button[contains(.,'Teleprompter')]").click()
    end=time.time()+20
    while time.time()<end and len(d.window_handles)<2: time.sleep(0.3)
    check('teleprompter window opens', len(d.window_handles)==2, d.window_handles)
    d.switch_to.window([h for h in d.window_handles if h!=main][0])
    wait(d,'.prompter .p-title',20); time.sleep(1)
    title=d.execute_script("return document.querySelector('.p-title.big')?.textContent")
    first=title
    check('prompter shows first section', bool(title), title)
    cap=d.find_element(By.CSS_SELECTOR,'.p-cap').get_attribute('title')
    check('capture status reported honestly on Linux', 'only available in the Windows' in cap, cap[:60])
    d.find_element(By.CSS_SELECTOR,'.p-btn.primary').click(); time.sleep(0.4)
    title=d.execute_script("return document.querySelector('.p-title.big')?.textContent")
    check('Next moves to the second section', title and title != first, title)
    body=d.execute_script("return document.querySelector('.p-body')?.textContent")
    check('edited script visible in prompter', 'EDITED-BY-TEST' in body)
    issue=d.find_elements(By.CSS_SELECTOR,'.p-note.warn')
    time.sleep(1.5)
    prefs=json.load(open(DATA+'/prefs.json'))
    check('session progress persisted', prefs['sessions'][demo_id]['current']==1 and len(prefs['sessions'][demo_id]['completed'])==1, prefs['sessions'][demo_id])
    # collapse to compact
    d.find_element(By.CSS_SELECTOR,'[title="Collapse to compact"]').click(); time.sleep(1.5)
    check('compact mode renders', len(d.find_elements(By.CSS_SELECTOR,'.prompter.is-compact'))==1)
    prefs=json.load(open(DATA+'/prefs.json'))
    print('window rect (Xvfb has no window manager, sizes may be 0):', prefs['prompter'].get('expandedRect'))
    prompter=d.current_window_handle

    # ---------- Meeting Mode ----------
    d.switch_to.window(main)
    bar=d.execute_script("return document.querySelector('.meeting-bar')?.textContent||''")
    check('main window shows teleprompter control bar', 'Teleprompter' in bar, bar[:80])
    d.find_element(By.XPATH,"//button[contains(.,'Meeting mode')]").click(); time.sleep(2)
    d.switch_to.window(prompter)
    check('Meeting Mode layout opens in the same window', len(d.find_elements(By.CSS_SELECTOR,'.prompter.is-meeting'))==1)
    check('meeting header has timer, capture chip, script-view switch', all(d.find_elements(By.CSS_SELECTOR, c) for c in ['.is-meeting .p-timer','.is-meeting .p-cap','.is-meeting .p-modes.density']))
    remind=d.execute_script("return document.querySelector('.p-remind')?.textContent||''")
    print('reminder strip:', remind[:100])
    script_text=d.execute_script("return document.querySelector('.sv-script')?.textContent||''")
    d.execute_script("[...document.querySelectorAll('.p-modes.density button')].find(b=>b.textContent==='Prompts').click()"); time.sleep(0.6)
    items=d.execute_script("return [...document.querySelectorAll('.sv-condensed.prompts li:not(.cue)')].map(e=>e.textContent)")
    hidden=d.execute_script("return getComputedStyle(document.querySelector('.sv-script')).display")
    import re as _re
    words=lambda t:[w for w in _re.sub(r"[^a-z0-9% ']+",' ',t.lower()).split() if w]
    src_words=set(words(script_text))
    check('smart prompts shown, full script kept hidden for voice following', len(items)>0 and hidden=='none', (len(items), hidden))
    check('smart prompts use only words from the script', all(set(words(i.rstrip('…')))<=src_words for i in items), items[:3])
    d.execute_script("[...document.querySelectorAll('.p-modes.density button')].find(b=>b.textContent==='Keys').click()"); time.sleep(0.6)
    keys=d.execute_script("return [...document.querySelectorAll('.sv-condensed.keywords li:not(.cue)')].map(e=>e.textContent)")
    check('keywords view shows only script words', len(keys)>0 and all(set(words(k.replace('·',' ')))<=src_words for k in keys), keys[:3])
    time.sleep(1)
    check('script view choice saved', json.load(open(DATA+'/prefs.json'))['prompter']['density']=='keywords')
    d.execute_script("[...document.querySelectorAll('.p-modes.density button')].find(b=>b.textContent==='Full').click()"); time.sleep(0.4)
    # layout panel
    d.execute_script("document.querySelector('[title=\"Meeting layout and privacy\"]').click()"); time.sleep(0.4)
    check('meeting layout panel: webcam presets and microphone choice', len(d.find_elements(By.XPATH,"//div[contains(@class,'p-panel')]//button[.='Centre']"))==1 and len(d.find_elements(By.CSS_SELECTOR,'.p-panel select'))>=1)
    d.execute_script("document.querySelector('.p-panel [aria-label=Close]').click()")
    # panic hide from the main window's fallback button, then restore
    d.switch_to.window(main)
    d.execute_script("[...document.querySelectorAll('.meeting-bar button')].find(b=>b.textContent.includes('Hide')).click()"); time.sleep(1)
    d.switch_to.window(prompter)
    check('panic hide blanks the script', len(d.find_elements(By.CSS_SELECTOR,'.p-blanked'))==1 and not d.find_elements(By.CSS_SELECTOR,'.sv-script'))
    d.switch_to.window(main)
    bar=d.execute_script("return document.querySelector('.meeting-bar')?.textContent||''")
    check('main bar reports Meeting Mode hidden', 'Meeting Mode' in bar and 'hidden' in bar, bar[:90])
    d.execute_script("[...document.querySelectorAll('.meeting-bar button')].find(b=>b.textContent.includes('Show')).click()"); time.sleep(1)
    d.switch_to.window(prompter)
    check('show restores the script', not d.find_elements(By.CSS_SELECTOR,'.p-blanked') and len(d.find_elements(By.CSS_SELECTOR,'.is-meeting .sv-script'))==1)
    d.switch_to.window(main)
    print('safety bar:', d.execute_script("return document.querySelector('.meeting-bar')?.textContent"))
    d.execute_script("[...document.querySelectorAll('.meeting-bar button')].find(b=>b.textContent==='End').click()"); time.sleep(1.5)
    check('End closes Meeting Mode and the bar', len(d.window_handles)==1 and not d.find_elements(By.CSS_SELECTOR,'.meeting-bar'), d.window_handles)
    # reopen: layout restored, hotkeys from the closed window do not block the new one
    d.find_element(By.XPATH,"//button[contains(.,'Meeting mode')]").click()
    end=time.time()+20
    while time.time()<end and len(d.window_handles)<2: time.sleep(0.3)
    d.switch_to.window([h for h in d.window_handles if h!=main][0])
    wait(d,'.prompter.is-meeting',20); time.sleep(2)
    d.execute_script("document.querySelector('[title=\"Meeting layout and privacy\"]').click()"); time.sleep(0.4)
    warn=d.execute_script("return [...document.querySelectorAll('.p-note.warn')].map(e=>e.textContent).join(' | ')")
    check('reopened Meeting Mode registers its hotkeys again (no "in use" warning)', 'Not available' not in warn, warn[:120])
    d.switch_to.window(main)
finally:
    d.quit()
time.sleep(1)
# relaunch: persistence
d=session()
try:
    wait(d,'.demo-card',20)
    names=d.execute_script("return [...document.querySelectorAll('.demo-card h3')].map(e=>e.textContent)")
    check('demonstration still there after restart', len(names)==1, names)
    # duplicate via menu
    d.find_element(By.CSS_SELECTOR,'.demo-card [aria-label="More"]').click(); time.sleep(0.2)
    d.find_element(By.XPATH,"//button[contains(.,'Duplicate')]").click(); time.sleep(1.2)
    check('duplicate creates second demo with its own PDF', len(glob.glob(DATA+'/demos/*/source.pdf'))==2)
    # delete the copy
    cards=d.find_elements(By.CSS_SELECTOR,'.demo-card')
    copy=[c for c in cards if '(copy)' in c.get_attribute('textContent')][0]
    copy.find_element(By.CSS_SELECTOR,'[aria-label="More"]').click(); time.sleep(0.2)
    d.find_element(By.XPATH,"//button[contains(.,'Delete')]").click(); time.sleep(0.3)
    d.find_element(By.CSS_SELECTOR,'.modal .btn.danger').click(); time.sleep(1)
    check('delete with confirmation removes files', len(glob.glob(DATA+'/demos/*'))==1)
finally:
    d.quit()
print('SUMMARY', sum(ok for _,ok in results), '/', len(results))
