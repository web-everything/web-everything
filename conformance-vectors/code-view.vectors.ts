/**
 * Behavioral conformance vectors for Code View (CV-1 to CV-11). Steps and keys: `code-view-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/code-view';

const markup = '  <b title="x">a &amp; b</b>\n\nif (a < b && c) {\n      go();\n}';
const plain = 'const a = 1;\nconst b = 2;';
const html = '<style>\n  p { color: red; }\n</style>\n<p class="a">Hello</p>';
const long = `const list = [${'1234567890, '.repeat(20)}];`;

const render = (more: Record<string, unknown> = {}): ConformanceStep => ({ do: 'render', attributes: {}, ...more });
const code = (source: string, more: Record<string, unknown> = {}) => render({ code: source, ...more });
const content = (text: string, more: Record<string, unknown> = {}) => render({ content: { text }, ...more });
const focus: ConformanceStep = { do: 'focus', on: 'control' };
const press = (how: 'click' | 'Enter' | 'Space' = 'Enter'): ConformanceStep => ({ do: 'activate', with: how });
const set = (source: string, at = 0): ConformanceStep => ({ do: 'set', code: source, at });
const change = (attributes: Record<string, string>, at = 0): ConformanceStep => ({ do: 'change', attributes, at });
const contentBecomes = (text: string): ConformanceStep => ({ do: 'content', text });

const block = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `code-view/block/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

export const codeViewSuite: ConformanceVectorSuite = {
  standard: 'code-view',
  contract,
  vectors: [
    block('source-as-text', [code(markup)], { source: markup, noElement: ['b'] }),
    block('select-all-and-copy', [code(plain)], { selectedCopy: plain }),
    block('code-wins-over-content', [content('from the content', { code: 'from code' })], { source: 'from code' }),
    block('code-set-before-defined', [
      content('from the content', { define: false }), set('from code'), { do: 'define' },
    ], { source: 'from code' }),
    block('page-layout-of-content-left-out', [
      render({ content: { text: '\n\n    a\n      b\n    c\n  \n', bare: true } }),
    ], { source: 'a\n  b\nc' }),
    block('content-changed-later', [content('one'), contentBecomes('two')], { source: 'two' }),
    block('content-changed-after-code-set', [content('one'), set('two'), contentBecomes('three')], { source: 'two' }),
    block('readable-before-upgrade', [content(plain, { define: false })], { source: plain }),
    block('language-from-the-class', [
      code(html, { attributes: { language: 'html' } }),
      render({ content: { text: html, class: 'language-html' } }),
    ], { coloured: true, sameColours: true }),
    block('language-wins-over-the-class', [
      code(html, { attributes: { language: 'html' } }),
      render({ content: { text: html, class: 'language-css' }, attributes: { language: 'html' } }),
    ], { coloured: true, sameColours: true }),
    block('unknown-language-is-plain', [code(plain, { attributes: { language: 'no-such-language' } })], {
      source: plain, coloured: false,
    }),
    block('no-highlighting-is-plain', [code(plain, { attributes: { language: 'js' }, noHighlighting: true })], {
      source: plain, coloured: false, hasButton: true,
    }),
    block('no-elements-from-the-source', [code(html, { attributes: { language: 'html' } })], {
      sourceWhole: true,
    }),
    block('several-on-one-page', [
      code(plain, { attributes: { language: 'js' } }), code(html, { attributes: { language: 'html' } }),
      code(plain, { attributes: { language: 'js' } }), set('let total = 3;\nconst next = total + 1;', 0),
      { do: 'remove', at: 1 },
    ], { colouredEach: [[true, true, true], [true, true, true], [true, true]] }),
    block('copy-button', [code(`${plain}\n`), { do: 'select', text: 'const a' }, press('click')], {
      hasButton: true, buttonWords: true, named: true, clipboard: `${plain}\n`,
    }),
    block('no-copy', [code(plain, { attributes: { 'no-copy': '' } })], { source: plain, hasButton: false }),
    block('copied', [code(plain), focus, press()], {
      saidSeen: 'copied', saidToAt: 'copied', focused: 'control',
    }),
    block('copy-refused', [code(plain, { clipboard: 'refuses' }), focus, press()], {
      saidSeen: 'failed', saidToAt: 'failed', focused: 'control',
    }),
    block('no-clipboard', [code(plain, { clipboard: 'none' }), focus, press('Space')], {
      saidSeen: 'failed', saidToAt: 'failed', focused: 'control',
    }),
    block('event-after-a-copy', [code(plain), press()], {
      events: [{ ok: true, text: plain }], eventBubbles: true, atEvent: { clipboard: plain },
    }),
    block('event-after-a-failure', [code(plain, { clipboard: 'refuses' }), press()], {
      events: [{ ok: false, text: plain }],
    }),
    block('wide-source-scrolls', [code(long, { width: 200, attributes: { label: 'Long list' } })], {
      scrolls: true, pageScrolls: false, sourceStop: true, regionName: 'Long list',
    }),
    block('wide-source-without-a-label', [code(long, { width: 200 })], { regionNamed: true }),
    block('source-that-fits', [code('a', { width: 600 })], { sourceStop: false }),
    block('code-set-later', [code(plain), focus, set('new')], { source: 'new', focused: 'control' }),
    block('copy-after-code-set-later', [code(plain), set('new'), press()], { clipboard: 'new' }),
    block('language-set-later', [
      code(html, { attributes: { language: 'html' } }),
      code(html, { attributes: { language: 'no-such-language' } }), focus, change({ language: 'html' }, 1),
    ], { coloured: true, sameColours: true, focused: 'control' }),
    block('empty', [code(plain), set('')], { source: null, saidSeen: 'empty', hasButton: false }),
  ],
};
