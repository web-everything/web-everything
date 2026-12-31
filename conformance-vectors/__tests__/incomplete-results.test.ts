import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as published from '../index.js';
import type { ConformanceVectorSuite } from '../schema.js';
import { reportVector } from './code-view.fixture.js';

/** The harness contracts that say how a case with a key that a driver cannot read is reported. */
const folder = join(dirname(fileURLToPath(import.meta.url)), '..');
const named = readdirSync(folder)
  .filter((file) => file.endsWith('-harness-contract.md'))
  .filter((file) => /reported\s+as\s+incomplete/.test(readFileSync(join(folder, file), 'utf8')))
  .map((file) => file.replace('-harness-contract.md', ''));
const suites = published as unknown as Record<string, ConformanceVectorSuite | undefined>;
/** One contract may stand for several suites. */
const SUITES: Record<string, string[]> = { 'plain-parts': ['badge', 'button', 'card', 'progress', 'meter', 'disclosure'] };
const suitesOf = (name: string) => (SUITES[name] ?? [name])
  .map((one) => suites[`${one.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())}Suite`]);

describe('a case that a driver cannot read in full', () => {
  it('is asked of every contract that has the sentence', () => {
    expect(named).toEqual(expect.arrayContaining([
      'checkbox', 'code-view', 'input-family', 'live-region-status', 'notification', 'picture-pair', 'plain-parts', 'record-chart', 'record-heat',
      'record-lanes', 'record-list', 'record-series', 'record-table', 'segmented-control', 'tabs',
    ]));
    expect(named.filter((name) => !suitesOf(name).every((suite) => suite?.vectors.length))).toEqual([]);
  });

  it.each(named)('%s: is reported as incomplete, with the name of each key, and never as passed', (name) => {
    for (const v of suitesOf(name).flatMap((suite) => suite!.vectors)) {
      const right = Object.fromEntries(v.observeVia.map((key) => [key, v.expect[key]]));
      expect(reportVector(v, right), v.id).toEqual({ id: v.id, passed: true, incomplete: [], wrong: [] });
      for (const key of v.observeVia) {
        const { [key]: _, ...rest } = right;
        const report = { id: v.id, passed: false, incomplete: [key], wrong: [] };
        expect(reportVector(v, { ...rest, passed: true }), `${v.id}: ${key} left out`).toEqual(report);
        expect(reportVector(v, { ...right, [key]: undefined, passed: true }), `${v.id}: ${key} undefined`).toEqual(report);
      }
      expect(reportVector(v, { passed: true }), v.id).toEqual({
        id: v.id, passed: false, incomplete: [...v.observeVia], wrong: [],
      });
    }
  });

  it('is reported as incomplete by the published judge of picture pair, and fails the case', () => {
    for (const v of published.picturePairSuite.vectors) {
      const right = Object.fromEntries(v.observeVia.map((key) => [key, v.expect[key]]));
      expect(published.judgePicturePair(v, right), v.id).toEqual(
        { id: v.id, passed: true, wrong: [], notSettled: [], takenOut: [] },
      );
      for (const key of v.observeVia) {
        const { [key]: _, ...rest } = right;
        const observations = {
          'left out': rest,
          undefined: { ...right, [key]: undefined },
          inherited: Object.assign(Object.create({ [key]: right[key] }), rest) as Record<string, unknown>,
        };
        for (const [how, observed] of Object.entries(observations)) {
          expect(published.judgePicturePair(v, observed), `${v.id}: ${key} ${how}`)
            .toMatchObject({ passed: false, incomplete: [key], wrong: [key] });
        }
      }
    }
  });
});
