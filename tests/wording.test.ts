// What Settings says about network connections must stay true.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('Settings does not say there are no connections without naming the one there can be', () => {
  // Local model mode connects to an AI program on this computer (src-tauri/src/ai.rs).
  const settings = readFileSync('src/screens/Settings.tsx', 'utf8');
  const about = settings.match(/<p[^>]*>Undercue works[^<]*<\/p>/)?.[0];
  expect(about).toBeDefined();
  expect(about).toMatch(/AI program on this computer/);
  expect(about).not.toMatch(/no network connections/);
});
