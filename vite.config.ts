import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';


// Two entry points: the main library/editor window and the light-weight
// floating teleprompter window (which does not load the editor or PDF code).
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, host: '127.0.0.1' },
  build: {
    target: 'chrome120',
    sourcemap: false,
    rollupOptions: {
      input: { main: import.meta.dirname + '/index.html', prompter: import.meta.dirname + '/prompter.html' },
    },
  },
});
