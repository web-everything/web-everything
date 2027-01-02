/**
 * Behavioral conformance vectors for contexts (CX-1 to CX-10).
 * Page data, steps and keys: `contexts-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/contexts';

/** A box of the page: a name, and what stands in it. A path is a context's name and members; `item` is a row's item. */
type Box = {
  box: string;
  text?: string;
  attribute?: { name: string; path: string };
  when?: { path: string; boxes: Box[] };
  list?: { path: string; key?: string; row: Box[] };
  field?: true;
  shadow?: 'open' | 'closed';
  mark?: true | 'text';
  boxes?: Box[];
};
type Context = { id: string; name: string; at: string; value: Record<string, unknown>; loadedWhenAsked?: true };
type Given = { context: string; value: Record<string, unknown> };

const page = (...boxes: Box[]): Box => ({ box: 'page', boxes });
const box = (name: string, rest: Omit<Box, 'box'> = {}): Box => ({ box: name, ...rest });
const words = (name: string, path = 'note.text', rest: Omit<Box, 'box' | 'text'> = {}): Box => box(name, { text: path, ...rest });
const tag = (name: string, path = 'note.text', rest: Omit<Box, 'box' | 'attribute'> = {}): Box => (
  box(name, { attribute: { name: 'title', path }, ...rest }));
const link = box('go', { attribute: { name: 'href', path: 'note.link' }, mark: true });
const context = (id: string, name: string, at: string, value: Record<string, unknown>): Context => ({ id, name, at, value });
const note = (value: Record<string, unknown> = { text: 'Old' }, at = 'page', id = 'n') => context(id, 'note', at, value);

const render = (tree: Box, contexts: Context[]): ConformanceStep => ({ do: 'render', page: tree, contexts });
const give = (id: string, value: Record<string, unknown>): Given => ({ context: id, value });
const assign = (...values: Given[]): ConformanceStep => ({ do: 'assign', values });
const assignThenWait = (...values: Given[]): ConformanceStep => ({ do: 'assign', values, until: 'wait' });
const set = (id: string, member: string, value: unknown): ConformanceStep => ({ do: 'set', context: id, member, value });
const setNow = (id: string, member: string, value: unknown): ConformanceStep => (
  { do: 'set', context: id, member, value, until: 'nothing' });
const setThenWait = (id: string, member: string, value: unknown): ConformanceStep => (
  { do: 'set', context: id, member, value, until: 'wait' });
const changeInside = (id: string, member: string, value: unknown): ConformanceStep => (
  { do: 'change-inside', context: id, member, value });
const move = (from: string, to: string): ConformanceStep => ({ do: 'move', box: from, to });
const attach = (added: Context): ConformanceStep => ({ do: 'attach', ...added });
const detach = (id: string): ConformanceStep => ({ do: 'detach', context: id });
const takeOut = (name: string): ConformanceStep => ({ do: 'take-out', box: name });
const focus = (name: string): ConformanceStep => ({ do: 'focus', box: name });
const type = (name: string, what: string): ConformanceStep => ({ do: 'type', box: name, words: what });
const subscribe = (
  id: string, from: string, path = 'note.text', rest: { as?: string; whenTold?: { stop: string } } = {},
): ConformanceStep => ({ do: 'subscribe', id, from, path, ...rest });
const subscribeOne = (
  id: string, to: string, rest: { as?: string; whenTold?: { stop: string } } = {},
): ConformanceStep => ({ do: 'subscribe-one', id, context: to, member: 'text', ...rest });
const select = (name: string): ConformanceStep => ({ do: 'select', box: name });
const stop = (id: string): ConformanceStep => ({ do: 'stop', id });
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });
const assignNow = (...values: Given[]): ConformanceStep => ({ do: 'assign', values, until: 'nothing' });
const ask = (name: string, ...from: string[]): ConformanceStep => ({ do: 'ask', name, from });

const one = (rule: string, id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `contexts/${rule}/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

/** The four readers that a page draws, all of the context `note`. */
const inside = box('inner');
const readers = () => page(
  words('words'),
  tag('tag'),
  box('gate', { when: { path: 'note.open', boxes: [inside] } }),
  box('rows', { list: { path: 'note.rows', key: 'id', row: [words('title', 'item.title')] } }),
);
const first = { text: 'Old', open: false, rows: [{ id: 'a', title: 'One' }] };
const next = [{ id: 'a', title: 'One' }, { id: 'b', title: 'Two' }];
const start = (tree: Box = readers(), value: Record<string, unknown> = first) => render(tree, [note(value)]);

/** A page with a context further out and one nearer. */
const nested = (far: Record<string, unknown>, near: Record<string, unknown>) => render(
  page(words('far'), box('near', { boxes: [words('words')] })),
  [note(far, 'page', 'f'), note(near, 'near', 'n')],
);

/** Two providers side by side, and a card that reads from the one it is in. */
const sides = () => render(
  page(box('left', { boxes: [box('card', { boxes: [words('words'), tag('tag')] })] }), box('right')),
  [note({ text: 'Left' }, 'left', 'l'), note({ text: 'Right' }, 'right', 'r')],
);
/** A reader under a box that has no context yet. */
const between = () => render(
  page(box('mid', { boxes: [words('words')] })),
  [note({ text: 'Outer' }, 'page', 'o')],
);
const under = () => render(
  page(box('mid', { boxes: [words('words')] })),
  [note({ text: 'Outer' }, 'page', 'o'), note({ text: 'Inner' }, 'mid', 'i')],
);
const alone = (tree: Box, value: Record<string, unknown>) => render(
  page(box('mid', { boxes: [tree] })), [note(value, 'mid', 'i')]);

const pair = [{ id: 'a', title: 'One' }, { id: 'b', title: 'Two' }];
const row = [words('title', 'item.title', { mark: true }), box('pen', { field: true, mark: true })];
const keyed = () => render(page(box('rows', { list: { path: 'note.rows', key: 'id', row } })), [note({ rows: pair })]);
const placed = () => render(page(box('rows', { list: { path: 'note.rows', row } })), [note({ rows: pair })]);
const rows = (...items: { id: string; title: string }[]) => assign(give('n', { rows: items }));
const a = { id: 'a', title: 'One' };
const b = { id: 'b', title: 'Two' };

/** Readers that keep their state, beside a field that no context draws. */
const kept = () => render(
  page(words('words', 'note.text', { mark: 'text' }), tag('tag', 'note.tag', { mark: true }), box('pen', { field: true, mark: true })),
  [note({ text: 'Old', tag: 'Tip', count: 1 })],
);

/** A row, a condition and a box, each with a text of a second context that a script can also subscribe to. */
const leaving = (kind: 'row' | 'condition' | 'box') => {
  const cell = words('cell', 'note.text', { mark: true });
  const holder = kind === 'row' ? box('holder', { list: { path: 'view.rows', key: 'id', row: [cell] } })
    : kind === 'condition' ? box('holder', { when: { path: 'view.open', boxes: [cell] } })
      : box('holder', { boxes: [cell] });
  return render(page(holder), [note(), context('v', 'view', 'page', { open: true, rows: [{ id: 'a' }] })]);
};

const subscribed = () => render(page(words('words')), [note()]);
const link1 = 'https://example.com/a';
const link2 = 'https://example.com/b';
const repeatedScriptAddress = ' Ja\tVa\tSc\nRi\nP\rt\r:void(0)';
const address = (value: string) => render(page(link), [note({ link: value })]);
const asking = () => render(
  page(box('near', { boxes: [box('here')] })),
  [note({ text: 'Far' }, 'page', 'f'), note({ text: 'Near' }, 'near', 'n')],
);

export const contextsSuite: ConformanceVectorSuite = {
  standard: 'contexts',
  contract,
  vectors: [
    // CX-1 Nearest provider.
    one('cx-1', 'the-nearer-of-two', [nested({ text: 'Far' }, { text: 'Near' })], { seen: { far: 'Far', words: 'Near' } }),
    one('cx-1', 'a-provider-on-the-readers-own-box', [
      render(page(words('far'), words('words')), [note({ text: 'Far' }, 'page', 'f'), note({ text: 'Near' }, 'words', 'n')]),
    ], { seen: { far: 'Far', words: 'Near' } }),
    one('cx-1', 'another-name-does-not-hide', [
      render(page(box('near', { boxes: [words('words')] })), [note({ text: 'Far' }), context('t', 'tone', 'near', { text: 'Tone' })]),
    ], { seen: { words: 'Far' } }),
    one('cx-1', 'out-of-an-open-shadow-root', [
      render(page(box('host', { shadow: 'open', boxes: [words('words')] })), [note({ text: 'Far' })]),
    ], { seen: { words: 'Far' } }),
    one('cx-1', 'out-of-a-closed-shadow-root', [
      render(page(box('host', { shadow: 'closed', boxes: [words('words')] })), [note({ text: 'Far' })]),
    ], { seen: { words: 'Far' } }),
    one('cx-1', 'a-member-the-near-one-lacks-is-not-taken-from-the-far-one', [
      nested({ text: 'Far' }, { text: 'Near' }), read('seen'), assign(give('n', { other: 'x' })),
    ], {
      readings: [{ seen: { far: 'Far', words: 'Near' } }], seen: { far: 'Far', words: '' } }),

    // CX-2 A new value tells.
    one('cx-2', 'assign-reaches-a-text', [start(), read('seen'), assign(give('n', { ...first, text: 'New' }))], {
      readings: [{ seen: { words: 'Old', 'title@1': 'One' } }],
      seen: { words: 'New', 'title@1': 'One' },
    }),
    one('cx-2', 'assign-reaches-an-attribute', [start(), read('attributes'), assign(give('n', { ...first, text: 'New' }))], {
      readings: [{ attributes: { tag: 'Old' } }],
      attributes: { tag: 'New' },
    }),
    one('cx-2', 'assign-reaches-a-condition', [start(), read('there'), assign(give('n', { ...first, open: true }))], {
      readings: [{ there: ['page', 'words', 'tag', 'gate', 'rows', 'title@1'] }],
      there: ['page', 'words', 'tag', 'gate', 'inner', 'rows', 'title@1'],
    }),
    one('cx-2', 'assign-reaches-a-list', [start(), read('seen'), assign(give('n', { ...first, rows: next }))], {
      readings: [{ seen: { words: 'Old', 'title@1': 'One' } }],
      seen: { words: 'Old', 'title@1': 'One', 'title@2': 'Two' },
    }),
    one('cx-2', 'assign-reaches-a-script', [start(), read('seen'), subscribe('s', 'words'), assign(give('n', { ...first, text: 'New' }))], {
      readings: [{ seen: { words: 'Old', 'title@1': 'One' } }],
      calls: { s: ['New'] },
    }),
    one('cx-2', 'set-reaches-a-text', [start(), read('seen'), set('n', 'text', 'New')], {
      readings: [{ seen: { words: 'Old', 'title@1': 'One' } }], seen: { words: 'New', 'title@1': 'One' } }),
    one('cx-2', 'set-reaches-an-attribute', [start(), read('attributes'), set('n', 'text', 'New')], {
      readings: [{ attributes: { tag: 'Old' } }], attributes: { tag: 'New' } }),
    one('cx-2', 'set-reaches-a-condition', [start(), read('there'), set('n', 'open', true)], {
      readings: [{ there: ['page', 'words', 'tag', 'gate', 'rows', 'title@1'] }],
      there: ['page', 'words', 'tag', 'gate', 'inner', 'rows', 'title@1'],
    }),
    one('cx-2', 'set-reaches-a-list', [start(), read('seen'), set('n', 'rows', next)], {
      readings: [{ seen: { words: 'Old', 'title@1': 'One' } }],
      seen: { words: 'Old', 'title@1': 'One', 'title@2': 'Two' },
    }),
    one('cx-2', 'set-reaches-a-script', [start(), read('seen'), subscribe('s', 'words'), set('n', 'text', 'New')], {
      readings: [{ seen: { words: 'Old', 'title@1': 'One' } }], calls: { s: ['New'] } }),
    one('cx-2', 'a-change-inside-shows-nothing', [start(), read('seen'), subscribe('s', 'words'), changeInside('n', 'text', 'Inside')], {
      readings: [{ seen: { words: 'Old', 'title@1': 'One' } }],
      seen: { words: 'Old', 'title@1': 'One' }, attributes: { tag: 'Old' }, calls: { s: [] },
    }),
    one('cx-2', 'the-next-assignment-shows-what-was-changed-inside', [
      start(), read('seen'), changeInside('n', 'text', 'Inside'), assign(give('n', { ...first, text: 'Inside' })),
    ], {
      readings: [{ seen: { words: 'Old', 'title@1': 'One' } }], seen: { words: 'Inside', 'title@1': 'One' }, attributes: { tag: 'Inside' } }),

    // CX-3 One redraw.
    one('cx-3', 'three-values-in-one-go', [
      render(page(words('words', 'note.text', { mark: true })), [note()]), read('seen'), subscribe('s', 'words'),
      assignThenWait(give('n', { text: 'One' }), give('n', { text: 'Two' }), give('n', { text: 'Three' })),
    ], {
      readings: [{ seen: { words: 'Old' } }], seen: { words: 'Three' }, writes: { words: 1 }, calls: { s: ['One', 'Two', 'Three'] } }),
    one('cx-3', 'two-contexts-in-one-go', [
      render(page(words('words'), words('mood', 'tone.text')), [note(), context('t', 'tone', 'page', { text: 'Calm' })]), read('seen'),
      assignThenWait(give('n', { text: 'New' }), give('t', { text: 'Loud' })),
    ], {
      readings: [{ seen: { words: 'Old', mood: 'Calm' } }], seen: { words: 'New', mood: 'Loud' } }),

    one('cx-3', 'a-script-is-told-at-once', [
      subscribed(), subscribe('s', 'words'), assignNow(give('n', { text: 'New' })),
    ], { calls: { s: ['New'] } }),
    one('cx-3', 'a-script-is-told-at-once-of-a-set', [
      subscribed(), subscribe('s', 'words'), subscribeOne('t', 'n'), setNow('n', 'text', 'First'), read('calls'), set('n', 'text', 'Second'),
    ], { readings: [{ calls: { s: ['First'], t: ['First'] } }], calls: { s: ['First', 'Second'], t: ['First', 'Second'] } }),

    one('cx-3', 'two-sets-in-one-go', [
      render(page(words('words', 'note.text', { mark: true })), [note()]), read('seen'), subscribe('s', 'words'),
      setNow('n', 'text', 'One'), setThenWait('n', 'text', 'Two'),
    ], { readings: [{ seen: { words: 'Old' } }], seen: { words: 'Two' }, writes: { words: 1 }, calls: { s: ['One', 'Two'] } }),

    // CX-4 Only what changed.
    one('cx-4', 'a-new-object-with-the-same-members-writes-nothing', [
      kept(), read('seen', 'attributes'), focus('pen'), type('pen', 'mine'), subscribe('s', 'words', 'note.count'), assign(give('n', { text: 'Old', tag: 'Tip', count: 2 })),
    ], {
      readings: [{ seen: { words: 'Old' }, attributes: { tag: 'Tip' } }],
      writes: { words: 0, tag: 0, pen: 0 }, same: { words: 'words', tag: 'tag', pen: 'pen' }, focus: 'pen', typed: { pen: 'mine' }, calls: { s: [2] },
    }),
    one('cx-4', 'only-the-text-that-changed-is-written', [
      kept(), read('seen', 'attributes'), assign(give('n', { text: 'New', tag: 'Tip', count: 1 })),
    ], {
      readings: [{ seen: { words: 'Old' }, attributes: { tag: 'Tip' } }], seen: { words: 'New' }, attributes: { tag: 'Tip' }, writes: { words: 1, tag: 0, pen: 0 } }),
    one('cx-4', 'only-the-attribute-that-changed-is-written', [
      kept(), read('seen', 'attributes'), assign(give('n', { text: 'Old', tag: 'Hint', count: 1 })),
    ], {
      readings: [{ seen: { words: 'Old' }, attributes: { tag: 'Tip' } }], seen: { words: 'Old' }, attributes: { tag: 'Hint' }, writes: { words: 0, tag: 1, pen: 0 } }),
    one('cx-4', 'a-condition-that-stays-true-keeps-what-it-holds', [
      render(page(box('gate', { when: { path: 'note.open', boxes: [box('pen', { field: true, mark: true })] } })), [note({ open: true, count: 1 })]), read('there'),
      focus('pen'), type('pen', 'mine'), subscribe('s', 'gate', 'note.count'), assign(give('n', { open: true, count: 2 })),
    ], {
      readings: [{ there: ['page', 'gate', 'pen'] }], same: { pen: 'pen' }, focus: 'pen', typed: { pen: 'mine' }, calls: { s: [2] } }),
    one('cx-4', 'a-selection-stays', [
      kept(), select('words'), read('selected'), assign(give('n', { text: 'Old', tag: 'Hint', count: 2 })),
    ], { readings: [{ selected: 'Old' }], selected: 'Old', attributes: { tag: 'Hint' } }),

    // CX-5 Rows.
    one('cx-5', 'the-same-key-with-a-new-item', [
      keyed(), read('seen'), focus('pen@1'), type('pen@1', 'x'), rows({ id: 'a', title: 'Uno' }, b),
    ], {
      readings: [{ seen: { 'title@1': 'One', 'title@2': 'Two' } }],
      seen: { 'title@1': 'Uno', 'title@2': 'Two' },
      same: { 'title@1': 'title@1', 'pen@1': 'pen@1', 'title@2': 'title@2', 'pen@2': 'pen@2' },
      writes: { 'title@1': 1, 'pen@1': 0, 'title@2': 0, 'pen@2': 0 }, focus: 'pen@1', typed: { 'pen@1': 'x', 'pen@2': '' },
    }),
    one('cx-5', 'moved-and-new-at-once', [
      keyed(), read('seen'), focus('pen@1'), type('pen@1', 'x'), rows(b, { id: 'a', title: 'Uno' }),
    ], {
      readings: [{ seen: { 'title@1': 'One', 'title@2': 'Two' } }],
      seen: { 'title@1': 'Two', 'title@2': 'Uno' },
      same: { 'title@1': 'title@2', 'pen@1': 'pen@2', 'title@2': 'title@1', 'pen@2': 'pen@1' },
      focus: 'pen@2', typed: { 'pen@1': '', 'pen@2': 'x' },
    }),
    one('cx-5', 'a-new-key-is-a-new-row', [
      keyed(), read('seen'), type('pen@1', 'x'), rows({ id: 'c', title: 'Three' }, b),
    ], {
      readings: [{ seen: { 'title@1': 'One', 'title@2': 'Two' } }],
      seen: { 'title@1': 'Three', 'title@2': 'Two' },
      same: { 'title@1': null, 'pen@1': null, 'title@2': 'title@2', 'pen@2': 'pen@2' }, typed: { 'pen@1': '', 'pen@2': '' },
    }),
    one('cx-5', 'an-added-key-adds-a-row', [keyed(), read('seen'), type('pen@2', 'y'), rows(a, b, { id: 'c', title: 'Three' })], {
      readings: [{ seen: { 'title@1': 'One', 'title@2': 'Two' } }],
      seen: { 'title@1': 'One', 'title@2': 'Two', 'title@3': 'Three' },
      same: { 'title@1': 'title@1', 'pen@1': 'pen@1', 'title@2': 'title@2', 'pen@2': 'pen@2' },
      typed: { 'pen@1': '', 'pen@2': 'y', 'pen@3': '' },
    }),
    one('cx-5', 'a-key-that-is-gone-takes-its-row', [keyed(), read('seen'), focus('pen@2'), type('pen@2', 'y'), rows(b)], {
      readings: [{ seen: { 'title@1': 'One', 'title@2': 'Two' } }],
      there: ['page', 'rows', 'title@1', 'pen@1'], seen: { 'title@1': 'Two' },
      same: { 'title@1': null, 'pen@1': null, 'title@2': 'title@1', 'pen@2': 'pen@1' }, focus: 'pen@1', typed: { 'pen@1': 'y' },
    }),
    one('cx-5', 'the-key-is-the-member-that-the-list-names', [
      render(page(box('rows', { list: { path: 'note.rows', key: 'code', row } })), [note({ rows: [{ id: '1', code: 'a', title: 'One' }, { id: '2', code: 'b', title: 'Two' }] })]),
      focus('pen@1'), type('pen@1', 'x'), assign(give('n', { rows: [{ id: '1', code: 'b', title: 'Two' }, { id: '2', code: 'a', title: 'One' }] })),
    ], {
      seen: { 'title@1': 'Two', 'title@2': 'One' },
      same: { 'title@1': 'title@2', 'pen@1': 'pen@2', 'title@2': 'title@1', 'pen@2': 'pen@1' },
      focus: 'pen@2', typed: { 'pen@1': '', 'pen@2': 'x' },
    }),
    one('cx-5', 'with-no-key-a-row-belongs-to-its-place', [placed(), read('seen'), focus('pen@1'), type('pen@1', 'x'), rows(b, a)], {
      readings: [{ seen: { 'title@1': 'One', 'title@2': 'Two' } }],
      seen: { 'title@1': 'Two', 'title@2': 'One' },
      same: { 'title@1': 'title@1', 'pen@1': 'pen@1', 'title@2': 'title@2', 'pen@2': 'pen@2' },
      focus: 'pen@1', typed: { 'pen@1': 'x', 'pen@2': '' },
    }),
    one('cx-5', 'with-no-key-the-last-place-goes', [placed(), read('seen'), type('pen@1', 'x'), rows(b)], {
      readings: [{ seen: { 'title@1': 'One', 'title@2': 'Two' } }],
      there: ['page', 'rows', 'title@1', 'pen@1'], seen: { 'title@1': 'Two' },
      same: { 'title@1': 'title@1', 'pen@1': 'pen@1', 'title@2': null, 'pen@2': null }, typed: { 'pen@1': 'x' },
    }),

    // CX-6 The page moves.
    one('cx-6', 'moved-under-another-provider', [sides(), read('seen', 'attributes'), move('card', 'right')], {
      readings: [{ seen: { words: 'Left' }, attributes: { tag: 'Left' } }],
      seen: { words: 'Right' }, attributes: { tag: 'Right' },
    }),
    one('cx-6', 'after-a-move-the-one-before-reaches-nobody', [
      sides(), read('seen', 'attributes'), subscribe('s', 'words'), move('card', 'right'), assign(give('l', { text: 'Late' })),
    ], {
      readings: [{ seen: { words: 'Left' }, attributes: { tag: 'Left' } }], seen: { words: 'Right' }, attributes: { tag: 'Right' }, calls: { s: [] } }),
    one('cx-6', 'after-a-move-the-new-one-reaches-the-reader', [
      sides(), read('seen', 'attributes'), subscribe('s', 'words'), move('card', 'right'), assign(give('r', { text: 'Next' })),
    ], {
      readings: [{ seen: { words: 'Left' }, attributes: { tag: 'Left' } }], seen: { words: 'Next' }, attributes: { tag: 'Next' }, calls: { s: ['Next'] } }),
    one('cx-6', 'a-provider-put-between', [between(), read('seen'), attach(note({ text: 'Inner' }, 'mid', 'i'))], {
      readings: [{ seen: { words: 'Outer' } }], seen: { words: 'Inner' } }),
    one('cx-6', 'after-one-was-put-between-the-outer-one-reaches-nobody', [
      between(), read('seen'), subscribe('s', 'words'), attach(note({ text: 'Inner' }, 'mid', 'i')), assign(give('o', { text: 'Late' })),
    ], {
      readings: [{ seen: { words: 'Outer' } }], seen: { words: 'Inner' }, calls: { s: [] } }),
    one('cx-6', 'after-one-was-put-between-it-reaches-the-reader', [
      between(), subscribe('s', 'words'), attach(note({ text: 'Inner' }, 'mid', 'i')), assign(give('i', { text: 'Next' })),
    ], { seen: { words: 'Next' }, calls: { s: ['Next'] } }),
    one('cx-6', 'a-provider-replaced-on-the-same-box', [under(), read('seen'), attach(note({ text: 'Fresh' }, 'mid', 'j'))], {
      readings: [{ seen: { words: 'Inner' } }],
      seen: { words: 'Fresh' },
    }),
    one('cx-6', 'the-replaced-one-reaches-nobody', [
      under(), read('seen'), subscribe('s', 'words'), attach(note({ text: 'Fresh' }, 'mid', 'j')), assign(give('i', { text: 'Late' })),
    ], {
      readings: [{ seen: { words: 'Inner' } }], seen: { words: 'Fresh' }, calls: { s: [] } }),
    one('cx-6', 'after-a-replacement-the-new-one-reaches-the-reader', [
      under(), subscribe('s', 'words'), attach(note({ text: 'Fresh' }, 'mid', 'j')), assign(give('j', { text: 'Next' })),
    ], { seen: { words: 'Next' }, calls: { s: ['Next'] } }),
    one('cx-6', 'taken-away-with-one-further-out', [under(), read('seen'), detach('i')], {
      readings: [{ seen: { words: 'Inner' } }], seen: { words: 'Outer' } }),
    one('cx-6', 'the-one-taken-away-reaches-nobody', [
      under(), read('seen'), subscribe('s', 'words'), detach('i'), assign(give('i', { text: 'Late' })),
    ], {
      readings: [{ seen: { words: 'Inner' } }], seen: { words: 'Outer' }, calls: { s: [] } }),
    one('cx-6', 'after-one-was-taken-away-the-outer-one-reaches-the-reader', [
      under(), subscribe('s', 'words'), detach('i'), assign(give('o', { text: 'Next' })),
    ], { seen: { words: 'Next' }, calls: { s: ['Next'] } }),
    one('cx-6', 'none-left-empties-a-text', [alone(words('words'), { text: 'Old' }), read('seen'), detach('i')], {
      readings: [{ seen: { words: 'Old' } }], seen: { words: '' } }),
    one('cx-6', 'none-left-empties-an-attribute', [alone(tag('tag'), { text: 'Old' }), read('attributes'), detach('i')], {
      readings: [{ attributes: { tag: 'Old' } }], attributes: { tag: null } }),
    one('cx-6', 'none-left-makes-a-condition-false', [
      alone(box('gate', { when: { path: 'note.open', boxes: [inside] } }), { open: true }), read('there'), detach('i'),
    ], {
      readings: [{ there: ['page', 'mid', 'gate', 'inner'] }], there: ['page', 'mid', 'gate'] }),
    one('cx-6', 'none-left-takes-the-rows', [
      alone(box('rows', { list: { path: 'note.rows', key: 'id', row: [words('title', 'item.title')] } }), { rows: pair }), read('there'),
      detach('i'),
    ], {
      readings: [{ there: ['page', 'mid', 'rows', 'title@1', 'title@2'] }], there: ['page', 'mid', 'rows'] }),
    one('cx-6', 'with-none-left-the-old-one-reaches-nobody', [
      alone(words('words'), { text: 'Old' }), read('seen'), subscribe('s', 'words'), detach('i'), assign(give('i', { text: 'Late' })),
    ], {
      readings: [{ seen: { words: 'Old' } }], seen: { words: '' }, calls: { s: [] } }),
    one('cx-6', 'a-subscriber-of-one-context-stays-with-it', [
      sides(), subscribeOne('s', 'l'), subscribe('t', 'words'), move('card', 'right'),
      assign(give('l', { text: 'First' })), assign(give('r', { text: 'Second' })),
    ], { calls: { s: ['First'], t: ['Second'] } }),

    one('cx-6', 'a-provider-that-comes-after-none-was-left', [
      alone(box('both', { boxes: [words('words'), tag('tag')] }), { text: 'Old' }), read('seen', 'attributes'),
      subscribe('s', 'words'), detach('i'), read('seen', 'attributes'),
      attach(note({ text: 'Back' }, 'mid', 'k')), read('seen', 'attributes'), assign(give('k', { text: 'Next' })),
    ], {
      readings: [
        { seen: { words: 'Old' }, attributes: { tag: 'Old' } },
        { seen: { words: '' }, attributes: { tag: null } },
        { seen: { words: 'Back' }, attributes: { tag: 'Back' } },
      ],
      seen: { words: 'Next' }, attributes: { tag: 'Next' }, calls: { s: ['Next'] },
    }),

    // CX-7 Paths.
    one('cx-7', 'a-member-called-value', [
      render(page(words('words', 'note.value')), [note({ value: 'Five', text: 'Other' })]),
    ], { seen: { words: 'Five' } }),
    one('cx-7', 'a-member-further-down', [
      render(page(words('words', 'note.who.name')), [note({ who: { name: 'Harbour-3' } })]), read('seen'),
      assign(give('n', { who: { name: 'Harbour-4' } })), read('seen'), assign(give('n', { who: {} })),
    ], {
      readings: [{ seen: { words: 'Harbour-3' } }, { seen: { words: 'Harbour-4' } }], seen: { words: '' },
      told: 0, dataTold: false,
    }),
    one('cx-7', 'a-missing-member-shows-nothing', [
      render(page(words('words', 'note.title'), tag('tag', 'note.title'), words('here', 'note.other')),
        [note({ title: 'Harbour-9', other: 'Harbour-7' })]), read('seen', 'attributes'),
      assign(give('n', { other: 'Harbour-8' })),
    ], {
      readings: [{ seen: { words: 'Harbour-9', here: 'Harbour-7' }, attributes: { tag: 'Harbour-9' } }],
      seen: { words: '', here: 'Harbour-8' }, attributes: { tag: null }, dataTold: false }),
    one('cx-7', 'a-missing-member-is-told-once', [
      render(page(words('words', 'note.title'), tag('tag', 'note.title'), words('again', 'note.title'), words('here', 'note.other')), [
        note({ other: 'Harbour-7' }),
      ]),
      assign(give('n', { other: 'Harbour-8' })),
    ], { seen: { words: '', again: '', here: 'Harbour-8' }, told: 1, dataTold: false }),
    one('cx-7', 'a-missing-deeper-member-is-not-told', [
      render(page(words('words', 'note.who.name'), words('here', 'note.other')), [note({ who: {}, other: 'Harbour-7' })]),
      assign(give('n', { who: {}, other: 'Harbour-8' })),
    ], { seen: { words: '', here: 'Harbour-8' }, told: 0, dataTold: false }),

    // CX-8 A value is text.
    one('cx-8', 'markup-is-text', [
      render(page(words('words'), tag('tag')), [note()]), read('seen'), assign(give('n', { text: '<b>Bold</b>' })),
    ], {
      readings: [{ seen: { words: 'Old' } }], seen: { words: '<b>Bold</b>' }, attributes: { tag: '<b>Bold</b>' }, there: ['page', 'words', 'tag'] }),
    one('cx-8', 'markup-is-text-on-first-drawing', [
      render(page(words('words'), tag('tag'), box('rows', {
        list: { path: 'note.rows', row: [words('title', 'item.title'), tag('tip', 'item.title')] },
      })), [note({ text: '<b>Bold</b>', rows: [{ title: '<i>Row</i>' }] })]),
    ], {
      seen: { words: '<b>Bold</b>', 'title@1': '<i>Row</i>' },
      attributes: { tag: '<b>Bold</b>', 'tip@1': '<i>Row</i>' },
      there: ['page', 'words', 'tag', 'rows', 'title@1', 'tip@1'],
    }),
    ...(['keyed-row', 'positional-row', 'condition'] as const).map((kind) => {
      const inRow = kind !== 'condition';
      const tree = inRow
        ? box('holder', { list: { path: 'note.rows', ...(kind === 'keyed-row' ? { key: 'id' } : {}),
          row: [words('text', 'item.text')] } })
        : box('holder', { when: { path: 'note.open', boxes: [words('text')] } });
      const value = (text: string, open = true) => inRow
        ? { rows: open ? [{ id: 'a', text }] : [] }
        : { text, open };
      const name = inRow ? 'text@1' : 'text';
      return one('cx-8', `markup-stays-text-in-a-${kind}`, [
        render(page(tree), [note(value('<b>First</b>'))]), read('seen'),
        assign(give('n', value('<i>Next</i>'))), read('seen'),
        assign(give('n', value('', false))), read('seen'),
        assign(give('n', value('<u>Again</u>'))),
      ], {
        readings: [{ seen: { [name]: '<b>First</b>' } }, { seen: { [name]: '<i>Next</i>' } }, { seen: {} }],
        seen: { [name]: '<u>Again</u>' },
      });
    }),
    one('cx-8', 'a-script-address-is-refused-on-first-drawing', [address('javascript:alert(1)')], {
      attributes: { go: null },
    }),
    one('cx-8', 'a-script-address-in-a-row-is-refused', [
      render(page(box('rows', {
        list: { path: 'note.rows', key: 'id', row: [box('go', { attribute: { name: 'href', path: 'item.link' } })] },
      })), [note({ rows: [{ id: 'a', link: 'javascript:alert(1)' }] })]),
      read('attributes'), assign(give('n', { rows: [{ id: 'a', link: link1 }] })), read('attributes'),
      assign(give('n', { rows: [{ id: 'a', link: 'javascript:alert(1)' }] })),
    ], {
      readings: [{ attributes: { 'go@1': null } }, { attributes: { 'go@1': link1 } }],
      attributes: { 'go@1': null },
    }),
    one('cx-8', 'a-script-address-is-refused', [address(link1), read('attributes'), assign(give('n', { link: 'javascript:alert(1)' }))], {
      readings: [{ attributes: { go: link1 } }],
      attributes: { go: null },
    }),
    one('cx-8', 'a-script-address-written-another-way-is-refused', [
      address(link1), read('attributes'), assign(give('n', { link: ' JavaScript:alert(1)' })),
    ], {
      readings: [{ attributes: { go: link1 } }], attributes: { go: null } }),
    ...([
      ['tab', 'java\tscript:alert(1)'],
      ['newline', 'java\nscript:alert(1)'],
      ['carriage-return', 'java\rscript:alert(1)'],
      ['leading-control-character', '\u001fjavascript:alert(1)'],
      ['mixed-control-characters', 'Ja\tVa\nScRi\rPt:void(0)'],
    ] as const).map(([spelling, value]) => one('cx-8', `a-script-address-with-${spelling}-is-refused`, [
      address(value), read('attributes'), assign(give('n', { link: link1 })), read('attributes'),
      assign(give('n', { link: value })),
    ], {
      readings: [{ attributes: { go: null } }, { attributes: { go: link1 } }], attributes: { go: null },
    })),
    one('cx-8', 'a-script-address-with-repeated-characters-is-refused', [
      render(page(link, box('rows', {
        list: { path: 'note.rows', row: [box('row-link', { attribute: { name: 'href', path: 'item.link' } })] },
      })), [note({ link: repeatedScriptAddress, rows: [{ link: repeatedScriptAddress }] })]),
      read('attributes'),
      assign(give('n', { link: link1, rows: [{ link: link1 }] })), read('attributes'),
      assign(give('n', { link: repeatedScriptAddress, rows: [{ link: repeatedScriptAddress }] })),
    ], {
      readings: [{ attributes: { go: null, 'row-link@1': null } }, { attributes: { go: link1, 'row-link@1': link1 } }],
      attributes: { go: null, 'row-link@1': null },
    }),
    one('cx-8', 'a-script-address-in-a-condition-is-refused', [
      render(page(box('gate', { when: { path: 'note.open', boxes: [link] } })),
        [note({ open: true, link: repeatedScriptAddress })]), read('attributes'),
      assign(give('n', { open: true, link: link1 })), read('attributes'),
      assign(give('n', { open: true, link: repeatedScriptAddress })), read('attributes'),
      assign(give('n', { open: false, link: repeatedScriptAddress })), read('attributes'),
      assign(give('n', { open: true, link: repeatedScriptAddress })),
    ], {
      readings: [{ attributes: { go: null } }, { attributes: { go: link1 } },
        { attributes: { go: null } }, { attributes: {} }],
      attributes: { go: null },
    }),
    ...([
      ['data', 'data:text/html,hello', ' DaTa:text/html,hello'],
      ['vbscript', 'vbscript:msgbox(1)', 'vb\tScript:msgbox(1)'],
      ['unlisted', 'sample-app:open', 'Sample-App:open'],
    ] as const).map(([scheme, plain, disguised]) => one('cx-8', `an-address-with-the-scheme-${scheme}-is-refused`, [
      address(plain), read('attributes'), assign(give('n', { link: link1 })), read('attributes'), assign(give('n', { link: disguised })),
    ], { readings: [{ attributes: { go: null } }, { attributes: { go: link1 } }], attributes: { go: null } })),
    one('cx-8', 'what-set-gives-is-text-too', [
      render(page(words('words'), tag('tag'), link), [note({ text: 'Old', link: link1 })]), read('attributes'),
      set('n', 'text', '<b>Bold</b>'), set('n', 'link', 'javascript:alert(1)'),
    ], {
      readings: [{ attributes: { tag: 'Old', go: link1 } }],
      seen: { words: '<b>Bold</b>' }, attributes: { tag: '<b>Bold</b>', go: null }, there: ['page', 'words', 'tag', 'go'],
    }),
    one('cx-8', 'a-good-address-passes', [address(link1), read('attributes'), assign(give('n', { link: link2 }))], {
      readings: [{ attributes: { go: link1 } }], attributes: { go: link2 } }),

    // CX-9 Letting go.
    one('cx-9', 'a-row-that-went-hears-no-more', [
      leaving('row'), read('there'), subscribe('s', 'cell@1'), assign(give('n', { text: 'First' })),
      assign(give('v', { open: true, rows: [] })), assign(give('n', { text: 'Second' })),
    ], {
      readings: [{ there: ['page', 'holder', 'cell@1'] }], there: ['page', 'holder'], calls: { s: ['First'] }, writes: { 'cell@1': 1 } }),
    one('cx-9', 'a-condition-that-went-hears-no-more', [
      leaving('condition'), read('there'), subscribe('s', 'cell'), assign(give('n', { text: 'First' })),
      assign(give('v', { open: false, rows: [] })), assign(give('n', { text: 'Second' })),
    ], {
      readings: [{ there: ['page', 'holder', 'cell'] }], there: ['page', 'holder'], calls: { s: ['First'] }, writes: { cell: 1 } }),
    one('cx-9', 'a-box-taken-out-hears-no-more', [
      leaving('box'), read('there'), subscribe('s', 'cell'), assign(give('n', { text: 'First' })), takeOut('cell'),
      assign(give('n', { text: 'Second' })),
    ], {
      readings: [{ there: ['page', 'holder', 'cell'] }], there: ['page', 'holder'], calls: { s: ['First'] }, writes: { cell: 1 } }),
    one('cx-9', 'stop-ends-the-calls-of-that-one-only', [
      subscribed(), subscribe('s', 'words'), subscribe('t', 'words'), assign(give('n', { text: 'First' })), stop('s'),
      assign(give('n', { text: 'Second' })),
    ], { calls: { s: ['First'], t: ['First', 'Second'] } }),
    one('cx-9', 'a-subscriber-of-one-context-stops', [
      subscribed(), subscribeOne('s', 'n'), subscribeOne('t', 'n'), assign(give('n', { text: 'First' })), stop('s'),
      assign(give('n', { text: 'Second' })),
    ], { calls: { s: ['First'], t: ['First', 'Second'] } }),
    one('cx-9', 'one-that-stops-itself-while-told', [
      subscribed(), subscribe('s', 'words', 'note.text', { whenTold: { stop: 's' } }),
      assign(give('n', { text: 'First' }), give('n', { text: 'Second' }), give('n', { text: 'Third' })),
    ], { calls: { s: ['First'] } }),
    one('cx-9', 'one-that-stops-another-while-told', [
      subscribed(), subscribe('s', 'words', 'note.text', { as: 'either', whenTold: { stop: 'u' } }),
      subscribe('u', 'words', 'note.text', { as: 'either', whenTold: { stop: 's' } }), subscribe('t', 'words'),
      assign(give('n', { text: 'First' })),
    ], { calls: { either: ['First'], t: ['First'] } }),

    one('cx-9', 'a-subscriber-of-one-context-stops-another-while-told', [
      subscribed(), subscribeOne('s', 'n', { as: 'either', whenTold: { stop: 'u' } }),
      subscribeOne('u', 'n', { as: 'either', whenTold: { stop: 's' } }), subscribeOne('t', 'n'),
      assign(give('n', { text: 'First' })),
    ], { calls: { either: ['First'], t: ['First'] } }),

    // CX-10 Asking from a script.
    one('cx-10', 'a-script-gets-the-nearest', [asking(), ask('note', 'here')], { asked: [{ by: 'near' }] }),
    one('cx-10', 'two-places-each-get-their-own', [sides(), ask('note', 'card'), ask('note', 'right')], {
      asked: [{ by: 'left' }, { by: 'right' }],
    }),
    one('cx-10', 'two-places-ask-at-once-for-two-that-load', [
      render(page(box('left'), box('right')), [
        { ...note({ text: 'Left' }, 'left', 'l'), loadedWhenAsked: true },
        { ...note({ text: 'Right' }, 'right', 'r'), loadedWhenAsked: true },
      ]), ask('note', 'left', 'right'),
    ], { asked: [{ by: 'left' }, { by: 'right' }], loads: 2 }),
    one('cx-10', 'asked-from-inside-a-closed-shadow-root', [
      render(page(box('host', { shadow: 'closed', boxes: [box('here')] })), [note()]), ask('note', 'here'),
    ], { asked: [{ by: 'page' }] }),
    one('cx-10', 'loaded-once-for-two-that-ask', [
      render(page(box('left'), box('right')), [{ ...note(), loadedWhenAsked: true }]), ask('note', 'left', 'right'),
    ], { asked: [{ by: 'page' }, { by: 'page' }], loads: 1 }),
    one('cx-10', 'asked-again-once-it-is-loaded', [
      render(page(box('left'), box('right')), [{ ...note(), loadedWhenAsked: true }]), ask('note', 'left'), ask('note', 'right'),
    ], { asked: [{ by: 'page' }, { by: 'page' }], loads: 1 }),
    one('cx-10', 'nobody-has-it', [asking(), ask('theme', 'here')], { asked: [{ failed: 'theme' }] }),
  ],
};
