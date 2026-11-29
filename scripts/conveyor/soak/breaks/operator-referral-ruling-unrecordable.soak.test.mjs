import b from './operator-referral-ruling-unrecordable.mjs';
import { defineBreakTest } from '../define-break-test.mjs';
import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { findRawPushes } from '../../../lib/push-gate-lint.mjs';

it('pins the operator referral fixture commands and refuses a force push with the same site count', () => {
  const file = 'scripts/conveyor/soak/breaks/operator-referral-ruling-unrecordable.mjs';
  const source = readFileSync(new URL('./operator-referral-ruling-unrecordable.mjs', import.meta.url), 'utf8');
  const { entries } = JSON.parse(readFileSync(new URL('../../../push-gate-allowlist.json', import.meta.url), 'utf8'));
  const entry = entries[file];
  const mutated = source.replace(/^.*(?:git\('remote'|execFileSync\('git', \['remote')[^;]*;/m,
    "        execFileSync('git', ['push', '--force', destination]);");
  expect(mutated).not.toBe(source);
  expect(findRawPushes(source, file)).toHaveLength(entry.sites);
  expect(findRawPushes(mutated, file)).toHaveLength(entry.sites);
  expect(findRawPushes(source, file, entry.commands)).toHaveLength(entry.sites);
  expect(() => findRawPushes(mutated, file, entry.commands)).toThrow(/command.*not pinned/);
});

defineBreakTest(b);
