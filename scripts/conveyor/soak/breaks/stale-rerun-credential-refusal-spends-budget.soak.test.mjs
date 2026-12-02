import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import b from './stale-rerun-credential-refusal-spends-budget.mjs';

describe(`daemon soak — break ${b.id}`, () => {
  // Required to pass even on an unfixed tree; fixPresent must never mask a regression as an expected failure.
  it('#7685 replay: real executor, classifier, state and planner leave one worker rerun', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'credential-soak-fixture-'));
    const report = await b.run({ dir });
    expect(b.judge(report)).toEqual([]);
    const posts = report.calls.filter(call => call.args.includes('POST'));
    expect(posts.map(call => call.worker)).toEqual([false, true]);
    expect(report.requests[0].target).toEqual(report.requests[1].target);
  });
  it('fixPresent reads only its injected fixture tree and requires both markers', () => {
    const root = mkdtempSync(join(tmpdir(), 'credential-fix-present-'));
    try {
      const parent = join(root, 'scripts/operations');
      mkdirSync(parent, { recursive: true });
      const path = join(parent, 'ci-heal-pr-dispatch.mjs');
      for (const source of ['', 'credential-refused', 'credentialRefused']) {
        writeFileSync(path, source);
        expect(b.fixPresent(root)).toBe(false);
      }
      writeFileSync(path, 'credential-refused credentialRefused');
      expect(b.fixPresent(root)).toBe(true);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
