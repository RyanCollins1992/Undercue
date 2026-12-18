// The local-model provider: every call goes through the Rust gateway
// (src-tauri/src/ai.rs), which only accepts loopback addresses.
import { invoke } from '@tauri-apps/api/core';
import { isTauri } from '../platform';
import type { AiProvider, ChatRequest, ChatResponse } from './types';

export interface LocalProvider extends AiProvider { listModels(): Promise<string[]> }

const desktopOnly = () => Promise.reject(new Error('The AI assistant works in the Undercue desktop app.'));

export function localProvider(endpoint: string): LocalProvider {
  if (!isTauri()) return { complete: desktopOnly, listModels: desktopOnly };
  return {
    complete: (req: ChatRequest) => invoke<ChatResponse>('ai_chat', { request: { endpoint, ...req } }),
    listModels: () => invoke<string[]>('ai_models', { endpoint }),
  };
}

/** Local log entry (no text unless the user turned that on). */
export function aiLog(entry: Record<string, unknown>) {
  if (isTauri()) invoke('ai_log', { entry: { at: new Date().toISOString(), ...entry } }).catch(() => {});
}
