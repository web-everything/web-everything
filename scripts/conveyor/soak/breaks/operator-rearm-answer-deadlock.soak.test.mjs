import b from './operator-rearm-answer-deadlock.mjs';
import { defineBreakTest } from '../define-break-test.mjs';
import { expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

defineBreakTest(b);

it('replays already-answered legacy holds with exact head reads and only one comment post', async () => {
  const root = mkdtempSync(join(tmpdir(), 'operator-rearm-head-read-'));
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-28T12:00:00Z'));
  try {
    const dir = join(root, 'scripts/conveyor');
    mkdirSync(dir, { recursive: true });
    for (const name of ['rearm-review', 'stand-down-answer-core', 'stand-down-answer', 'stand-down']) {
      writeFileSync(join(dir, `${name}.mjs`), `export * from ${JSON.stringify(new URL(`../../${name}.mjs`, import.meta.url).href)};\n`);
    }
    expect(b.judge(await b.run({ root }))).toEqual([]);
  } finally {
    clock.mockRestore();
    rmSync(root, { recursive: true, force: true });
  }
});
