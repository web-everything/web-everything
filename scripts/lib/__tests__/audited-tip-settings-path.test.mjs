import { afterEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeAuditedTipGate } from '../daemon-rebuild/audited-tip.mjs';
import { installReadyEvidenceFixture, restoreReadyEvidenceFixtures } from './helpers/audited-evidence.mjs';

const roots = [];
afterEach(() => {
  vi.restoreAllMocks();
  restoreReadyEvidenceFixtures();
  roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true }));
});

it('reads trusted settings as a filesystem path under Vitest and accepts audited evidence', () => {
  const root = mkdtempSync(join(tmpdir(), 'audit-fixture-')); roots.push(root);
  const path = join(root, 'ready.jsonl');
  const ref = 'lane/fixture', sha = 'a'.repeat(40);
  writeFileSync(path, JSON.stringify({ ref, sha, tests: 'green', audit: 'NOT WEAKENED' }));
  installReadyEvidenceFixture(path);
  const reads = vi.spyOn(fs, 'readFileSync');
  const gate = makeAuditedTipGate({ WE_DAEMON_OVERLAY_FOLLOW_TIP: 'audited-only' });
  expect(gate(ref, sha)).toBe(true);
  expect(reads).toHaveBeenCalledWith(join(__dirname, '../../settings/prototype-load.json'), 'utf8');
  expect(reads.mock.calls.some(([file]) => file === path)).toBe(true);
});
