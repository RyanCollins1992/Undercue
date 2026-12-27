"""End-to-end test of the AI assistant in the real desktop app, against
tests/e2e/fake_ollama.py (no real model, no API key, no internet).
Run like tests/e2e/e2e.py, with the fake server started first:
  python tests/e2e/fake_ollama.py &   # listens on 127.0.0.1:11434
"""
import time, os, json, glob, subprocess
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.common.options import ArgOptions
from selenium.webdriver.remote.file_detector import UselessFileDetector

APP = os.environ.get('CUE_APP', os.path.join(os.path.dirname(__file__), '../../src-tauri/target/debug/undercue'))
SAMPLE = os.environ.get('CUE_SAMPLE_PDF', os.path.join(os.path.dirname(__file__), '../fixtures/three-sections.pdf'))
DATA = os.path.expanduser('~/.local/share/io.github.ryancollins1992.undercue')
LOG = os.environ.get('FAKE_LOG', '/tmp/fake_ollama_requests.jsonl')
SHOTS = os.environ.get('CUE_SHOTS')
results = []
def check(name, ok, info=''):
    results.append(ok); print(('PASS ' if ok else 'FAIL ') + name + (f' — {info}' if info else ''), flush=True)
def wait(d, css, t=30):
    end = time.time() + t
    while time.time() < end:
        els = d.find_elements(By.CSS_SELECTOR, css)
        if els: return els[0]
        time.sleep(0.25)
    raise TimeoutError(css)
js = lambda d, s, *a: d.execute_script(s, *a)
click = lambda d, el: js(d, 'arguments[0].click()', el)
def btn(d, text):
    return [b for b in d.find_elements(By.CSS_SELECTOR, 'button') if text in (b.get_attribute('textContent') or '')][0]

subprocess.run(['rm', '-rf', DATA]); os.makedirs(DATA, exist_ok=True)
if os.path.exists(LOG): os.remove(LOG)
json.dump({'ai': {'mode': 'local', 'endpoint': 'http://127.0.0.1:11434', 'model': 'phi4-mini:latest', 'logText': False}}, open(f'{DATA}/prefs.json', 'w'))

o = ArgOptions(); o.set_capability('browserName', 'wry'); o.set_capability('tauri:options', {'application': APP})
d = webdriver.Remote('http://127.0.0.1:4444', options=o); d.file_detector = UselessFileDetector()
try:
    wait(d, '.home')
    inp = d.find_element(By.CSS_SELECTOR, 'input[type=file]'); js(d, 'arguments[0].hidden=false', inp); inp.send_keys(SAMPLE)
    wait(d, '.section-edit', 60); time.sleep(2.5)
    items = d.find_elements(By.CSS_SELECTOR, '.section-list li button'); click(d, items[1]); time.sleep(0.8)
    title = js(d, "return document.querySelector('.section-title').value")
    demo_file = glob.glob(f'{DATA}/demos/*/demo.json')[0]
    before = [s for s in json.load(open(demo_file))['sections'] if s['title'] == title][0]

    click(d, d.find_element(By.CSS_SELECTOR, '[aria-label="AI assistant"]')); wait(d, '.ai-tasks')
    if SHOTS: d.save_screenshot(f'{SHOTS}/40-ai-choose.png')
    click(d, btn(d, 'Write it'))
    wait(d, '.ai-paras', 30); time.sleep(0.5)
    if SHOTS: d.save_screenshot(f'{SHOTS}/41-ai-review.png')
    reqs = [json.loads(l) for l in open(LOG)]
    body = reqs[-1]['body']
    check('asked where the model runs first, without the script', reqs[-2]['path'] == '/api/show' and list(reqs[-2]['body']) == ['model'], reqs[-2])
    host = {k.lower(): v for k, v in reqs[-1]['headers'].items()}.get('host')
    check('request went to the local endpoint only', host == '127.0.0.1:11434', host)
    check('structured output (JSON schema) requested', body.get('response_format', {}).get('type') == 'json_schema')
    check('low temperature and token cap', body['temperature'] <= 0.3 and body['max_tokens'] <= 1200)
    check('source wrapped in SOURCE tags', '<SOURCE>' in body['messages'][-1]['content'])
    chips = js(d, "return [...document.querySelectorAll('.ai-chip.bad')].map(e=>e.textContent)")
    check('invented claim flagged in red', any('40%' in c and 'Zentrix' in c for c in chips), chips)
    # remove the invented sentence: the red flag should clear live
    ta = d.find_elements(By.CSS_SELECTOR, '.ai-para textarea')[0]
    js(d, """const t=arguments[0]; const v=t.value.replace(' It is 40% faster than Zentrix.','');
      const set=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set; set.call(t,v);
      t.dispatchEvent(new Event('input',{bubbles:true}));""", ta)
    time.sleep(0.4)
    chips = js(d, "return [...document.querySelectorAll('.ai-chip.bad')].map(e=>e.textContent)")
    check('flag clears after editing the paragraph', not chips, chips)
    click(d, btn(d, 'Replace script')); time.sleep(1.8)
    after = [s for s in json.load(open(demo_file))['sections'] if s['title'] == title][0]
    check('script replaced only after approval', after['script'] != before['script'] and 'Zentrix' not in after['script'], after['script'][:120])
    check('undo banner shown', bool(d.find_elements(By.CSS_SELECTOR, '.ai-undo')))
    click(d, d.find_element(By.CSS_SELECTOR, '.ai-undo .btn')); time.sleep(1.8)
    undone = [s for s in json.load(open(demo_file))['sections'] if s['title'] == title][0]
    check('undo restores the original script', undone['script'] == before['script'])
    log = [json.loads(l) for l in open(f'{DATA}/ai-log.jsonl')]
    check('local AI log written without text', len(log) >= 2 and not any('sent' in e or 'received' in e for e in log), [list(e.keys()) for e in log])
    check('accepted decision logged', any(e.get('accepted') is True for e in log))
    # discard path: nothing changes
    click(d, d.find_element(By.CSS_SELECTOR, '[aria-label="AI assistant"]')); wait(d, '.ai-tasks'); click(d, btn(d, 'Write it')); wait(d, '.ai-paras', 30)
    click(d, btn(d, 'Discard')); time.sleep(1.5)
    still = [s for s in json.load(open(demo_file))['sections'] if s['title'] == title][0]
    check('discard leaves the script unchanged', still['script'] == before['script'])
finally:
    d.quit()
print('SUMMARY', sum(results), '/', len(results))
