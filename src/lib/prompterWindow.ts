// Opens (or re-targets) the floating teleprompter window from the main window.
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { isTauri } from './platform';
import { send } from './events';
import { invoke } from '@tauri-apps/api/core';

/** Opens the teleprompter; `meeting` opens it in Meeting Mode (compact, under the webcam, its own remembered layout). */
export async function openPrompter(demoId: string, meeting = false): Promise<void> {
  const query = `demo=${encodeURIComponent(demoId)}${meeting ? '&meeting=1' : ''}`;
  if (!isTauri()) {
    window.open(`/prompter.html?${query}`, 'cue-prompter', meeting ? 'width=560,height=250' : 'width=480,height=640');
    return;
  }
  const existing = await WebviewWindow.getByLabel('prompter');
  if (existing) {
    send({ type: 'prompter-load', id: demoId, meeting });
    // shown through the native side so capture protection is re-checked first
    await invoke('prompter_visibility', { action: 'show' });
    return;
  }
  // Created natively from tauri.conf.json, hidden: the teleprompter restores its
  // saved position, then shows itself.
  await invoke('open_prompter', { id: demoId, meeting });
}

export async function closePrompter() {
  if (!isTauri()) return;
  const w = await WebviewWindow.getByLabel('prompter');
  await w?.close();
}
