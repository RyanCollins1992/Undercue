// Runs one AI task end to end: sources → prompt → model → validate (one retry
// with the error) → fact check. On any failure the presenter's text is left
// untouched (safe default). Nothing is ever applied without the presenter's
// approval — this module only produces a proposal.

import type { AiOutput, AiProvider, AiTask, ChatMessage, SourceItem } from './types';
import { buildMessages, OUTPUT_SCHEMA, PROMPT_VERSION, TASK_SETTINGS } from './prompt';
import { buildSources, type TaskContext } from './sources';
import { parseOutput } from './validate';
import { factCheck, type FactCheck } from './factcheck';

export interface Proposal {
  task: AiTask;
  items: SourceItem[];
  output: AiOutput;
  check: FactCheck;
  meta: { model: string; promptVersion: string; attempts: number; ms: number; promptTokens?: number; completionTokens?: number; finishReason: string };
}

export type RunResult = { ok: true; proposal: Proposal } | { ok: false; error: string; attempts: number };

export const MAX_ATTEMPTS = 2;

export async function runTask(provider: AiProvider, task: AiTask, ctx: TaskContext, model: string): Promise<RunResult> {
  const items = buildSources(task, ctx);
  if (!items.length || (task === 'transition' && !items.some(i => i.id.startsWith('N')))) {
    return { ok: false, error: task === 'transition' ? 'There is no next section to link to.' : 'This section has no notes to work from yet.', attempts: 0 };
  }
  const settings = TASK_SETTINGS[task];
  const messages: ChatMessage[] = buildMessages(task, ctx.section.title, items);
  let attempts = 0, ms = 0, lastError = '';
  while (attempts < MAX_ATTEMPTS) {
    attempts++;
    let res;
    try {
      res = await provider.complete({ model, messages, temperature: settings.temperature, maxTokens: settings.maxTokens, schema: OUTPUT_SCHEMA as unknown as Record<string, unknown> });
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e), attempts };
    }
    ms += res.ms;
    if (res.finishReason === 'length') {
      lastError = 'The model stopped before finishing (it hit its length limit).';
      messages.push({ role: 'assistant', content: res.content }, { role: 'user', content: 'Your reply was cut off. Reply again, shorter, with JSON only.' });
      continue;
    }
    const parsed = parseOutput(res.content, items, { singleParagraph: task === 'transition' });
    if (!parsed.ok) {
      lastError = parsed.error;
      messages.push({ role: 'assistant', content: res.content }, { role: 'user', content: `Your reply was not valid: ${parsed.error} Reply again with JSON only, in the required shape.` });
      continue;
    }
    return {
      ok: true,
      proposal: {
        task, items, output: parsed.value, check: factCheck(task, parsed.value, items),
        meta: { model, promptVersion: PROMPT_VERSION, attempts, ms, promptTokens: res.promptTokens, completionTokens: res.completionTokens, finishReason: res.finishReason },
      },
    };
  }
  return { ok: false, error: `The AI reply could not be used (${lastError}). Your script was not changed.`, attempts };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const paragraphsToHtml = (ps: string[]) => ps.filter(p => p.trim()).map(p => `<p>${esc(p.trim())}</p>`).join('');
