import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { foldPlugIds, validResearch } from '../lib/intents-plugs-fold-contracts.mjs';

const read = (path) => JSON.parse(readFileSync(resolve(path), 'utf8'));

describe('intent research and plug summary contracts', () => {
  it.each(['action', 'modal'])('%s research has complete entries and HTTPS references', (id) => {
    expect(validResearch(read(`src/_data/intents/${id}.json`).designSystemResearch)).toBe(true);
  });

  it.each(foldPlugIds)('%s summary is nonempty plain text', (id) => {
    const { summary } = read(`src/_data/plugs/${id}.json`);
    expect(typeof summary).toBe('string');
    expect(summary.trim()).not.toBe('');
    // These ten summaries need no markup; they render through Nunjucks | safe.
    expect(summary).not.toMatch(/[<>]/);
  });

  const entry = {
    system: 'Example system', components: ['Button'],
    keyInsight: 'An editable research observation.', reference: 'https://example.org/button',
  };

  it('accepts later research edits, additions and reordered entries without a baseline', () => {
    const edited = { ...entry, keyInsight: 'A corrected observation.', components: ['Link'] };
    expect(validResearch([edited, entry])).toBe(true);
    expect(validResearch([entry, edited])).toBe(true);
  });

  it.each([
    ['absent', undefined], ['null', null], ['empty', []], ['non-array', {}],
    ['null entry', [null]], ['array entry', [[]]], ['incomplete', [{ system: 'Example' }]],
    ['blank system', [{ ...entry, system: ' ' }]],
    ['missing components', [{ ...entry, components: [] }]],
    ['blank component', [{ ...entry, components: [' '] }]],
    ['blank insight', [{ ...entry, keyInsight: ' ' }]],
    ['unsafe reference', [{ ...entry, reference: 'javascript:alert(1)' }]],
    ['relative reference', [{ ...entry, reference: '/button' }]],
    ['missing host', [{ ...entry, reference: 'https://' }]],
  ])('rejects malformed research: %s', (_name, entries) => {
    expect(validResearch(entries)).toBe(false);
  });
});
