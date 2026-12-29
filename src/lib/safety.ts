// Presenter safety controls (panic hide/show, click-through). The hotkeys are
// registered natively in src-tauri/src/safety.rs; this file is the web side.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { isTauri } from './platform';

export interface SafetyState {
  open: boolean;
  visible: boolean;
  clickThrough: boolean;
  panicRegistered: boolean;
  clickRegistered: boolean;
  panicError?: string | null;
  clickError?: string | null;
}

export const NO_SAFETY: SafetyState = { open: false, visible: false, clickThrough: false, panicRegistered: false, clickRegistered: false };

export async function registerSafetyShortcuts(panic: string, clickThrough: string): Promise<SafetyState> {
  if (!isTauri()) return NO_SAFETY;
  return invoke<SafetyState>('set_safety_shortcuts', { panic, clickThrough });
}

/** Sets the teleprompter's own system-wide hotkeys (none, to release them).
 *  Returns those that are not available. The safety hotkeys always come first. */
export async function setPrompterShortcuts(keys: string[]): Promise<string[]> {
  if (!isTauri()) return [];
  return invoke<string[]>('set_prompter_shortcuts', { keys });
}

/** Takes the keyboard for typing, just after a hotkey. False if Windows refused. */
export async function borrowKeyboard(): Promise<boolean> {
  if (!isTauri()) return true;
  return invoke<boolean>('borrow_keyboard');
}

/** Gives the keyboard back to the app that had it. Does nothing if it wasn't borrowed. */
export async function returnKeyboard(): Promise<void> {
  if (isTauri()) await invoke('return_keyboard');
}

/** One of the teleprompter's own hotkeys was pressed. */
export function onPrompterShortcut(fn: (keys: string) => void): () => void {
  if (!isTauri()) return () => {};
  let un: (() => void) | null = null, dead = false;
  listen<string>('cue-shortcut', e => fn(e.payload)).then(u => { if (dead) u(); else un = u; });
  return () => { dead = true; un?.(); };
}

/** The hotkeys were registered afresh; these are not available. */
export function onPrompterShortcutsFailed(fn: (keys: string[]) => void): () => void {
  if (!isTauri()) return () => {};
  let un: (() => void) | null = null, dead = false;
  listen<string[]>('cue-shortcuts-failed', e => fn(e.payload)).then(u => { if (dead) u(); else un = u; });
  return () => { dead = true; un?.(); };
}

/** Hide / show the teleprompter from any window. Returns whether it is visible afterwards. */
export async function prompterVisibility(action: 'hide' | 'show' | 'toggle'): Promise<boolean> {
  if (!isTauri()) return true;
  return invoke<boolean>('prompter_visibility', { action });
}

export async function setClickThrough(enabled: boolean): Promise<boolean> {
  if (!isTauri()) return false;
  return invoke<boolean>('set_click_through', { enabled });
}

export async function safetyState(): Promise<SafetyState> {
  if (!isTauri()) return NO_SAFETY;
  return invoke<SafetyState>('safety_state');
}

export function onSafety(fn: (s: SafetyState) => void): () => void {
  if (!isTauri()) return () => {};
  let un: (() => void) | null = null, dead = false;
  listen<SafetyState>('cue-safety', e => fn(e.payload)).then(u => { if (dead) u(); else un = u; });
  return () => { dead = true; un?.(); };
}

/** The teleprompter page is told to blank its script just before it is hidden. */
export function onBlank(fn: (blank: boolean) => void): () => void {
  if (!isTauri()) return () => {};
  let un: (() => void) | null = null, dead = false;
  listen<boolean>('cue-blank', e => fn(e.payload)).then(u => { if (dead) u(); else un = u; });
  return () => { dead = true; un?.(); };
}
