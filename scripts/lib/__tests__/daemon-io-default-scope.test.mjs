// @vitest-environment node
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { findRawPushes } from '../push-gate-lint.mjs';
import inertDocs from '../../conveyor/soak/inert-docs.json';
import { soakScopeRun } from '../../conveyor/soak/soak-scope.mjs';
import { fixture, raw } from '../../conveyor/soak/__tests__/scope-fixtures.mjs';

it('inert-guard: shipped admissions stay empty; narrowing needs a separately reviewed consumer audit', () => {
  expect(inertDocs).toEqual({ prefixes: [] });
  expect(soakScopeRun({ root: fixture(), input: Buffer.from(raw('docs/a.md')),
    prefixes: inertDocs.prefixes, diagnostic: () => {} })).toBe(true);
});
it('selector has no subprocess, archive or retired analysis exemptions', () => {
  const path = 'scripts/conveyor/soak/soak-scope.mjs';
  const source = readFileSync(new URL('../../conveyor/soak/soak-scope.mjs', import.meta.url), 'utf8');
  expect(source).not.toMatch(/child_process|git archive|\btar\b|ls-files|computeSoakClosure|daemonEvidence|loaderCode|uncertainLoader|withBaseTree/);
  expect(findRawPushes(source, path)).toEqual([]);
  const allowlist = JSON.parse(readFileSync(new URL('../../push-gate-allowlist.json', import.meta.url), 'utf8'));
  expect(allowlist.entries[path]).toBeUndefined();
});
it('the durable contract documents the deliberately empty inert set and later source work', () => {
  const doc = readFileSync(new URL('../../../docs/agent/testing/daemon-soak-io-defaults.md', import.meta.url), 'utf8');
  expect(doc).toContain('This release always selects all shards for non-error input: the inert set ships empty. Admitting a docs prefix is a later reviewed change with an audited, written account of runtime consumers.');
  expect(doc).toContain('Every daemon-reachable exported IO default that reads gh, git or filesystem state must select all merge-group soak shards when changed alone, and every soak break child must execute with hermetic test defaults.');
});
