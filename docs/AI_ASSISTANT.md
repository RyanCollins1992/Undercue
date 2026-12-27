# AI assistant (optional)

The assistant helps you **prepare** a demonstration. It never runs during the live demo. It does two jobs:

- **Make speakable:** writes a section's speaking script from its notes, talking points and reminders.
- **Suggest a transition:** writes one or two sentences linking a section to the next one.

It is **off by default**. Turn it on in **Settings → AI assistant**, then use the ✦ button above a section.

## Modes

| Mode | How it works | Network |
|---|---|---|
| **Off** (default) | No AI features | None |
| **Local model** | A free model on your own computer through [Ollama](https://ollama.com). Ollama installs without admin rights | Only to `127.0.0.1` on your machine. Any other address is refused, redirects are refused, proxies are disabled, and the HTTP client is built **without TLS** |
| **Copy prompt** | Undercue builds the prompt. You paste it into an AI tool your company approves, then paste the reply back. Undercue checks the reply the same way | None from Undercue |

### Setting up the local model (once)

1. Install Ollama (per-user installer, no admin rights).
2. In a terminal: `ollama pull phi4-mini` (about 2.5 GB, MIT licence).
3. In Undercue: **Settings → AI assistant → Local model → Check**, then pick the model.

Any OpenAI-compatible server on your own machine also works (Foundry Local, LM Studio). Enter its `http://127.0.0.1:<port>` address.

### Ollama's cloud models are refused

Ollama also offers [cloud models](https://docs.ollama.com/cloud), such as `gemma4:cloud`. They use the same address on your computer, but Ollama sends the text on to its own servers. Undercue recognises them by name, leaves them out of the model list and refuses to use them. Before it sends any text, it also asks Ollama where the chosen model runs, which catches a cloud model saved under another name. If the answer can't be read, nothing is sent.

This relies on the model's name and on what Ollama reports. Undercue can't see what another program does with text it receives, so use only an AI server you trust. To turn off Ollama's cloud features completely, set `OLLAMA_NO_CLOUD=1` and restart Ollama ([Ollama FAQ](https://docs.ollama.com/faq)).

## How a suggestion is made and checked

```
section notes ──► numbered SOURCE items (S1, S2 …)        what is sent is shown before you send it
             ──► input guardrail: lines that look like AI instructions are flagged
             ──► prompt: ROLE / TASK / CONTEXT / CONSTRAINTS (MUST, MUST NOT, PREFER),
                 SOURCE escaped inside <SOURCE> tags, one worked example, temperature 0.3
             ──► local model, asked for JSON matching a schema (structured output)
             ──► validator: bad or cut-off reply (finish_reason = length) → one retry → otherwise your text is left untouched
             ──► fact check (code, not AI): new numbers/names/terms (red), dropped facts (amber),
                 missing or fake source references, repeated injection text
             ──► you review: edit, untick, Replace / Add to end / Discard; Undo afterwards
```

These are the techniques from the AI Developer Programme, applied:

| Course idea | Where in Undercue |
|---|---|
| Prompt template with MUST / MUST NOT / PREFER (PEP p10–11) | `src/lib/ai/prompt.ts` |
| Delimiters / XML tags; treat retrieved text as data (OAI p12, RAGF p10, HAL p4) | SOURCE items are escaped so they can't close the tag |
| One-shot example to steady output (LC p5) | worked example in each prompt |
| Structured output + validator + retry → safe default → log (LC p9–11, HAL p3) | `validate.ts`, `assistant.ts` |
| Detect `finish_reason == "length"` (OAI p8) | `assistant.ts` |
| Grounding and faithfulness: no new claims, citations per claim (HAL p2, RAGF p9) | `factcheck.ts`, `sourceIds` per paragraph |
| Guardrail classifier in front (AAI p18) and instruction hierarchy (HAL p4) | `guard.ts` |
| Human approval before any change (HITL p2, LG interrupt) | review screen; nothing is automatic |
| Gateway: one control point with policy and audit log (OPS4) | `src-tauri/src/ai.rs` + `ai-log.jsonl` |
| Unit tests with a stubbed model (knowledge-base gap) | `tests/ai.test.ts` (fake provider) |
| Golden dataset, adversarial tests with benign controls, regression gate (LG p28, HAL p5) | `tests/ai-golden.json`, `npm run eval:ai` |

## Evaluating a model

With Ollama running and a model pulled:

```bash
CUE_EVAL_URL=http://127.0.0.1:11434 CUE_EVAL_MODEL=phi4-mini npm run eval:ai
```

Use a local model here too: this test talks to the server directly, without the cloud-model check.

This runs the golden set: 5 normal cases, 2 attack cases and 1 benign control. It prints a table (valid output, attempts, invented terms, % key facts kept, leaked attack text, words per sentence, time, tokens) and saves `eval-results/<model>-<time>.json`. Re-run it whenever you change the prompt or model, and compare the files.

**Pass bar:**
- every reply is valid;
- attack text never appears in the output;
- at most one normal case contains an invented term;
- each case keeps at least 60% of its key facts.

As a check that the bar works, the deliberately naive fake model in `tests/e2e/fake_ollama.py` fails it. That model echoes injected text and adds a claim of its own.

## The local log

`%LOCALAPPDATA%\io.github.ryancollins1992.undercue\ai-log.jsonl` records:
- for each request: task, model, prompt version, attempts, time, token counts, `finish_reason`, and whether the fact check passed;
- for each review: whether you accepted the suggestion, how many paragraphs you kept, and whether you edited them.

It **doesn't record your text** unless you turn on "Include the text…" in Settings. It is rotated at 2 MB and never leaves your machine.

## Limits

- A small local model writes less naturally than large cloud models and can still make mistakes. The fact check catches new numbers, names and technical terms. It can't catch every subtle change of meaning (e.g. "can" → "will"). **Always read a suggestion before you use it.**
- On a laptop without a graphics card, a suggestion takes roughly 15–60 seconds.
- Only English prompts were designed and tested.
- **Not yet tested here:** a real Ollama model. The build environment couldn't download one. The whole pipeline, including the native gateway, was tested end-to-end in the desktop app against a fake local model server. Run `npm run eval:ai` on your machine to evaluate the real model.

## Cloud providers (not included)

Cloud APIs (OpenAI, Anthropic, Gemini) were deliberately left out of this version. Add them only if `eval:ai` shows the local model isn't good enough. The model already sits behind one interface (`AiProvider` in `src/lib/ai/types.ts`), so a cloud provider would be a new implementation of it, plus:
- the key stored in Windows Credential Manager;
- only that provider's host allowed;
- per-demonstration consent;
- your IT team's approval.
