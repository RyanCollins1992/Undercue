"""A fake OpenAI-compatible local model server for end-to-end tests.
It answers like Ollama on 127.0.0.1:11434, rewriting the SOURCE items back
faithfully, plus one invented claim so the fact check can be tested.
Every request is appended to fake_ollama_requests.jsonl for assertions."""
import http.server, json, re, sys, html, os
LOG = os.environ.get('FAKE_LOG', '/tmp/fake_ollama_requests.jsonl')
class H(http.server.BaseHTTPRequestHandler):
    def _send(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path == '/v1/models': self._send(200, {'object': 'list', 'data': [{'id': 'phi4-mini:latest'}, {'id': 'qwen3:4b'}]})
        else: self._send(404, {'error': {'message': 'not found'}})
    def do_POST(self):
        req = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        with open(LOG, 'a') as f: f.write(json.dumps({'path': self.path, 'headers': dict(self.headers), 'body': req}) + '\n')
        if self.path == '/api/show': return self._send(200, {'details': {'family': 'phi3'}})  # no remote_host: runs here
        if self.path != '/v1/chat/completions': return self._send(404, {'error': {'message': 'not found'}})
        user = req['messages'][-1]['content']
        items = re.findall(r'<ITEM id="([SN]\d+)" type="([^"]+)">(.*?)</ITEM>', user)
        paras = []
        for iid, kind, text in items:
            if kind == 'on-screen action': continue
            paras.append({'text': html.unescape(text), 'sourceIds': [iid]})
        if paras: paras[0]['text'] += ' It is 40% faster than Zentrix.'
        if 'Write one or two sentences' in req['messages'][0]['content']:
            nxt = [html.unescape(t).replace('Next section title: ', '') for i, k, t in items if i.startswith('N')][:1]
            paras = [{'text': f"That wraps up this part. Next: {nxt[0] if nxt else 'the next part'}.", 'sourceIds': [i for i, _, _ in items][:2]}]
        content = json.dumps({'paragraphs': paras, 'notUsed': [], 'unsure': []})
        self._send(200, {'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': content}, 'finish_reason': 'stop'}],
                         'usage': {'prompt_tokens': 321, 'completion_tokens': 87}})
http.server.ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1]) if len(sys.argv) > 1 else 11434), H).serve_forever()
