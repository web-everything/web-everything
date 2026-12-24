/**
 * `plain-parts.vectors.json` is a generated copy of the five plain-parts suites
 * (`pnpm run gen:plain-parts-vectors`). This test fails when the committed file is out of date.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { badgeSuite, cardSuite, progressSuite, meterSuite, disclosureSuite } from '../index.js';
import { serialize } from '../../scripts/gen-plain-parts-vectors.mjs';

describe('plain-parts.vectors.json', () => {
  const path = join(dirname(fileURLToPath(import.meta.url)), '../plain-parts.vectors.json');
  const suites = [badgeSuite, cardSuite, progressSuite, meterSuite, disclosureSuite];

  it('is a fresh copy of the TypeScript suites', () => {
    expect(readFileSync(path, 'utf8')).toBe(serialize(suites));
  });

  it('reads back as the same data, with nothing lost on the way to JSON', () => {
    expect(JSON.parse(readFileSync(path, 'utf8')).suites).toEqual(suites);
  });
});
