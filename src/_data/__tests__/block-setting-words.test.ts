import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A setting that takes only certain words gives them as its type, such as `'auto' | 'manual'`, so that a playground can
 * offer them and a checker can refuse another word. A list of words in the description alone is not enough.
 */
type Setting = { name: string; type?: string; default?: unknown; description?: string };
type Block = { id: string; attributes?: (Setting | string)[]; properties?: (Setting | string)[] };

const folder = join(process.cwd(), 'src/_data/blocks');
const settings = readdirSync(folder).filter((file) => file.endsWith('.json')).flatMap((file) => {
  const block = JSON.parse(readFileSync(join(folder, file), 'utf8')) as Block;
  return [...block.attributes ?? [], ...block.properties ?? []].filter((one): one is Setting => typeof one !== 'string')
    .map((one) => ({ where: `${block.id} ${one.name}`, ...one }));
});

/** The words of a type that is a list of words, also with null beside them; null for any other type. */
const wordsOf = (type = ''): string[] | null => {
  const parts = type.split(' | ').filter((one) => one !== 'null');
  return parts.length && parts.every((one) => /^'[^']*'$/.test(one)) ? parts.map((one) => one.slice(1, -1)) : null;
};
const onlyInWords = (one: Setting) => /^string( \| null)?$/.test(one.type ?? '')
  && /'[\w-]+' (\||or) '[\w-]+'/.test(one.description ?? '');
const startsOutside = (one: Setting) => one.default !== undefined && wordsOf(one.type)?.includes(String(one.default)) === false;

describe('the words a setting takes', () => {
  it('stand in its type, not in its description alone', () => {
    expect(settings.filter(onlyInWords).map((one) => one.where)).toEqual([]);
  });

  it('hold its starting value', () => {
    expect(settings.filter(startsOutside).map((one) => one.where)).toEqual([]);
  });

  it('are missed, or wrong at the start, in these samples', () => {
    expect(onlyInWords({ name: 'mode', type: 'string', description: "The mode ('auto' | 'manual')." })).toBe(true);
    expect(onlyInWords({ name: 'mode', type: 'string | null', description: "Either 'auto' or 'manual'." })).toBe(true);
    expect(startsOutside({ name: 'mode', type: "'auto' | 'manual'", default: 'none' })).toBe(true);
    expect(startsOutside({ name: 'mode', type: "'auto' | 'manual' | null", default: 'auto' })).toBe(false);
  });
});
