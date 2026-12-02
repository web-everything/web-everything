import { usePolicyFixture } from '../policy-fixture.mjs';
import { describe, expect, it } from 'vitest';
import fs, { readFileSync, writeFileSync } from 'node:fs';
import cp, { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { policyReadKind, PROCESS_METHODS } from '../policy-isolation.mjs';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
const NOW = Date.parse('2026-11-26T22:10:00Z');
const consumers = [
  'scripts/conveyor/__tests__/review-referral-hold.test.mjs',
  'scripts/conveyor/__tests__/referral-hold-auto-resolve.test.mjs',
  'scripts/conveyor/__tests__/reconcile-core.test.mjs',
  'scripts/lib/__tests__/drain-red-team-evidence.test.mjs',
  'scripts/lib/__tests__/red-team-status-labels.test.mjs',
  'scripts/conveyor/soak/breaks/review-human-escalated-head-no-advisory.soak.test.mjs',
];

it('policy isolation has one implementation across all six consumers', () => {
  const blocks = new Map();
  for (const file of [...consumers, 'scripts/conveyor/soak/policy-fixture.mjs']) {
    const source = readFileSync(join(ROOT, file), 'utf8');
    if (consumers.includes(file)) {
      expect(source, file).toContain('usePolicyFixture(');
      expect(source, file).not.toContain('escalated-policy-');
    }
    // Eight consecutive nonblank lines of filesystem/process mock support are substantial duplication.
    for (const [block] of source.matchAll(/vi\.mock\('node:(?:fs|child_process)'[\s\S]*?\n\}\);/g)) {
      const lines = block.split('\n').map(line => line.trim()).filter(Boolean);
      for (let i = 0; i + 8 <= lines.length; i++) {
        const key = lines.slice(i, i + 8).join('\n');
        expect(blocks.get(key), `duplicate test support in ${file}`).toBeUndefined();
        blocks.set(key, file);
      }
    }
  }
});

it('classifies contracts separately from mutable configuration and undeclared JSON', () => {
  expect(policyReadKind(join(ROOT, 'scripts/lib/review-policy.contract.json'), ROOT)).toBe('source');
  expect(policyReadKind(pathToFileURL(join(ROOT, 'scripts/lib/dispatch-routing-policy.json')), ROOT)).toBe('source');
  expect(policyReadKind(join(ROOT, 'scripts/settings/review.json'), ROOT)).toBe('configuration');
  expect(policyReadKind(join(ROOT, 'scripts/state/untrusted.json'), ROOT)).toBeNull();
  expect(policyReadKind(join(ROOT, 'scripts/settings/../../private.json'), ROOT)).toBeNull();
  expect(policyReadKind(join(ROOT + '-sibling', 'scripts/settings/review.json'), ROOT)).toBeNull();
});

describe('shared policy fixture runtime boundaries', () => {
  const fixture = usePolicyFixture(NOW);

  it('guards default exports and dynamic named exports with the same functions', async () => {
    const namedFs = await import('node:fs');
    const namedCp = await import('node:child_process');
    expect(fs.readFileSync).toBe(namedFs.readFileSync);
    expect(readFileSync).toBe(namedFs.readFileSync);
    expect(fs.readFileSync(join(ROOT, 'scripts/settings/review.json'), 'utf8')).toBe('{}');
    for (const method of PROCESS_METHODS) {
      expect(cp[method]).toBe(namedCp[method]);
      expect(() => cp[method]('unexpected-process', [])).toThrow('fixture forbids external processes');
    }
    expect(fixture.unexpected).toEqual(PROCESS_METHODS.map(method => `child_process.${method}: unexpected-process`));
    fixture.unexpected.splice(0, PROCESS_METHODS.length);
  });

  it('isolates runtime configuration, cwd and clock while preserving source contracts', () => {
    expect(process.cwd()).toBe(fixture.root);
    expect(Date.now()).toBe(NOW);
    const file = join(fixture.root, 'declared.txt');
    writeFileSync(file, 'fixture data');
    expect(readFileSync(file, 'utf8')).toBe('fixture data');
    expect(readFileSync(join(ROOT, 'scripts/settings/review.json'), 'utf8')).toBe('{}');
    expect(JSON.parse(readFileSync(join(ROOT, 'scripts/lib/review-policy.contract.json'), 'utf8')).thresholds).toBeDefined();
  });

  it('records forbidden reads and subprocesses even when a caller catches them', () => {
    expect(() => readFileSync(join(ROOT, 'scripts/state/untrusted.json'), 'utf8')).toThrow('undeclared fixture read');
    expect(() => execFileSync('unexpected-process', [])).toThrow('fixture forbids external processes');
    expect(fixture.unexpected).toEqual([
      join(ROOT, 'scripts/state/untrusted.json'), 'child_process.execFileSync: unexpected-process',
    ]);
    // These two violations are intentional assertions; cleanup must still reject any others.
    fixture.unexpected.splice(0, 2);
  });
});
