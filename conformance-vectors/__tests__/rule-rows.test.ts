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

/** `asides` are the places in `cells` of the columns that don't list cases. */
type Row = { rules: string[]; contract: string; cells: string[]; answered: boolean; asides?: number[] };
/** Heads of the columns that don't list cases. Any other column does. */
const ASIDE_HEADS = ['Not graded', 'Why', 'What it asks', 'Faulty sample', 'Keys it breaks'];
/** The rows of the tables from rule to case. `RC-2 to RC-4` stands for three rules. */
const rowsOf = (contract: string, text: string): Row[] => text.split('\n').flatMap((line, at, all) => {
  if (!/^\|.*\|\s*$/.test(line)) return [];
  const [first = '', ...cells] = line.split('|').slice(1, -1).map((cell) => cell.trim());
  // The heads of this table. What a rule asks is no answer to it: a case or a reason stands in another column.
  let top = at;
  while (all[top - 1]?.startsWith('|')) top -= 1;
  const cutOff = (line: number) => /\b[A-Z]{2}-\d/.test(all[line]!.split('|')[1]!);
  // A blank line can cut a table off its heads: they stand above it, with nothing but blank lines between.
  while (cutOff(top)) {
    let above = top - 1;
    while (above >= 0 && all[above]!.trim() === '') above -= 1;
    if (!all[above]?.startsWith('|')) break;
    while (all[above - 1]?.startsWith('|')) above -= 1;
    top = above;
  }
  const heads = all[top]!.split('|').slice(2, -1).map((cell) => cell.trim());
  const answered = cells.some((cell, i) => heads[i] !== 'What it asks' && /[a-z]/i.test(cell));
  const rules = [...first.matchAll(/\b([A-Z]{2})-(\d+)(?: to \1-(\d+))?/g)]
    .flatMap(([range, code, from, to]) => {
      const length = Number(to ?? from) - Number(from) + 1;
      // No page has a hundred rules of one kind: a slip of the pen isn't spelled out.
      if (!(length >= 1 && length <= 100)) throw new Error(`${contract}: ${range} is no run of rules`);
      return Array.from({ length }, (_, i) => `${code}-${Number(from) + i}`);
    });
  // Where no heads are found, so that a rule's row stands first: its first cell then lists cases.
  const names = cutOff(top) ? ['Cases', ...cells.slice(1).map(() => 'Not graded')] : heads;
  const asides = cells.flatMap((_, i) => (ASIDE_HEADS.includes(names[i] ?? '') ? [i] : []));
  return rules.length ? [{ rules, contract, cells, answered, ...(asides.length ? { asides } : {}) }] : [];
});

const rules = pages.flatMap((folder) => readdirSync(folder).filter((name) => name.endsWith('.njk') && statSync(join(folder, name)).isFile())
  .flatMap((name) => rulesOf(name.slice(0, -4), readFileSync(join(folder, name), 'utf8'))));
const rows = readdirSync(contracts).filter((name) => name.endsWith('-harness-contract.md'))
  .flatMap((name) => rowsOf(name.replace('-harness-contract.md', ''), readFileSync(join(contracts, name), 'utf8')));

/** The pages that have a rule of this number. */
const standsOn = (rule: string) => rules.filter((one) => one.rule === rule).map((one) => one.page);
const rowsFor = ({ rule, page }: { rule: string; page: string }) => rows
  .filter((row) => row.rules.includes(rule) && (standsOn(rule).length === 1 || row.contract === OWN[page]));

/** The cases of every suite, by source file. */
const cases = async () => new Map(await Promise.all(readdirSync(contracts).filter((name) => name.endsWith('.vectors.ts'))
  .map(async (name) => [name.replace('.vectors.ts', ''), new Set(Object.values(await import(join(contracts, name)) as Record<string, { vectors?: { id: string }[] } | undefined>)
    .flatMap((suite) => (Array.isArray(suite?.vectors) ? suite.vectors.map((one) => one.id) : [])))] as const)));

const SUITES: Record<string, readonly string[]> = {
  'plain-parts': ['badge', 'card', 'progress', 'meter', 'disclosure', 'button'],
};
/** Non-case words used in each contract's rule rows. Never exempt a case name here. */
const OTHER_NAMES: Record<string, readonly string[]> = {
  'app-shell': ['config'],
  autocomplete: ['type', 'note', 'group', 'change', 'status'],
  breadcrumb: ['label', 'items'],
  checkbox: ['value', 'required', 'disabled', 'change', 'input'],
  'color-key': ['warnings', 'warned'],
  'copy-button': ['value', 'no-field', 'from', 'en', 'de'],
  'data-state': ['1e2', '0x10', 'full'],
  'detail-panel': ['shown', 'form', 'b', 'text'],
  dialog: ['label', 'open', 'dialog-opened'],
  drawer: ['end', 'bottom', 'field-with-the-focus-stays-above-the-keyboard', 'nothing-lies-under-what-the-device-covers', 'dialog-closed'],
  'file-field': ['capture', 'error'],
  'input-family': ['input', 'disabled', 'type', 'email', 'max', 'help', 'min', 'hidden', 'options', 'placeholder', 'validity', 'value', 'required', 'rows', 'max-rows'],
  menu: ['toggle', 'open'],
  notification: ['label', 'stack-limit', 'clear'],
  pagination: ['total', 'page-size', 'page', 'label', 'last', 'needed'],
  'picture-pair': ['data-held-back'],
  'plain-parts': ['data-missing', 'missing', 'label', 'aria-label', 'http', 'disabled', 'data-piece', 'open', 'shown', 'toggle', 'name', 'valuetext', 'label-hidden', 'limit'],
  popover: ['narrow-below'],
  'press-area': ['offers', 'size', 'probe', 'fixed', 'sticky'],
  'radio-group': ['hidden', 'options', 'required', 'value'],
  'record-chart': ['label', 'caption-hidden', 'mark', 'mark-label', 'parts', 'data-series', 'data-record', 'tones', 'line', 'keys'],
  'record-heat': ['caption', 'empty'],
  'record-lanes': ['to', 'lanes', 'hidden-count', 'empty'],
  'record-list': ['label', 'empty', 'more', 'record-more', 'notes', 'note', 'action-refused', 'action-href', 'text-names-another-address', 'action-of', 'end', 'link', 'link-refused', 'href', 'false', 'state', 'over', 'as-of', 'full', 'value', 'forecast'],
  'record-plan': ['to', 'needs', 'earliest', 'empty', 'record'],
  'record-range': ['min', 'max', 'now'],
  'record-series': ['label', 'unit', 'from', 'to', 'until', 'from-lowest', 'domain-max', 'silence', 'stepped', 'empty', 'none'],
  'record-story': ['at', 'until', 'ongoing', 'heading-level'],
  'record-strip': ['summary', 'data-piece', 'duration', 'empty', 'records', 'cell'],
  'record-table': ['duration', 'records', 'caption', 'format', 'empty-hidden', 'empty', 'date-time', 'status'],
  'record-treemap': ['table-hidden', 'duration', 'records'],
  'record-trend': ['min', 'max', 'max-readings'],
  'relative-time': ['full'],
  'sectioned-nav': ['label', 'id', 'sections', 'aria-controls', 'told', 'current', 'href'],
  'status-line': ['keep-room', 'wait'],
  stepper: ['progression', 'data-step-off'],
  tooltip: ['for', 'end'],
  'view-switcher': ['label', 'needed', 'open'],
};
/** A case's id or the end of it. One `*` may stand at the end, after `/` or `-`, for any rest. */
const NAME = /^[a-z0-9]+(?:[-/][a-z0-9]+)*(?:[-/]\*)?$/;
const ticked = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((found) => found[1]!);
/** The case names in the cells of a row. */
const namedIn = (cells: string[]) => cells.flatMap(ticked).filter((name) => NAME.test(name));
const isCase =(name: string, ids: Iterable<string>) => {
  const end = new RegExp(`(^|/)${name.replaceAll('*', '.*')}$`);
  for (const id of ids) if (end.test(id)) return true;
  return false;
};
const idsFor = (contract: string, suites: ReadonlyMap<string, ReadonlySet<string>>) =>
  (SUITES[contract] ?? [contract]).flatMap((suite) => {
    const ids = suites.get(suite);
    if (!ids) throw new Error(`${contract}: missing suite ${suite}`);
    return [...ids];
  });
const unknownNames = (row: Row, suites: ReadonlyMap<string, ReadonlySet<string>>) => {
  const ids = idsFor(row.contract, suites);
  // In a column that lists cases, a name of no known form is an error too, and is never passed over.
  return row.cells.flatMap((cell, at) => ticked(cell).filter((name) => (NAME.test(name)
    ? !isCase(name, ids) && !OTHER_NAMES[row.contract]?.includes(name)
    : !row.asides?.includes(at))));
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
    for (const range of ['ZZ-1 to ZZ-999999999', 'ZZ-4 to ZZ-3']) expect(() => rowsOf('x', `| ${range} | \`a\` |`)).toThrow('is no run of rules');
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
    const suites = await cases();
    expect(rows.flatMap((row) => namedIn(row.cells)).length).toBeGreaterThan(4000);
    expect(rows.flatMap((row) => unknownNames(row, suites).map((name) => `${row.contract} ${row.rules.join(' ')}: ${name}`))).toEqual([]);
  });

  it('refuse a name that exists only in another suite', async () => {
    const suites = await cases();
    const row = rows.find((one) => one.contract === 'breadcrumb' && one.rules.includes('BC-3'))!;
    expect(unknownNames(row, suites)).toEqual([]);
    expect(suites.get('breadcrumb')!.delete('breadcrumb/trail/a-script-address-is-refused')).toBe(true);
    expect(unknownNames(row, suites)).toContain('a-script-address-is-refused');
  });

  it('refuse a name in a case column that fits no form', async () => {
    const suites = await cases();
    const row = rows.find((one) => one.contract === 'breadcrumb' && one.rules.includes('BC-3'))!;
    for (const name of ['a-script_address-is-refused', 'A-script', 'trail/*********z', 'trail/**', 'trail/*/a', 'a*']) {
      const cells = row.cells.map((cell) => cell.replace('`a-script-address-is-refused`', `\`${name}\``));
      expect(unknownNames({ ...row, cells }, suites), name).toContain(name);
    }
  });

  it('ask the form of a name only in the columns that list cases', () => {
    const suites = new Map([['x', new Set(['x/a'])]]);
    const unknownIn = (table: string) => rowsOf('x', table).flatMap((row) => unknownNames(row, suites));
    expect(unknownIn('| Rule | Cases | Not graded |\n|---|---|---|\n| ZZ-1 | `a` `b_c` | `Enter` |')).toEqual(['b_c']);
    // Cut off from its heads: the first row of the rest still lists cases in its first cell only.
    expect(unknownIn('| ZZ-1 | `a` `b_c` | `Enter` |\n| ZZ-2 | `a` | `End` |')).toEqual(['b_c']);
    // Cut off by a blank line, with the cases in the third column: the heads above still hold.
    const cut = '| Rule | What it asks | Cases |\n|---|---|---|\n| ZZ-1 | one | `a` |\n\n| ZZ-2 | `Enter` it | `b_c` |\n| ZZ-3 | words | |';
    expect(unknownIn(cut)).toEqual(['b_c']);
    expect(rowsOf('x', cut).map((row) => row.answered)).toEqual([true, true, false]);
  });

  it('refuse a data- case name that no longer exists', async () => {
    const suites = await cases();
    const ids = suites.get('record-list')!;
    const row = rows.find((one) => one.contract === 'record-list' && one.rules.includes('RL-11') && one.cells.some((cell) => cell.includes('`data-address-is-no-link`')))!;
    expect(unknownNames(row, suites)).toEqual([]);
    expect(ids.delete('record-list/row/data-address-is-no-link')).toBe(true);
    expect(unknownNames(row, suites)).toContain('data-address-is-no-link');
  });

  it('exempt only explicit non-case names of the row contract', async () => {
    const suites = await cases();
    for (const [contract, names] of Object.entries(OTHER_NAMES)) {
      expect(names.filter((name) => isCase(name, idsFor(contract, suites))), contract).toEqual([]);
    }
    const row = { contract: 'breadcrumb', rules: ['BC-1'], answered: true, cells: ['`label` `aria-label` `data-record` `config`'] };
    expect(unknownNames(row, suites)).toEqual(['aria-label', 'data-record', 'config']);
  });

  it.each([
    ['input-family', 'label-hidden'], ['input-family', 'no-steps'], ['code-view', 'no-copy'],
  ])('refuse a removed %s case even when %s is a block setting', async (contract, name) => {
    const suites = await cases();
    const row = rows.find((one) => one.contract === contract && namedIn(one.cells).includes(name))!;
    expect(unknownNames(row, suites)).toEqual([]);
    const ids = suites.get(contract)!;
    const removed = [...ids].filter((id) => isCase(name, [id]));
    expect(removed.length).toBeGreaterThan(0);
    removed.forEach((id) => ids.delete(id));
    expect(unknownNames(row, suites)).toContain(name);
  });

  it.each(['single', 'aria-example'])('refuse a removed %s case name', (name) => {
    const row = { contract: 'example', rules: ['XX-1'], answered: true, cells: [`\`${name}\``] };
    expect(unknownNames(row, new Map([['example', new Set([`example/${name}`])]]))).toEqual([]);
    expect(unknownNames(row, new Map([['example', new Set()]]))).toEqual([name]);
  });

  it('refuse missing suite evidence, including a suite of plain parts', async () => {
    const suites = await cases();
    expect(() => idsFor('missing', suites)).toThrow('missing: missing suite missing');
    suites.delete('card');
    expect(() => idsFor('plain-parts', suites)).toThrow('plain-parts: missing suite card');
  });

  it('look up plain parts only in its own suites, including the button appendix', async () => {
    const suites = await cases();
    expect(idsFor('plain-parts', suites)).toEqual(['badge', 'card', 'progress', 'meter', 'disclosure', 'button'].flatMap((suite) => [...suites.get(suite)!]));
    const row = { contract: 'plain-parts', rules: ['BT-1'], answered: true, cells: ['`button/*` `a-script-address-is-refused`'] };
    expect(unknownNames(row, suites)).toEqual(['a-script-address-is-refused']);
  });

  it('tell a case from a name that no suite has', () => {
    const ids = ['list/rows/a-first', 'list/rows/a-first-one'];
    expect(['a-first', 'rows/a-first', 'rows/*', 'list/rows/a-first-one'].map((name) => isCase(name, ids))).toEqual([true, true, true, true]);
    expect(['first', 'a-firs', 'other/a-first', 'rows/b-*'].map((name) => isCase(name, ids))).toEqual([false, false, false, false]);
    expect(namedIn(['`a-first` and `rows/*`', '`value` `data-mark` `aria-hidden` `RV-1` `a b`'])).toEqual(['a-first', 'rows/*', 'value', 'data-mark', 'aria-hidden']);
  });

  it('are looked at again when the text of a rule changes', async () => {
    const texts = Object.fromEntries(rules.map(({ rule, page, text }) => [`${page} ${rule}`, createHash('sha256').update(text).digest('hex').slice(0, 12)] as const)
      .sort(([a], [b]) => (a < b ? -1 : 1)));
    await expect(`${JSON.stringify(texts, null, 2)}\n`, 'A rule has another text. See whether its row in the contract, and its cases, still fit; then run this test with -u.')
      .toMatchFileSnapshot('./rule-texts.json');
  });
});
