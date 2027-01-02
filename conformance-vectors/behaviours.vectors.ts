/**
 * Behavioral conformance vectors for behaviours: objects that a registry makes for attributes (BH-1 to BH-11).
 * Page data, behaviours, steps and keys: `behaviours-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVector, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/behaviours';

/** An element of the page: its name, its attributes in order, and what is inside it. */
type Element = { element: string; attributes?: [string, string][]; children?: Element[] };
/** One thing a behaviour does while it is called. */
type Act = { throws: true } | { set: [string, string] } | { remove: string } | { takeOut: true };
type Behaviour = Partial<Record<'construction' | 'changed-first' | 'changed-later' | 'connected' | 'disconnected', Act[]>>;

const node = (element: string, attributes: [string, string][] = [], children: Element[] = []): Element => (
  { element, attributes, children });

const page = (behaviours: Record<string, Behaviour>, children: Element[], away: Element[] = []): ConformanceStep => (
  { do: 'page', page: node('page', [], children), away, behaviours });
const define = (name: string, as: string): ConformanceStep => ({ do: 'define', name, as, given: 'class' });
const loader = (name: string, as: string): ConformanceStep => ({ do: 'define', name, as, given: 'loader' });
const answer = (name: string, outcome: 'class' | 'failure'): ConformanceStep => ({ do: 'answer', name, with: outcome });
const answerSoon = (name: string): ConformanceStep => ({ do: 'answer', name, with: 'class', ends: 'next-task' });
const wait: ConformanceStep = { do: 'wait' };
const insert = (element: string, into = 'page'): ConformanceStep => ({ do: 'insert', element, into });
const takeOut = (element: string): ConformanceStep => ({ do: 'take-out', element });
const putBack = (element: string, into = 'page'): ConformanceStep => ({ do: 'put-back', element, into });
const move = (element: string, into: string): ConformanceStep => ({ do: 'move', element, into });
const moveBefore = (element: string, into: string): ConformanceStep => ({ do: 'move-before', element, into });
const set = (element: string, name: string, value: string): ConformanceStep => (
  { do: 'set-attribute', element, name, value });
const drop = (element: string, name: string): ConformanceStep => ({ do: 'remove-attribute', element, name });
const go = (...steps: ConformanceStep[]): ConformanceStep => ({ do: 'go', steps });

/** What an object reads of itself in a call: element, name, value. */
const at = (element: string, name: string, value: string) => [element, name, value];
const changed = (before: string | null, after: string, reads: string[]) => ['changed', before, after, reads];
const connected = (reads: string[]) => ['connected', reads];
const disconnected = (reads: string[] | null) => ['disconnected', reads];
/** The two calls that start a behaviour. */
const start = (element: string, name: string, value: string) => [
  changed(null, value, at(element, name, value)), connected(at(element, name, value))];

const vector = (id: string, steps: ConformanceStep[], expected: Record<string, unknown>): ConformanceVector => {
  const keys = Object.keys(expected);
  // Every key is a map or a list, so it is compared by what it holds.
  const matchers = Object.fromEntries(keys.map((key) => [key, 'deep-equal' as const]));
  return { id: `behaviours/${id}`, contract, steps, expect: { ...expected, matchers }, observeVia: keys };
};

const A = { A: {} };
const AB = { A: {}, B: {} };
/** One element with the made-up attribute `x-a`, and its class. */
const one = (value = '1') => [page(A, [node('e1', [['x-a', value]])]), define('x-a', 'A'), wait];
const moved = (how: ConformanceStep) => [
  page(A, [node('e1', [['x-a', '1']]), node('box')]), define('x-a', 'A'), wait, how, wait, go(set('e1', 'x-a', '2')), wait];
const afterMove = {
  state: { 'A@e1/1': ['connected', true] }, made: { A: 1 }, kept: { 'A@e1/1': true },
  net: { 'A@e1/1': ['1', '2', true] },
};

/** A thrower beside a neighbour, and one more neighbour on the next element; then everything happens once. */
const throwsIn = (callback: keyof Behaviour, times: number) => vector(
  `bh-9/${callback === 'changed-first' ? 'the-first-value-call' : callback === 'changed-later' ? 'a-later-value-call' : callback}-throws`,
  [page({ T: { [callback]: [{ throws: true }] }, N: {} }, [], [
    node('box', [], [node('e1', [['x-t', '1'], ['x-n', '2']]), node('e2', [['x-n', '4']])])]),
  define('x-t', 'T'), define('x-n', 'N'), wait, insert('box'), wait, set('e1', 'x-t', '9'), wait,
  takeOut('e1'), wait, putBack('e1', 'box'), wait, go(set('e2', 'x-n', '5')), wait],
  {
    reported: { T: times },
    calls: {
      'T@e1/1': [...start('e1', 'x-t', '1'), changed('1', '9', at('e1', 'x-t', '9')),
        disconnected(at('e1', 'x-t', '9')), connected(at('e1', 'x-t', '9'))],
      'N@e1/1': [...start('e1', 'x-n', '2'), disconnected(at('e1', 'x-n', '2')), connected(at('e1', 'x-n', '2'))],
      'N@e2/1': [...start('e2', 'x-n', '4'), changed('4', '5', at('e2', 'x-n', '5'))],
    },
  });

export const behavioursSuite: ConformanceVectorSuite = {
  standard: 'behaviours',
  contract,
  vectors: [
    vector('bh-1/one-object-over-several-changes',
      [...one(), set('e1', 'x-a', '2'), wait, set('e1', 'x-a', '3'), wait],
      {
        made: { A: 1 },
        calls: { 'A@e1/1': [...start('e1', 'x-a', '1'), changed('1', '2', at('e1', 'x-a', '2')), changed('2', '3', at('e1', 'x-a', '3'))] },
      }),
    vector('bh-1/two-names-on-one-element',
      [page(AB, [node('e1', [['x-a', '1'], ['x-b', '2']])]), define('x-a', 'A'), wait, define('x-b', 'B'), wait],
      { made: { A: 1, B: 1 }, calls: { 'A@e1/1': start('e1', 'x-a', '1'), 'B@e1/1': start('e1', 'x-b', '2') } }),
    vector('bh-1/the-same-name-on-two-elements',
      [page(A, [node('e1', [['x-a', '1']]), node('e2', [['x-a', '2']])]), define('x-a', 'A'), wait],
      { made: { A: 2 }, calls: { 'A@e1/1': start('e1', 'x-a', '1'), 'A@e2/1': start('e2', 'x-a', '2') } }),

    vector('bh-2/element-first', one(), { made: { A: 1 }, calls: { 'A@e1/1': start('e1', 'x-a', '1') } }),
    vector('bh-2/definition-first',
      [page(A, [], [node('e1', [['x-a', '1']])]), define('x-a', 'A'), wait, insert('e1'), wait],
      { made: { A: 1 }, calls: { 'A@e1/1': start('e1', 'x-a', '1') } }),
    vector('bh-2/an-element-with-children-comes-later',
      [page(A, [], [node('e1', [['x-a', '1']], [node('mid', [], [node('e2', [['x-a', '2']])])])]),
        define('x-a', 'A'), wait, insert('e1'), wait],
      { made: { A: 2 }, calls: { 'A@e1/1': start('e1', 'x-a', '1'), 'A@e2/1': start('e2', 'x-a', '2') } }),
    vector('bh-2/an-attribute-set-later',
      [page(A, [node('e1')]), define('x-a', 'A'), wait, set('e1', 'x-a', '1'), wait],
      { made: { A: 1 }, calls: { 'A@e1/1': start('e1', 'x-a', '1') } }),
    vector('bh-2/deep-in-a-page-that-was-there',
      [page(A, [node('outer', [], [node('inner', [], [node('e1', [['x-a', '1']])])])]), wait, define('x-a', 'A'), wait],
      { made: { A: 1 }, calls: { 'A@e1/1': start('e1', 'x-a', '1') } }),

    vector('bh-3/while-disconnected', [...one(), takeOut('e1'), wait],
      { calls: { 'A@e1/1': [...start('e1', 'x-a', '1'), disconnected(at('e1', 'x-a', '1'))] } }),

    vector('bh-4/in-out-in-and-out-again',
      [...one(), takeOut('e1'), wait, putBack('e1'), wait, takeOut('e1'), wait],
      {
        calls: { 'A@e1/1': [...start('e1', 'x-a', '1'), disconnected(at('e1', 'x-a', '1')),
          connected(at('e1', 'x-a', '1')), disconnected(at('e1', 'x-a', '1'))] },
      }),
    vector('bh-4/out-and-back-in-one-go',
      [...one(), go(takeOut('e1'), putBack('e1')), wait, go(set('e1', 'x-a', '2')), wait],
      { state: { 'A@e1/1': ['connected', true] }, made: { A: 1 }, net: { 'A@e1/1': ['1', '2', true] } }),
    vector('bh-4/an-element-that-never-comes-into-the-page',
      [page(A, [node('e1', [['x-a', '1']])], [node('e2', [['x-a', '2']])]), define('x-a', 'A'), wait,
        set('e2', 'x-a', '3'), wait],
      { comings: { 'A@e1/1': ['connected'] } }),

    vector('bh-4/a-container-out-and-back',
      [page(AB, [node('box', [['x-b', '2']], [node('mid', [], [node('e1', [['x-a', '1']])])])]),
        define('x-a', 'A'), define('x-b', 'B'), wait, takeOut('box'), wait, putBack('box'), wait, set('e1', 'x-a', '3'), wait],
      {
        made: { A: 1, B: 1 }, kept: { 'A@e1/1': true, 'B@box/1': true },
        calls: {
          'A@e1/1': [...start('e1', 'x-a', '1'), disconnected(at('e1', 'x-a', '1')),
            connected(at('e1', 'x-a', '1')), changed('1', '3', at('e1', 'x-a', '3'))],
          'B@box/1': [...start('box', 'x-b', '2'), disconnected(at('box', 'x-b', '2')), connected(at('box', 'x-b', '2'))],
        },
      }),

    vector('bh-5/kept-after-out-and-in',
      [...one(), takeOut('e1'), wait, putBack('e1'), wait, set('e1', 'x-a', '2'), wait],
      {
        made: { A: 1 }, kept: { 'A@e1/1': true },
        calls: { 'A@e1/1': [...start('e1', 'x-a', '1'), disconnected(at('e1', 'x-a', '1')),
          connected(at('e1', 'x-a', '1')), changed('1', '2', at('e1', 'x-a', '2'))] },
      }),
    vector('bh-5/kept-after-a-move', moved(move('e1', 'box')), afterMove),
    vector('bh-5/kept-after-move-before', moved(moveBefore('e1', 'box')), afterMove),
    vector('bh-5/removed-and-set-again', [...one(), drop('e1', 'x-a'), wait, set('e1', 'x-a', '2'), wait],
      {
        made: { A: 2 },
        calls: { 'A@e1/1': [...start('e1', 'x-a', '1'), disconnected(null)], 'A@e1/2': start('e1', 'x-a', '2') },
      }),

    vector('bh-5/removed-and-set-again-in-one-go', [...one(), go(drop('e1', 'x-a'), set('e1', 'x-a', '2')), wait],
      {
        made: { A: 2 },
        calls: { 'A@e1/1': [...start('e1', 'x-a', '1'), disconnected(null)], 'A@e1/2': start('e1', 'x-a', '2') },
      }),

    vector('bh-6/a-change-tells-old-and-new', [...one(), set('e1', 'x-a', '2'), wait],
      { calls: { 'A@e1/1': [...start('e1', 'x-a', '1'), changed('1', '2', at('e1', 'x-a', '2'))] } }),
    vector('bh-6/several-changes-in-one-go', [...one(), go(set('e1', 'x-a', '2'), set('e1', 'x-a', '3')), wait],
      { made: { A: 1 }, net: { 'A@e1/1': ['1', '3', true] } }),
    vector('bh-6/changed-while-away',
      [...one(), takeOut('e1'), wait, set('e1', 'x-a', '2'), wait, putBack('e1'), wait],
      {
        calls: { 'A@e1/1': [...start('e1', 'x-a', '1'), disconnected(at('e1', 'x-a', '1')),
          changed('1', '2', at('e1', 'x-a', '2')), connected(at('e1', 'x-a', '2'))] },
      }),
    vector('bh-6/two-changes-while-away-in-one-go',
      [...one(), takeOut('e1'), wait, go(set('e1', 'x-a', '2'), set('e1', 'x-a', '3')), wait, putBack('e1'), wait],
      { state: { 'A@e1/1': ['connected', true] }, net: { 'A@e1/1': ['1', '3', true] }, toldAtReturn: { 'A@e1/1': '3' } }),
    vector('bh-6/an-empty-value-is-a-value', [...one(''), set('e1', 'x-a', 'b'), wait, set('e1', 'x-a', ''), wait],
      {
        calls: { 'A@e1/1': [...start('e1', 'x-a', ''), changed('', 'b', at('e1', 'x-a', 'b')),
          changed('b', '', at('e1', 'x-a', ''))] },
      }),

    vector('bh-7/removed-then-silence',
      [page(AB, [node('e1', [['x-a', '1'], ['x-b', '2']])]), define('x-a', 'A'), define('x-b', 'B'), wait,
        drop('e1', 'x-a'), wait, set('e1', 'x-b', '3'), wait, takeOut('e1'), wait, putBack('e1'), wait],
      {
        calls: {
          'A@e1/1': [...start('e1', 'x-a', '1'), disconnected(null)],
          'B@e1/1': [...start('e1', 'x-b', '2'), changed('2', '3', at('e1', 'x-b', '3')),
            disconnected(at('e1', 'x-b', '3')), connected(at('e1', 'x-b', '3'))],
        },
      }),
    vector('bh-7/removed-while-away',
      [page(AB, [node('e1', [['x-a', '1'], ['x-b', '2']])]), define('x-a', 'A'), define('x-b', 'B'), wait,
        takeOut('e1'), wait, drop('e1', 'x-a'), wait, putBack('e1'), wait],
      {
        made: { A: 1, B: 1 },
        calls: {
          'A@e1/1': [...start('e1', 'x-a', '1'), disconnected(at('e1', 'x-a', '1'))],
          'B@e1/1': [...start('e1', 'x-b', '2'), disconnected(at('e1', 'x-b', '2')), connected(at('e1', 'x-b', '2'))],
        },
      }),

    vector('bh-8/a-removal-after-one-wait', [...one(), drop('e1', 'x-a'), wait],
      { calls: { 'A@e1/1': [...start('e1', 'x-a', '1'), disconnected(null)] } }),

    vector('bh-9/a-constructor-throws-on-the-first-pass',
      [page({ T: { construction: [{ throws: true }] }, N: {} },
        [node('e1', [['x-t', '1'], ['x-n', '2']]), node('e2', [['x-t', '3'], ['x-n', '4']])]),
      define('x-t', 'T'), wait, define('x-n', 'N'), wait],
      {
        made: { T: 2, N: 2 }, reported: { T: 2 },
        calls: { 'N@e1/1': start('e1', 'x-n', '2'), 'N@e2/1': start('e2', 'x-n', '4') },
      }),
    vector('bh-9/a-constructor-that-threw-is-not-tried-again',
      [page({ T: { construction: [{ throws: true }] }, N: {} }, [node('e1', [['x-t', '1'], ['x-n', '2']])]),
        define('x-t', 'T'), define('x-n', 'N'), wait, takeOut('e1'), wait, putBack('e1'), wait,
        set('e1', 'x-t', '5'), wait],
      {
        made: { T: 1, N: 1 }, reported: { T: 1 },
        calls: { 'N@e1/1': [...start('e1', 'x-n', '2'), disconnected(at('e1', 'x-n', '2')), connected(at('e1', 'x-n', '2'))] },
      }),
    vector('bh-9/a-constructor-throws-in-an-element-that-comes',
      [page({ T: { construction: [{ throws: true }] }, N: {} }, [], [
        node('box', [], [node('e1', [['x-t', '1'], ['x-n', '2']]), node('e2', [['x-n', '4']])])]),
      define('x-t', 'T'), define('x-n', 'N'), wait, insert('box'), wait],
      {
        made: { T: 1, N: 2 }, reported: { T: 1 },
        calls: { 'N@e1/1': start('e1', 'x-n', '2'), 'N@e2/1': start('e2', 'x-n', '4') },
      }),
    throwsIn('changed-first', 1),
    throwsIn('changed-later', 1),
    throwsIn('connected', 2),
    throwsIn('disconnected', 1),
    vector('bh-9/disconnected-throws-at-a-removal',
      [page({ T: { disconnected: [{ throws: true }] }, N: {} }, [node('e1', [['x-t', '1'], ['x-n', '2']])]),
        define('x-t', 'T'), define('x-n', 'N'), wait, drop('e1', 'x-t'), wait, set('e1', 'x-n', '3'), wait],
      {
        reported: { T: 1 },
        calls: {
          'T@e1/1': [...start('e1', 'x-t', '1'), disconnected(null)],
          'N@e1/1': [...start('e1', 'x-n', '2'), changed('2', '3', at('e1', 'x-n', '3'))],
        },
      }),
    vector('bh-9/removes-its-own-attribute',
      [page({ R: { connected: [{ remove: 'x-r' }] }, N: {} }, [], [
        node('box', [], [node('e1', [['x-r', '1'], ['x-n', '2']]), node('e2', [['x-n', '4']])])]),
      define('x-r', 'R'), define('x-n', 'N'), wait, insert('box'), wait, wait],
      {
        made: { R: 1, N: 2 },
        calls: {
          'R@e1/1': [...start('e1', 'x-r', '1'), disconnected(null)],
          'N@e1/1': start('e1', 'x-n', '2'), 'N@e2/1': start('e2', 'x-n', '4'),
        },
      }),
    vector('bh-9/adds-another-attribute',
      [page({ S: { connected: [{ set: ['x-m', '7'] }] }, N: {}, M: {} }, [], [
        node('e1', [['x-s', '1'], ['x-n', '2']])]),
      define('x-s', 'S'), define('x-n', 'N'), define('x-m', 'M'), wait, insert('e1'), wait, wait],
      {
        made: { S: 1, N: 1, M: 1 },
        calls: { 'S@e1/1': start('e1', 'x-s', '1'), 'N@e1/1': start('e1', 'x-n', '2'), 'M@e1/1': start('e1', 'x-m', '7') },
      }),
    vector('bh-9/removes-a-neighbour-that-is-on',
      [page({ R: { connected: [{ remove: 'x-n' }] }, N: {}, M: {} },
        [node('e1', [['x-n', '2']]), node('e2', [['x-n', '4']])]),
      define('x-n', 'N'), wait, define('x-r', 'R'), define('x-m', 'M'), wait, set('e1', 'x-r', '1'), wait, wait,
      set('e1', 'x-m', '3'), wait],
      {
        made: { N: 2, R: 1, M: 1 },
        calls: {
          'N@e1/1': [...start('e1', 'x-n', '2'), disconnected(null)], 'N@e2/1': start('e2', 'x-n', '4'),
          'R@e1/1': start('e1', 'x-r', '1'), 'M@e1/1': start('e1', 'x-m', '3'),
        },
      }),
    vector('bh-9/removes-an-attribute-that-stands-before-it',
      [page({ R: { connected: [{ remove: 'x-p' }] }, M: {} }, [], [
        node('e1', [['x-p', '0'], ['x-r', '1'], ['x-m', '3']])]),
      define('x-r', 'R'), define('x-m', 'M'), wait, insert('e1'), wait, wait],
      { made: { R: 1, M: 1 }, calls: { 'R@e1/1': start('e1', 'x-r', '1'), 'M@e1/1': start('e1', 'x-m', '3') } }),
    vector('bh-9/takes-its-element-out',
      [page({ O: { connected: [{ takeOut: true }] }, N: {} },
        [node('e1', [['x-n', '2']]), node('e2', [['x-n', '4']])]),
      define('x-n', 'N'), wait, define('x-o', 'O'), wait, set('e1', 'x-o', '1'), wait, wait],
      {
        made: { N: 2, O: 1 },
        calls: {
          'O@e1/1': [...start('e1', 'x-o', '1'), disconnected(at('e1', 'x-o', '1'))],
          'N@e1/1': [...start('e1', 'x-n', '2'), disconnected(at('e1', 'x-n', '2'))],
          'N@e2/1': start('e2', 'x-n', '4'),
        },
      }),

    vector('bh-10/a-name-with-neither-hyphen-nor-colon',
      [page(AB, [node('e1', [['xa', '1'], ['x-b', '2']])]), define('xa', 'A'), define('x-b', 'B'), wait],
      { threw: ['SyntaxError', null], made: { B: 1 } }),
    vector('bh-10/a-capital-letter',
      [page(AB, [node('e1', [['x-b', '2']])]), define('x-A', 'A'), define('x-b', 'B'), wait],
      { threw: ['SyntaxError', null], made: { B: 1 } }),
    vector('bh-10/an-empty-name',
      [page(AB, [node('e1', [['x-b', '2']])]), define('', 'A'), define('x-b', 'B'), wait],
      { threw: ['SyntaxError', null], made: { B: 1 } }),
    vector('bh-10/the-same-name-twice',
      [page(AB, [node('e1', [['x-a', '1']])], [node('e2', [['x-a', '2']])]), define('x-a', 'A'), define('x-a', 'B'), wait,
        insert('e2'), wait],
      { threw: [null, 'NotSupportedError'], made: { A: 2 } }),
    vector('bh-10/the-same-class-twice',
      [page({ A: {}, C: {} }, [node('e1', [['x-a', '1'], ['x-b', '2'], ['x-c', '3']])]),
        define('x-a', 'A'), define('x-b', 'A'), define('x-c', 'C'), wait],
      { threw: [null, 'NotSupportedError', null], made: { A: 1, C: 1 } }),
    vector('bh-10/a-name-with-a-colon',
      [page(A, [node('e1', [['x:a', '1']])]), define('x:a', 'A'), wait],
      { threw: [null], made: { A: 1 }, calls: { 'A@e1/1': start('e1', 'x:a', '1') } }),
    vector('bh-10/a-class-takes-the-place-of-a-loader',
      [page(AB, [], [node('e1', [['x-a', '1']])]), loader('x-a', 'A'), define('x-a', 'B'), wait, insert('e1'), wait],
      { threw: [null, null], asked: {}, made: { B: 1 } }),

    vector('bh-11/asked-only-for-a-name-in-the-page',
      [page({ A: {}, Y: {}, Z: {} }, [node('e1', [['x-a', '1']])], [node('e2', [['x-z', '2']])]),
        loader('x-a', 'A'), loader('x-y', 'Y'), loader('x-z', 'Z'), wait],
      { asked: { 'x-a': 1 } }),
    vector('bh-11/once-for-three-elements',
      [page(A, [node('e1', [['x-a', '1']]), node('e2', [['x-a', '2']]), node('e3', [['x-a', '3']])]),
        loader('x-a', 'A'), wait, answer('x-a', 'class'), wait],
      {
        asked: { 'x-a': 1 }, made: { A: 3 },
        calls: { 'A@e1/1': start('e1', 'x-a', '1'), 'A@e2/1': start('e2', 'x-a', '2'), 'A@e3/1': start('e3', 'x-a', '3') },
      }),
    vector('bh-11/starts-before-the-next-frame',
      [page(A, [node('e1', [['x-a', '1']])]), loader('x-a', 'A'), wait, answerSoon('x-a'), wait],
      { made: { A: 1 }, calls: { 'A@e1/1': start('e1', 'x-a', '1') } }),
    vector('bh-11/an-element-that-comes-after-the-load',
      [page(A, [node('e1', [['x-a', '1']])], [node('e2', [['x-a', '2']])]), loader('x-a', 'A'), wait,
        answer('x-a', 'class'), wait, insert('e2'), wait],
      { asked: { 'x-a': 1 }, made: { A: 2 }, calls: { 'A@e1/1': start('e1', 'x-a', '1'), 'A@e2/1': start('e2', 'x-a', '2') } }),
    vector('bh-11/a-failed-load-is-told-once',
      [page({ A: {}, N: {} }, [node('e1', [['x-a', '1'], ['x-n', '2']]), node('e2', [['x-a', '3']])],
        [node('e3', [['x-a', '5']])]),
      define('x-n', 'N'), loader('x-a', 'A'), wait, answer('x-a', 'failure'), wait, insert('e3'), wait,
      set('e1', 'x-a', '9'), wait, set('e1', 'x-n', '6'), wait],
      {
        asked: { 'x-a': 1 }, told: { 'x-a': 1 }, made: { N: 1 },
        calls: { 'N@e1/1': [...start('e1', 'x-n', '2'), changed('2', '6', at('e1', 'x-n', '6'))] },
      }),
    vector('bh-11/a-class-given-while-the-loader-waits',
      [page(AB, [node('e1', [['x-a', '1']])]), loader('x-a', 'A'), wait, define('x-a', 'B'), wait,
        answer('x-a', 'class'), wait],
      { threw: [null, null], asked: { 'x-a': 1 }, made: { B: 1 }, calls: { 'B@e1/1': start('e1', 'x-a', '1') } }),
    vector('bh-11/a-late-answer-leaves-the-name-with-the-class',
      [page(AB, [node('e1', [['x-a', '1']])], [node('e2', [['x-a', '2']])]), loader('x-a', 'A'), wait, define('x-a', 'B'), wait,
        answer('x-a', 'class'), wait, insert('e2'), wait],
      {
        threw: [null, null], asked: { 'x-a': 1 }, made: { B: 2 },
        calls: { 'B@e1/1': start('e1', 'x-a', '1'), 'B@e2/1': start('e2', 'x-a', '2') },
      }),
    vector('bh-11/a-late-failure-leaves-the-name-with-the-class',
      [page(AB, [node('e1', [['x-a', '1']])], [node('e2', [['x-a', '2']])]), loader('x-a', 'A'), wait, define('x-a', 'B'), wait,
        answer('x-a', 'failure'), wait, insert('e2'), wait],
      {
        threw: [null, null], asked: { 'x-a': 1 }, made: { B: 2 },
        calls: { 'B@e1/1': start('e1', 'x-a', '1'), 'B@e2/1': start('e2', 'x-a', '2') },
      }),
    vector('bh-11/asked-when-the-first-element-comes',
      [page(A, [], [node('e1', [['x-a', '1']])]), loader('x-a', 'A'), wait, insert('e1'), wait, answer('x-a', 'class'), wait],
      { asked: { 'x-a': 1 }, made: { A: 1 }, calls: { 'A@e1/1': start('e1', 'x-a', '1') } }),
    vector('bh-11/an-element-that-comes-while-it-loads',
      [page(A, [node('e1', [['x-a', '1']])], [node('e2', [['x-a', '2']])]), loader('x-a', 'A'), wait, insert('e2'), wait,
        answer('x-a', 'class'), wait],
      { asked: { 'x-a': 1 }, made: { A: 2 }, calls: { 'A@e1/1': start('e1', 'x-a', '1'), 'A@e2/1': start('e2', 'x-a', '2') } }),
  ],
};
