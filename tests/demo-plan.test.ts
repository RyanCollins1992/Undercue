// Runs the importer on a real demonstration plan when one is available locally.
// Set CUE_SAMPLE_PDF=/path/to/demo-plan.pdf to enable (the PDF is not shipped).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { importFile } from './helpers';
import { runSections } from '../src/model';

const file = process.env.CUE_SAMPLE_PDF;
describe.skipIf(!file || !fs.existsSync(file))('real demo plan', () => {
  it('imports into a presenter script', async () => {
    const { demo } = await importFile(file!);
    if (process.env.CUE_DUMP) fs.writeFileSync(process.env.CUE_DUMP, JSON.stringify(demo, null, 2));
    expect(runSections(demo).length).toBeGreaterThan(2);
    for (const s of runSections(demo)) expect(s.script + s.actions + s.points).not.toBe('');
  });
});
