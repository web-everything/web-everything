/**
 * Tests for the conformance-vector schema + validator (#1016) — the pattern's gate-check: the exemplar
 * suite must pass `assertConformanceSuite`, and the validator must reject the malformed shapes the
 * FUI/plateau driver relies on being absent.
 */
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  assertConformanceSuite,
  ConformanceSchemaError,
  conformanceSuites,
  validatorResolutionSuite,
  type ConformanceVectorSuite,
} from '../index.js';

/** Suites of another shape than an interaction script, which `index.ts` leaves out of the registry. */
const notInRegistry = ['webdocsDocSpecSuite', 'webdirectivesSsrSuite'];

/** Every suite that a `*.vectors.ts` file exports, once, with its export name; `default` only where it has no other. */
async function exportedSuites(): Promise<[string, unknown][]> {
  const files = readdirSync(join(dirname(fileURLToPath(import.meta.url)), '..'));
  const names = files.filter((file) => file.endsWith('.vectors.ts')).map((file) => file.replace('.vectors.ts', ''));
  const modules = await Promise.all(names.map((name) => import(`../${name}.vectors.ts`)));
  return modules
    .flatMap((module) => {
      const all = Object.entries(module as Record<string, unknown>);
      return all.filter(([name, value]) => name !== 'default' || !all.some(([other, same]) => other !== name && same === value));
    })
    .filter(([name, value]) => typeof value === 'object' && value !== null
      && (name.endsWith('Suite') || Array.isArray((value as { vectors?: unknown }).vectors)));
}

/** The names of the suites that are neither in the list nor named as an exception. */
const leftOut = (suites: [string, unknown][], list: ReadonlyArray<unknown>) =>
  suites.filter(([name, suite]) => !list.includes(suite) && !notInRegistry.includes(name)).map(([name]) => name);

describe('conformance-vectors schema (#1016)', () => {
  it('the exemplar validator-resolution suite is well-formed', () => {
    expect(() => assertConformanceSuite(validatorResolutionSuite)).not.toThrow();
    expect(validatorResolutionSuite.standard).toBe('validator-resolution');
    expect(validatorResolutionSuite.vectors.length).toBeGreaterThanOrEqual(1);
  });

  it('every shipped suite in the registry passes the schema', () => {
    for (const suite of conformanceSuites) {
      expect(() => assertConformanceSuite(suite), suite.standard).not.toThrow();
    }
  });

  it('every suite that a vectors file exports is in the registry, or a named exception', async () => {
    const suites = await exportedSuites();
    expect(leftOut(suites, conformanceSuites)).toEqual([]);
    expect(notInRegistry.filter((name) => !suites.some(([exported]) => exported === name))).toEqual([]);
  });

  it('a registry that lacks a suite is caught', async () => {
    const short = conformanceSuites.filter((suite) => suite !== validatorResolutionSuite);
    expect(leftOut(await exportedSuites(), short)).toEqual(['validatorResolutionSuite']);
  });

  it('the canonical #899 temporal vector is preserved verbatim', () => {
    const v = validatorResolutionSuite.vectors.find(
      (x) => x.id === 'validator-resolution/versioning/stale-async-dropped',
    );
    expect(v).toBeDefined();
    expect(v!.expect.neverObserved).toEqual([{ renderedMessage: 'taken' }]);
    expect(v!.expect.finalState).toBe('valid');
    expect(v!.observeVia).toContain('validity');
  });

  it('rejects a suite with no vectors', () => {
    const bad = { standard: 's', contract: '@x/s', vectors: [] } as ConformanceVectorSuite;
    expect(() => assertConformanceSuite(bad)).toThrow(ConformanceSchemaError);
  });

  it('rejects duplicate vector ids', () => {
    const dup = validatorResolutionSuite.vectors[0];
    const bad: ConformanceVectorSuite = {
      standard: 's',
      contract: '@x/s',
      vectors: [dup, dup],
    };
    expect(() => assertConformanceSuite(bad)).toThrow(/duplicate vector id/);
  });

  it('rejects a step with no `do` verb', () => {
    const bad: ConformanceVectorSuite = {
      standard: 's',
      contract: '@x/s',
      vectors: [
        {
          id: 's/x/y',
          contract: '@x/s',
          steps: [{ atMs: 0 } as unknown as { do: string }],
          expect: { finalState: 'valid' },
          observeVia: ['validity'],
        },
      ],
    };
    expect(() => assertConformanceSuite(bad)).toThrow(/no `do` verb/);
  });

  it('rejects a vector with no observeVia surface', () => {
    const bad: ConformanceVectorSuite = {
      standard: 's',
      contract: '@x/s',
      vectors: [
        { id: 's/x/y', contract: '@x/s', steps: [{ do: 'setInput' }], expect: { finalState: 'valid' }, observeVia: [] },
      ],
    };
    expect(() => assertConformanceSuite(bad)).toThrow(/observeVia/);
  });
});
