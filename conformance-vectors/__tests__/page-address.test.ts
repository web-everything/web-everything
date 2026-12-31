import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const folder = join(dirname(fileURLToPath(import.meta.url)), '..');
/** Each contract as one line, so that a line break in a sentence changes nothing. */
const contracts = readdirSync(folder)
  .filter((name) => name.endsWith('-harness-contract.md'))
  .map((name) => [name, readFileSync(join(folder, name), 'utf8').replace(/\s+/g, ' ')] as const);
const overHttps = /served over `?https\b`?/gi;
const served = contracts.filter(([, text]) => text.search(overHttps) !== -1);

describe('the address of the page in a harness contract', () => {
  it('reads the contracts of the suites whose cases expect an address of the page', () => {
    expect(served.map(([name]) => name)).toEqual(expect.arrayContaining(
      ['chart', 'list', 'table'].map((part) => `record-${part}-harness-contract.md`),
    ));
  });

  it.each(served)('%s names the address that its page is served from', (_, text) => {
    const unnamed = [...text.matchAll(overHttps)]
      .map((found) => text.slice(found.index, found.index + found[0].length + 60))
      .filter((rest) => !/^served over `?https`? from `https:\/\/[^`\s]+`/i.test(rest));
    expect(unnamed).toEqual([]);
  });
});
