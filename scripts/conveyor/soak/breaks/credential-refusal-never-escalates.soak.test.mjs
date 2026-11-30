import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import b from './credential-refusal-never-escalates.mjs';

describe(`daemon soak — break ${b.id}`, () => {
  it('unanswered refusal escalates through the real executor, classifier, budget and planner', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'credential-escalation-replay-'));
    const report = await b.run({ dir });
    expect(b.judge(report)).toEqual([]);
  });
  it('detector requires every marker, including the named caller absent in S1, in an injected tree', () => {
    const root = mkdtempSync(join(tmpdir(), 'credential-escalation-detector-'));
    const sources = [
      ['scripts/conveyor/timeout-retry-state.mjs', ['credentialBlocked', 'CREDENTIAL_EXCUSE_WINDOW_MS']],
      ['scripts/operations/ci-heal-pr-dispatch.mjs', ['credentialRefused', 'credentialRefusedBy']],
      ['scripts/conveyor/reconcile-core.mjs', ['credentialBlocked']],
    ];
    try {
      for (const [path, markers] of sources) {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), markers.join(' '));
      }
      expect(b.fixPresent(root)).toBe(true);
      for (const [path, markers] of sources) {
        for (const marker of markers.filter(value => value !== 'credentialRefused')) {
          writeFileSync(join(root, path), markers.filter(value => value !== marker).join(' '));
          expect(b.fixPresent(root)).toBe(false);
          writeFileSync(join(root, path), markers.join(' '));
        }
      }
      expect(b.fixPresent(root)).toBe(true);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
