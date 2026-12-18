import { describe, expect, it } from 'vitest';
import { serialQueue } from '../src/lib/queue';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

describe('serialQueue', () => {
  it('finishes tasks in the order they were added, even when earlier ones are slower', async () => {
    const run = serialQueue();
    const done: string[] = [];
    await Promise.all([
      run(async () => { await wait(30); done.push('first save'); }),
      run(async () => { await wait(1); done.push('second save'); }),
      run(async () => { done.push('third save'); }),
    ]);
    expect(done).toEqual(['first save', 'second save', 'third save']);
  });

  it('never starts a task before the previous one has finished', async () => {
    const run = serialQueue();
    let active = 0, most = 0;
    const task = async () => { active++; most = Math.max(most, active); await wait(5); active--; };
    await Promise.all([run(task), run(task), run(task), run(task)]);
    expect(most).toBe(1);
  });

  it('passes results and errors back to the caller', async () => {
    const run = serialQueue();
    await expect(run(async () => 42)).resolves.toBe(42);
    await expect(run(async () => { throw new Error('disk full'); })).rejects.toThrow('disk full');
  });

  it('keeps going after a task fails', async () => {
    const run = serialQueue();
    const failed = run(async () => { throw new Error('locked'); });
    const next = run(async () => 'saved');
    await expect(failed).rejects.toThrow('locked');
    await expect(next).resolves.toBe('saved');
  });

  it('keeps separate queues independent', async () => {
    const a = serialQueue(), b = serialQueue();
    const done: string[] = [];
    await Promise.all([
      a(async () => { await wait(30); done.push('slow pdf'); }),
      b(async () => { done.push('prefs'); }),
    ]);
    expect(done).toEqual(['prefs', 'slow pdf']);
  });
});
