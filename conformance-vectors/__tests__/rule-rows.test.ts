import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const blockPages = join(here, '../../src/_includes/block-descriptions');
const pages = [blockPages, join(here, '../../src/_includes/plug-descriptions')];
const contracts = join(here, '..');

/** Pages whose rules have the same numbers as those of another page, with the contract that has their rows. */
const OWN: Record<string, string> = {
  checkbox: 'checkbox', 'copy-button': 'copy-button', pagination: 'pagination', progress: 'plain-parts',
};

/** The rules that stand on a page: `<li id="xx-1"><strong>XX-1 …`. */
const rulesOf = (page: string, html: string) => [...html.matchAll(/<li id="[a-z]+-\d+"[^>]*>\s*<strong>\s*([A-Z]+-\d+)\b/g)]
  .map((found) => {
    const from = html.slice(found.index);
    let depth = 0;
    let end = -1;
    for (const tag of from.matchAll(/<\/?li\b[^>]*>/g)) {
      depth += tag[0].startsWith('</') ? -1 : 1;
      if (depth === 0) {
        end = tag.index! + tag[0].length;
        break;
      }
    }
    if (end === -1) throw new Error(`${page} ${found[1]}: unclosed rule list item`);
    const element = from.slice(0, end);
    expect([...element.matchAll(/<li\b/g)].length, `${page} ${found[1]}: balanced list items`)
      .toBe([...element.matchAll(/<\/li>/g)].length);
    const text = element.split('<').map((part, i) => (i ? part.slice(part.indexOf('>') + 1) : part)).join('');
    return { rule: found[1]!, page, text: text.replace(/\s+/g, ' ').trim() };
  });

type Row = { rules: string[]; contract: string; cells: string[]; answered: boolean };
/** The rows of the tables from rule to case. `RC-2 to RC-4` stands for three rules. */
const rowsOf = (contract: string, text: string): Row[] => text.split('\n').flatMap((line, at, all) => {
  if (!/^\|.*\|\s*$/.test(line)) return [];
  const [first = '', ...cells] = line.split('|').slice(1, -1).map((cell) => cell.trim());
  // The heads of this table. What a rule asks is no answer to it: a case or a reason stands in another column.
  let top = at;
  while (all[top - 1]?.startsWith('|')) top -= 1;
  const heads = all[top]!.split('|').slice(2, -1).map((cell) => cell.trim());
  const answered = cells.some((cell, i) => heads[i] !== 'What it asks' && /[a-z]/i.test(cell));
  const rules = [...first.matchAll(/\b([A-Z]{2})-(\d+)(?: to \1-(\d+))?/g)]
    .flatMap(([, code, from, to]) => Array.from({ length: Number(to ?? from) - Number(from) + 1 }, (_, i) => `${code}-${Number(from) + i}`));
  return rules.length ? [{ rules, contract, cells, answered }] : [];
});

const rules = pages.flatMap((folder) => readdirSync(folder).filter((name) => name.endsWith('.njk') && statSync(join(folder, name)).isFile())
  .flatMap((name) => rulesOf(name.slice(0, -4), readFileSync(join(folder, name), 'utf8'))));
const rows = readdirSync(contracts).filter((name) => name.endsWith('-harness-contract.md'))
  .flatMap((name) => rowsOf(name.replace('-harness-contract.md', ''), readFileSync(join(contracts, name), 'utf8')));

/** The pages that have a rule of this number. */
const standsOn = (rule: string) => rules.filter((one) => one.rule === rule).map((one) => one.page);
const rowsFor = ({ rule, page }: { rule: string; page: string }) => rows
  .filter((row) => row.rules.includes(rule) && (standsOn(rule).length === 1 || row.contract === OWN[page]));

/** The cases of every suite, by id. */
const cases = async () => new Set((await Promise.all(readdirSync(contracts).filter((name) => name.endsWith('.vectors.ts'))
  .map(async (name) => Object.values(await import(join(contracts, name)) as Record<string, { vectors?: { id: string }[] } | undefined>)
    .flatMap((suite) => (Array.isArray(suite?.vectors) ? suite.vectors.map((one) => one.id) : []))))).flat());

/** Names with a hyphen that a row may hold beside its cases: a setting or event of a block, a check by hand, a word of the format. */
const otherNames = () => {
  const blocks = join(here, '../../src/_data/blocks');
  const data = readdirSync(blocks).filter((name) => name.endsWith('.json')).map((name) => JSON.parse(readFileSync(join(blocks, name), 'utf8')) as Record<string, unknown>);
  const given = data.flatMap((block) => ['attributes', 'properties', 'events'].flatMap((kind) => {
    const list = block[kind] ?? [];
    return Array.isArray(list) ? (list as { name?: string }[]).map((one) => one.name) : Object.keys(list);
  }));
  const byHand = readdirSync(contracts).filter((name) => name.endsWith('-harness-contract.md'))
    .flatMap((name) => [...readFileSync(join(contracts, name), 'utf8').matchAll(/^### `([^`]+)`/gm)].map((found) => found[1]));
  return new Set([...given, ...byHand, 'date-time', 'text-names-another-address']);
};
/** The case names in the cells of a row: a case's id or the end of it, with `*` for any rest. */
const namedIn = (cells: string[]) => cells.flatMap((cell) => [...cell.matchAll(/`([^`]+)`/g)].map((found) => found[1]!))
  .filter((name) => /^[a-z0-9]+([-/][a-z0-9*]+)+$/.test(name) && !/^(data|aria)-/.test(name));
const isCase = (name: string, ids: Iterable<string>) => {
  const end = new RegExp(`(^|/)${name.replaceAll('*', '.*')}$`);
  for (const id of ids) if (end.test(id)) return true;
  return false;
};

describe('the tables from rule to case', () => {
  it('read a rule, a row, and a row for several rules', () => {
    expect(rulesOf('x', '<ol>\n<li id="zz-1"><strong>ZZ-1 One.</strong> It <em>holds</em>\n so.</li><li>no rule</li></ol>'))
      .toEqual([{ rule: 'ZZ-1', page: 'x', text: 'ZZ-1 One. It holds so.' }]);
    expect(rulesOf('x', '<ol><li id="zz-1"><strong>ZZ-1 Nested.</strong><ul><li>First.</li><li>Second.<ol><li>Deeper.</li></ol>After inner list.</li></ul>Final clause.</li><li id="zz-2"><strong>ZZ-2 Next.</strong>Separate.</li></ol>'))
      .toEqual([
        { rule: 'ZZ-1', page: 'x', text: 'ZZ-1 Nested.First.Second.Deeper.After inner list.Final clause.' },
        { rule: 'ZZ-2', page: 'x', text: 'ZZ-2 Next.Separate.' },
      ]);
    expect(rowsOf('x', '| Rule | Cases |\n| ZZ-1, ZZ-3 to ZZ-4 | `a` | |\nZZ-9 in a sentence\n| `a` | ZZ-8 |'))
      .toEqual([{ rules: ['ZZ-1', 'ZZ-3', 'ZZ-4'], contract: 'x', cells: ['`a`', ''], answered: true }]);
    const head = '| Rule | What it asks | Cases, or why it is not graded |\n|---|---|---|\n';
    for (const [cell, answered] of [['', false], ['-', false], ['`a`', true], ['Not graded: a person looks', true]] as const) {
      expect(rowsOf('x', `${head}| ZZ-1 | one | ${cell} |`).map((row) => row.answered), cell).toEqual([answered]);
    }
  });

  it('refuse an unclosed rule instead of reading partial text', () => {
    expect(() => rulesOf('x', '<li id="zz-1"><strong>ZZ-1 Open.</strong>'))
      .toThrow('x ZZ-1: unclosed rule list item');
    expect(() => rulesOf('x', '<li id="zz-1"><strong>ZZ-1 Open.</strong><ul><li>Nested.</li></ul>'))
      .toThrow('x ZZ-1: unclosed rule list item');
  });

  it.each([
    ['record-table', 'RV-6'], ['record-table', 'RV-18'], ['record-table', 'RS-1'],
    ['disclosure', 'DC-8'], ['status-line', 'LS-10'],
  ])('notice edits after the first nested item in %s %s', (page, rule) => {
    const html = readFileSync(join(blockPages, `${page}.njk`), 'utf8');
    const start = html.indexOf(`<li id="${rule.toLowerCase()}"`);
    expect(start).toBeGreaterThanOrEqual(0);
    const firstClose = html.indexOf('</li>', start);
    expect(firstClose).toBeGreaterThan(start);
    const at = firstClose + '</li>'.length;
    const edited = `${html.slice(0, at)} Changed clause. ${html.slice(at)}`;
    const original = rulesOf(page, html).find((one) => one.rule === rule)!.text;
    const changed = rulesOf(page, edited).find((one) => one.rule === rule)!.text;
    expect(changed).toContain('Changed clause.');
    expect(changed).not.toBe(original);
  });

  it('have a row for every numbered rule', () => {
    expect(rules.length).toBeGreaterThan(400);
    expect(rules.filter((one) => !rowsFor(one).length).map((one) => `${one.page} ${one.rule}`), 'rules without a row in a contract').toEqual([]);
  });

  it('say which page a rule is on where two pages have its number', () => {
    const shared = rules.filter((one) => standsOn(one.rule).length > 1);
    expect(shared.filter((one) => !OWN[one.page]).map((one) => `${one.page} ${one.rule}`)).toEqual([]);
    expect(new Set(shared.map((one) => `${one.rule} ${OWN[one.page]}`)).size).toBe(shared.length);
  });

  it('name no rule that is not there, and give each a case or a reason', () => {
    expect([...new Set(rows.flatMap((row) => row.rules))].filter((rule) => !standsOn(rule).length)).toEqual([]);
    expect(rows.filter((row) => !row.answered).map((row) => `${row.contract} ${row.rules.join(' ')}`)).toEqual([]);
  });

  it('name only cases that are there', async () => {
    const ids = await cases();
    const others = otherNames();
    const named = rows.flatMap((row) => namedIn(row.cells).map((name) => [name, `${row.contract} ${row.rules.join(' ')}: ${name}`] as const));
    expect(named.length).toBeGreaterThan(4000);
    const known = new Map([...new Set(named.map(([name]) => name))].map((name) => [name, others.has(name) || isCase(name, ids)]));
    expect(named.filter(([name]) => !known.get(name)).map(([, where]) => where)).toEqual([]);
  });

  it('tell a case from a name that no suite has', () => {
    const ids = ['list/rows/a-first', 'list/rows/a-first-one'];
    expect(['a-first', 'rows/a-first', 'rows/*', 'list/rows/a-first-one'].map((name) => isCase(name, ids))).toEqual([true, true, true, true]);
    expect(['first', 'a-firs', 'other/a-first', 'rows/b-*'].map((name) => isCase(name, ids))).toEqual([false, false, false, false]);
    expect(namedIn(['`a-first` and `rows/*`', '`value` `data-mark` `RV-1` `a b`'])).toEqual(['a-first', 'rows/*']);
  });

  it('are looked at again when the text of a rule changes', async () => {
    const texts = Object.fromEntries(rules.map(({ rule, page, text }) => [`${page} ${rule}`, createHash('sha256').update(text).digest('hex').slice(0, 12)] as const)
      .sort(([a], [b]) => (a < b ? -1 : 1)));
    await expect(`${JSON.stringify(texts, null, 2)}\n`, 'A rule has another text. See whether its row in the contract, and its cases, still fit; then run this test with -u.')
      .toMatchFileSnapshot('./rule-texts.json');
  });
});
