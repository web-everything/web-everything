import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { onlyFieldsChanged, researchMatchesSource } from '../lib/intents-plugs-fold-contracts.mjs';

const read = (path) => JSON.parse(readFileSync(resolve(path), 'utf8'));
const baseline = read('scripts/__tests__/fixtures/intents-plugs-fold-baseline.json');

describe('intents/plugs fold acceptance', () => {
  // This is the reviewed import, NOT independent upstream behavioral evidence.
  it.each(['action', 'modal'])('%s research preserves the reviewed import and all other intent fields', (id) => {
    const actual = read(`src/_data/intents/${id}.json`);
    const { original, reviewedResearch } = baseline.intents[id];
    expect(researchMatchesSource(actual.designSystemResearch, reviewedResearch)).toBe(true);
    expect(onlyFieldsChanged(actual, original, ['designSystemResearch'])).toBe(true);
  });

  it.each(Object.keys(baseline.plugs))('%s fold changes only summary and preserves key order', (id) => {
    const actual = read(`src/_data/plugs/${id}.json`);
    expect(onlyFieldsChanged(actual, baseline.plugs[id], ['summary'])).toBe(true);
    expect(Object.keys(actual)).toEqual(Object.keys(baseline.plugs[id]));
    expect(actual.summary.trim()).not.toBe('');
  });

  const source = baseline.intents.action.reviewedResearch;
  it('research oracle accepts exact source equality', () => {
    expect(researchMatchesSource(structuredClone(source), source)).toBe(true);
  });

  it.each([
    ['absent', undefined], ['null', null], ['empty', []], ['non-array', {}],
    ['missing entry', source.slice(1)], ['reordered entries', [...source].reverse()],
    ['duplicate entry', [...source, source[0]]],
    ['altered insight', source.map((entry, i) => i ? entry : { ...entry, keyInsight: 'unverified' })],
    ['missing component', source.map((entry, i) => i ? entry : { ...entry, components: [] })],
    ['unexpected field', source.map((entry, i) => i ? entry : { ...entry, extra: true })],
    ['changed reference', source.map((entry, i) => i ? entry : { ...entry, reference: 'https://example.org/' })],
  ])('research oracle rejects %s', (_name, actual) => {
    expect(researchMatchesSource(actual, source)).toBe(false);
  });

  it.each([undefined, null, [], {}, [null], [{ system: 'incomplete' }]])('research oracle refuses malformed source %j', (invalid) => {
    expect(researchMatchesSource(source, invalid)).toBe(false);
    expect(researchMatchesSource(invalid, invalid)).toBe(false);
  });

  it('scope oracle rejects changed metadata, added fields, removed fields and reordered fields', () => {
    const original = baseline.plugs.customcomment;
    expect(onlyFieldsChanged({ ...original, summary: 'corrected' }, original, ['summary'])).toBe(true);
    expect(onlyFieldsChanged({ ...original, status: 'concept' }, original, ['summary'])).toBe(false);
    expect(onlyFieldsChanged({ ...original, extra: true }, original, ['summary'])).toBe(false);
    const { projects, ...missing } = original;
    expect(onlyFieldsChanged(missing, original, ['summary'])).toBe(false);
    expect(onlyFieldsChanged(Object.fromEntries(Object.entries(original).reverse()), original, ['summary'])).toBe(false);
  });
});
