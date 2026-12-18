// Detects whether we are running inside the Tauri desktop shell or a plain
// browser (used only for development previews and UI tests).
export const isTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
