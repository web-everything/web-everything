/** @file constellation-boundary.test.mjs — imports between planned homes: counted, and refused in the blocked pairs (#5482). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  appendFileSync, closeSync, fstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, realpathSync, renameSync, rmSync, symlinkSync, truncateSync, utimesSync, writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { partitionFindings, partitionLocal } from '../../readiness/claimScope.mjs';
import {
  ALLOWLIST_PATH, MAX_BYTES, OWNERSHIP_PATH, checkEdges, collectEdges, countPairs, isTestCode, scanConstellationBoundary,
} from '../constellation-boundary.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PAIR = 'standard-def -> longshore';
const MAP = {
  order: 'first-match',
  rules: [
    { glob: 'contracts/**', destination: 'standard-def' },
    { glob: 'scripts/**', destination: 'longshore' },
    { glob: 'blocks/**', destination: 'plateau' },
    { glob: '*', destination: 'repo-local' },
  ],
};
const collect = (files, untracked = []) => collectEdges({
  tracked: Object.keys(files).filter((path) => !untracked.includes(path)), untracked, readText: (path) => files[path], map: MAP,
});
const plain = (edges) => edges.map(({ from, to, pair, test, line }) => ({ from, to, pair, test, line }));
const kinds = (findings) => findings.map((finding) => finding.kind);

describe('collectEdges', () => {
  it.each([
    ['a static import', "import { a } from '../scripts/a.mjs';"],
    ['an import without a name', "import '../scripts/a.mjs';"],
    ['a re-export', "export { a } from '../scripts/a.mjs';"],
    ['a dynamic import', "const a = await import('../scripts/a.mjs');"],
    ['require', "const a = require('../scripts/a.mjs');"],
    ['an import without a blank', 'import"../scripts/a.mjs";'],
    ['a dynamic import with a trailing comma', "await import('../scripts/a.mjs',);"],
    ['a dynamic import with options', "await import('../scripts/a.mjs', { with: { type: 'json' } });"],
    ['a comment before the path of a dynamic import', "await import(/* why: a * b */ '../scripts/a.mjs');"],
    ['a comment before the path of a static import', "import { a } from /* why */ '../scripts/a.mjs';"],
    ['a comment before the path of require', "require(/* why */ '../scripts/a.mjs');"],
    ['a path with a query', "import a from '../scripts/a.mjs?raw';"],
    ['a path with a fragment', "import a from '../scripts/a.mjs#part';"],
    ['a path with a fragment and a query', "import a from '../scripts/a.mjs#part?raw';"],
    ['a fixed path in backticks', 'require(`../scripts/a.mjs`);'],
    ['a path in plain quotes with ${ in its query', "await import('../scripts/a.mjs?${raw}');"],
    ['a static import before a line that starts with a plus', "import '../scripts/a.mjs'\n+n;"],
    ['a path with a type in angle brackets', "await import('../scripts/a.mjs' as Path<string>);"],
    ['a path with two types', "require('../scripts/a.mjs' as string | URL);"],
    ['a path with a "!"', "await import('../scripts/a.mjs'!);"],
    ['quotes in the query of a static import', "import \"../scripts/a.mjs?q='x'\";"],
    ['quotes in the fragment of a dynamic import', "await import('../scripts/a.mjs#\"x\"');"],
    ['quotes in the query of a template', "await import(`../scripts/a.mjs?q='x'`);"],
    ['quotes in the query of require', "require('../scripts/a.mjs?q=`x`');"],
    ['an escaped quote in a query', "require('../scripts/a.mjs?q=\\'x');"],
    ['a template with a line break after the path', 'await import(`../scripts/a.mjs\n`);'],
    ['a template with a line break in the path', 'await import(`../scripts/\na.mjs`);'],
    ['a template with a line break in its query', 'await import(`../scripts/a.mjs?x\ny`);'],
    ['a path in brackets', "await import(('../scripts/a.mjs'));"],
    ['an import with a call after it', "import('../scripts/a.mjs').then(use);"],
    ['a path in brackets in an import with a call after it', "import(('../scripts/a.mjs')).then(use);"],
    ['require with a text joined to its result', "require('../scripts/a.mjs') + end;"],
    ['a path before "||"', "await import('../scripts/a.mjs' || other);"],
    ['a path before "||" in require', "require('../scripts/a.mjs' || other);"],
    ['a path before "??"', "await import('../scripts/a.mjs' ?? other);"],
    ['a path before "??" in require', "require('../scripts/a.mjs' ?? other);"],
    ['a path at the end of the file', "import('../scripts/a.mjs'"],
    ['a path with a type and "||"', "await import('../scripts/a.mjs' as string || other);"],
    ['a path with a type that holds a quote', "await import('../scripts/a.mjs' as 'a');"],
    ['a path with a type that holds a "+"', "await import('../scripts/a.mjs' as { +readonly [K in Key]: string });"],
    ['a path with a comment that holds a "+" after its type', "await import('../scripts/a.mjs' as string /* + */);"],
    ['a path with a comment between a "!" and the end', "await import('../scripts/a.mjs'! /* why */);"],
    ['a comment after the path of a dynamic import', "await import('../scripts/a.mjs' /* why */);"],
    ['a path with a type', "await import('../scripts/a.mjs' as string);"],
    ['a path with a checked type', "require('../scripts/a.mjs' satisfies string);"],
    ['a type', "type A = import('../scripts/a.mjs').A;"],
    ['the type of a module', "let a: typeof import('../scripts/a.mjs');"],
    ['a type in a JSDoc comment', "/** @type {import('../scripts/a.mjs').A} */ let a;"],
    ['a JSDoc import', "/** @import { A } from '../scripts/a.mjs' */ let a;"],
    ['a TypeScript require', "import a = require('../scripts/a.mjs');"],
    ['require as another type', "(require as any)('../scripts/a.mjs');"],
    ['require with a "!"', "require!('../scripts/a.mjs');"],
    ['require in brackets', "(require)('../scripts/a.mjs');"],
    ['require after a comma', "(0, require)('../scripts/a.mjs');"],
    ['require of a module', "module.require('../scripts/a.mjs');"],
    ['require by its name in quotes', "module['require']('../scripts/a.mjs');"],
    ['require with an escape in its name', "\\u0072equire('../scripts/a.mjs');"],
    ['an import with an argument on the next line of a comment with "/*"', "// loaded from /*\nawait import(/* @vite-ignore */ '../scripts/a.mjs' || n);", 3],
    ['an import after a regular expression that looks like a comment', "/[/*]/.test(n); await import('../scripts/a.mjs'); /* */"],
    ...['mock', 'doMock', 'unmock', 'doUnmock', 'importActual', 'importMock'].map((name) => [`vi.${name}`, `vi.${name}('../scripts/a.mjs');`]),
    ['require with "$" before its name', "const $require = createRequire(import.meta.url); $require('../scripts/a.mjs');"],
    ['a private require', "class A { #require = load; a() { this.#require('../scripts/a.mjs'); } }"],
    ['a member require with "$" before its name', "o.$require('../scripts/a.mjs');"],
    ['require after a name with "$"', "load$require('../scripts/a.mjs');"],
    ['require after a letter outside ASCII', "érequire('../scripts/a.mjs');"],
    ['require with "$" before its name and new', "new $require('../scripts/a.mjs');"],
    ['import with "$" before its name', "await $import('../scripts/a.mjs');"],
    ['a mock with "$" before its name', "vi.$mock('../scripts/a.mjs');"],
  ])('sees %s with its line', (_name, code, line = 2) => {
    expect(plain(collect({ 'contracts/x.ts': `// first line\n${code}\n`, 'scripts/a.mjs': '' })))
      .toEqual([{ from: 'contracts/x.ts', to: 'scripts/a.mjs', pair: PAIR, test: false, line }]);
  });

  it('gives the line of the path in an import that is written over several lines', () => {
    const [edge] = collect({ 'contracts/x.ts': "const a = await import(\n  '../scripts/a.mjs'\n);\n", 'scripts/a.mjs': '' });
    expect(edge.line).toBe(2);
  });

  it('gives the line of a path after a line comment', () => {
    const [edge] = collect({ 'contracts/x.ts': "await import( // why\n  '../scripts/a.mjs',\n);\n", 'scripts/a.mjs': '' });
    expect(edge.line).toBe(2);
  });

  it.each([
    ['a text joined after the ending of a file', "await import('../scripts/a.mjs' + query);"],
    ['a text joined after the ending of a file in require', "require('../scripts/a.mjs' + query);"],
    ['a text joined after the ending of a file and a type', "await import('../scripts/a.mjs' as string + query);"],
    ['a text joined after a template with a line break', 'await import(`../scripts/a.mjs\n` + query);'],
    ['a text that starts with a computed part', "await import(name + '../scripts/a.mjs?v=1');"],
    ['a computed text between the path and the query', "await import('../scripts/a.mjs' + n + '?v=1');"],
    ['a text joined before the ending of a file', "await import('../scripts/' + 'a.mjs');"],
    ['a computed choice before a query', "await import((on ? '../scripts/a.mjs?v=' : '../scripts/a.mjs?w=') + n);"],
    ['a computed query of a file that is not there', 'await import(`../scripts/gone.mjs?v=${n}`);'],
    ['a computed query of a package', 'await import(`vitest?v=${n}`);'],
  ])('counts %s as computed', (_name, code) => {
    const computed = [];
    const edges = collectEdges({ tracked: ['contracts/x.ts', 'scripts/a.mjs'], readText: (path) => (path === 'contracts/x.ts' ? `${code}\n` : ''), map: MAP, computed });
    expect([edges, computed.length]).toEqual([[], 1]);
  });

  it.each([
    ['a template with a computed query', 'await import(`../scripts/a.mjs?v=${n}`);'],
    ['a template with a computed fragment', 'await import(`../scripts/a.mjs#${n}`);'],
    ['a template in require with a computed query', 'require(`../scripts/a.mjs?v=${n}`);'],
    ['a computed query with quotes in it', "await import(`../scripts/a.mjs?v=${stamp('now')}&w=${{ a: 1 }.a}`);"],
    ['a computed query with a template in it', 'await import(`../scripts/a.mjs?v=${on ? `one` : 2}`);'],
    ['a computed query with nested braces', 'await import(`../scripts/a.mjs?v=${JSON.stringify({ a: { b: 1 } })}`);'],
    ['a computed query with a lone brace in quotes', "await import(`../scripts/a.mjs?v=${n + '{'}`);"],
    ['a joined query after a type', "await import('../scripts/a.mjs?v=' as string + n);"],
    ['a joined query after a checked type', "require('../scripts/a.mjs?v=' satisfies string + n);"],
    ['a joined query after a "!"', "await import('../scripts/a.mjs?v='! + n);"],
    ['a joined query after a type in brackets', "await import(('../scripts/a.mjs?v=' as string) + n);"],
    ['a template with a line break before a computed query', 'await import(`../scripts/a.mjs\n?v=${n}`);'],
    ['a joined query', "await import('../scripts/a.mjs?v=' + n);"],
    ['a joined fragment', "require('../scripts/a.mjs#' + n);"],
    ['a template with a joined query', 'await import(`../scripts/a.mjs?v=${n}` + more);'],
    ['a query that starts in the second text', "await import('../scripts/a.mjs' + '?v=' + n);"],
    ['a query in a template after a text', "await import('../scripts/a.mjs' + `?v=${n}`);"],
    ['a path of several texts, with brackets', "await import('../scripts/' + ('a.mjs' + ('#' + n)));"],
    ['a query of several joined texts', "await import('../scripts/a.mjs?v=' + n + '&w=' + m);"],
    ['a computed query without an ending', "vi.mock('../scripts/a?' + n);"],
  ])('finds the file before %s, and counts it as computed', (_name, code) => {
    const computed = [];
    const edges = collectEdges({ tracked: ['contracts/x.ts', 'scripts/a.mjs'], readText: (path) => (path === 'contracts/x.ts' ? `\n${code}\n` : ''), map: MAP, computed });
    expect([edges.map((edge) => [edge.to, edge.line]), computed.length]).toEqual([[['scripts/a.mjs', 2]], 1]);
  });

  it('counts test code as used if another file imports it with a computed query, from its own home or another', () => {
    for (const user of ['contracts/x.ts', 'scripts/x.mjs']) {
      const edges = collect({ [user]: 'await import(`../contracts/__tests__/t.mjs?v=${n}`);\n', 'contracts/__tests__/t.mjs': "import '../../scripts/a.mjs';\n", 'scripts/a.mjs': '' });
      expect(edges.filter((edge) => edge.to === 'scripts/a.mjs').map((edge) => [edge.from, edge.test, edge.way]), user).toEqual([['contracts/__tests__/t.mjs', false, [user]]]);
    }
  });

  // The rule: test code counts as used if the parser or the text patterns see an import of it. In each of these forms only the patterns do.
  it.each([
    ['a joined text', "await import('../contracts/__tests__/t.mjs' + n);"],
    ['a joined text after a type in angle brackets', "await import('../contracts/__tests__/t' as Path<string> + n);"],
    ['an ending after a choice', "await import(('../contracts/__tests__/t' || name) + '.mjs');"],
    ['one character of a text', "await import('../contracts/__tests__/t.mjs'[n]);"],
    ['a text that is compared', "await import('../contracts/__tests__/t.mjs' === n);"],
    ['a line comment', "// import '../contracts/__tests__/t.mjs';"],
    ['a block comment', "/* require('../contracts/__tests__/t.mjs') */"],
    ['a text', `const a = "import('../contracts/__tests__/t.mjs')";`],
    ['a text that is run', `eval("import('../contracts/__tests__/t.mjs')");`],
    ['a text that is run in another way', `runInThisContext("import('../contracts/__tests__/t.mjs')");`],
  ])('counts test code as used by everything that looks like an import of it, from its own home or another: %s', (_name, code) => {
    for (const user of ['contracts/x.ts', 'scripts/x.mjs']) {
      const edges = collect({ [user]: `${code}\n`, 'contracts/__tests__/t.mjs': "import '../../scripts/a.mjs';\n", 'scripts/a.mjs': '' });
      // The import in the test code is no longer exempt, and what only looks like an import is none itself.
      expect(edges.map((edge) => [edge.from, edge.to, edge.test, edge.way]), user).toEqual([['contracts/__tests__/t.mjs', 'scripts/a.mjs', false, [user]]]);
    }
  });

  it('counts test code as used by an import that only the parser sees', () => {
    const edges = collect({ 'contracts/x.ts': "await import(on ? '' : './__tests__/t.mjs');\n", 'contracts/__tests__/t.mjs': "import '../../scripts/a.mjs';\n", 'scripts/a.mjs': '' });
    expect(edges.map((edge) => [edge.from, edge.test, edge.way])).toEqual([['contracts/__tests__/t.mjs', false, ['contracts/x.ts']]]);
  });

  it('counts test code as used through test code and a package.json, too, if it only looks like an import, and says so', () => {
    const edges = collect({
      'contracts/x.cjs': "// require('./p');\n", 'contracts/p/package.json': '{"main":"../__tests__/t.cjs"}',
      'contracts/__tests__/t.cjs': "// require('./u.cjs')\n", 'contracts/__tests__/u.cjs': "require('../../scripts/a.mjs');\n", 'scripts/a.mjs': '',
    });
    expect(edges).toMatchObject([{
      from: 'contracts/__tests__/u.cjs', test: false, way: ['contracts/x.cjs', 'contracts/__tests__/t.cjs'], manifests: ['contracts/p/package.json'],
    }]);
    const [finding] = checkEdges({ edges, pairs: { [PAIR]: [] }, mainPairs: null });
    expect(finding.message).toContain('A comment or text that looks like an import counts for this too.');
  });

  it('leaves out calls with another name, as the text patterns do', () => {
    const computed = [];
    const codes = ['_require', 'xrequire', 'require1', "o['no-require']"].flatMap((name) => [`${name}('../scripts/a.mjs')`, `${name}(n)`]);
    const edges = collectEdges({ tracked: ['contracts/x.ts', 'scripts/a.mjs'], readText: (path) => (path === 'contracts/x.ts' ? `${codes.join(';\n')};\n` : ''), map: MAP, computed });
    expect([edges, computed]).toEqual([[], []]);
  });

  it('names a file with a path that is too long, also in a comment', () => {
    expect(() => collect({ 'contracts/x.ts': `// import './${'a'.repeat(5000)}';\n` })).toThrow('has a path of more than 4096 characters');
  });

  it.each([
    'eval(text)', "eval('1')", 'eval?.(text)', '(0, eval)(text)', 'globalThis.eval(text)', 'global.eval(text)', "globalThis['eval'](text)", 'window.self.eval(text)', '(eval as any)(text)', 'new Function(text)', "Function('a', text)", 'new globalThis.Function(text)', 'Function`${text}`',
    "setTimeout('run()', 5)", 'setTimeout(`run(${n})`)', "setTimeout('run(' + n + ')')", "setTimeout(n + ')')", "setTimeout('run' + n + m)", "setInterval(on ? run : 'run()')", "window.setTimeout('run()')",
  ])('counts %s as code that cannot be followed', (code) => {
    const see = (from) => { const computed = []; collectEdges({ tracked: [from], readText: () => `\n${code};\n`, map: MAP, computed }); return computed; };
    expect(see('contracts/x.ts').map((one) => [one.line, one.code, one.test])).toEqual([[2, true, false]]);
    const [finding, ...rest] = checkEdges({ edges: [], computed: see('contracts/x.ts'), pairs: { [PAIR]: [] }, mainPairs: null });
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ kind: 'constellation-boundary-computed', file: 'contracts/x.ts' });
    expect(finding.message).toContain('contracts/x.ts:2 runs a text as code');
    for (const from of ['scripts/x.mjs', 'contracts/x.test.ts']) expect(checkEdges({ edges: [], computed: see(from), pairs: { [PAIR]: [] }, mainPairs: null })).toEqual([]);
  });

  // Everything that can stand around an expression without another value.
  const WRAPS = [
    (x) => `(${x})`, (x) => `(${x} as any)`, (x) => `(${x} satisfies any)`,
    (x) => `(${x})!`, (x) => `(<any>${x})`, (x) => `(${x}<any>)`, (x) => `(0, ${x})`, (x) => `(await ${x})`,
  ];
  const wrapped = (x) => [...WRAPS.map((wrap) => wrap(x)), ...WRAPS.flatMap((one) => WRAPS.map((two) => one(two(x))))];

  it.each([
    ['the name of a function', (w) => w('require').map((x) => `${x}('../scripts/a.mjs')`)],
    ['the name of a function after "?."', (w) => w('require').map((x) => `${x}?.('../scripts/a.mjs')`)],
    ['a member', (w) => w('module.require').map((x) => `${x}('../scripts/a.mjs')`)],
    ['a member after "?."', (w) => w('module?.require').map((x) => `${x}?.('../scripts/a.mjs')`)],
    ['a name in quotes', (w) => w("'require'").map((x) => `module[${x}]('../scripts/a.mjs')`)],
    ['a name in a template', (w) => w('`require`').map((x) => `module?.[${x}]('../scripts/a.mjs')`)],
    ['the name of a mock', (w) => w("'mock'").map((x) => `vi[${x}]('../scripts/a.mjs')`)],
    ['the argument of import', (w) => w("'../scripts/a.mjs'").map((x) => `import(${x})`)],
    ['the argument of require', (w) => w('`../scripts/a.mjs`').map((x) => `require(${x})`)],
    ['the function and the argument of new', (w) => w('require').map((x) => `new (${x})(('../scripts/a.mjs'))`)],
    ['one side of a choice', (w) => w("'../scripts/a.mjs'").map((x) => `import(on ? ${x} : '')`)],
  ])('looks through everything that can stand around %s', (_name, make) => {
    for (const code of make(wrapped)) {
      const computed = [];
      const readText = (path) => (path === 'contracts/x.ts' ? `${code};\n` : '');
      const edges = collectEdges({ tracked: ['contracts/x.ts', 'scripts/a.mjs'], readText, map: MAP, computed });
      expect([edges.length, computed], code).toEqual([1, []]);
    }
  });

  it.each([
    ['eval', (w) => w('eval').map((x) => `${x}(text)`)],
    ['the name of eval in quotes', (w) => w("'eval'").map((x) => `globalThis[${x}](text)`)],
    ['the object that holds eval', (w) => w('globalThis').map((x) => `${x}.eval(text)`)],
    ['Function after new', (w) => w('Function').map((x) => `new (${x})(text)`)],
    ['the text of a timer', (w) => w("'run()'").map((x) => `setTimeout(${x})`)],
    ['one part of the text of a timer', (w) => w("'run()'").map((x) => `setTimeout(n + ${x})`)],
  ])('looks through everything that can stand around %s, too', (_name, make) => {
    for (const code of make(wrapped)) {
      const computed = [];
      collectEdges({ tracked: ['contracts/x.ts'], readText: () => `${code};\n`, map: MAP, computed });
      expect(computed.map((one) => one.code), code).toEqual([true]);
    }
  });

  it('looks through everything that can stand around the path before a computed query', () => {
    for (const x of wrapped("'../scripts/a.mjs?v='")) {
      const edges = collect({ 'contracts/x.ts': `import(${x} + n);\n`, 'scripts/a.mjs': '' });
      expect(edges.map((edge) => edge.to), x).toEqual(['scripts/a.mjs']);
    }
  });

  it.each([
    "{ toString: () => '../scripts/a.mjs' }", '({ toString() { return path; } } as any)',
    "Object.assign(() => 1, { toString: () => '../scripts/a.mjs' })",
    '() => 1', 'function () {}', "await import('./y')", "['../scripts/a.mjs']",
  ])(
    'counts %s as computed in import and in require', (argument) => {
      const see = (code) => {
        const computed = [];
        collectEdges({ tracked: ['contracts/x.ts'], readText: () => `${code}\n`, map: MAP, computed });
        return computed.length;
      };
      for (const call of ['import', 'require', 'module.require']) expect(see(`${call}(${argument});`), call).toBe(1);
    });

  it('leaves out a function, an object and an import as the argument of a mock', () => {
    const computed = [];
    const codes = ['{ a: 1 }', '() => 1', 'function () {}', "import('./y')", "await import('./y')"]
      .flatMap((x) => ['vi.mock', 'mock', 'vi.doMock'].map((call) => `${call}(${x});`));
    collectEdges({ tracked: ['contracts/x.ts'], readText: () => `${codes.join('\n')}\n`, map: MAP, computed });
    expect(computed).toEqual([]);
  });

  it.each([
    "import { setTimeout } from 'node:timers/promises';", "import { later as setTimeout } from 'later';",
    "import setTimeout from 'later';", "import setTimeout = require('later');", 'const setTimeout = later;',
    'const { setTimeout } = timers;', 'const { later: setTimeout } = timers;', 'function setTimeout(name) {}', 'const run = (setTimeout) => 1;',
    'const run = ({ a: [, setTimeout] }) => 1;', 'const setTimeout = window.later;', 'const setTimeout = window.page.setTimeout;',
  ])('leaves out a timer of the own file: %s', (own) => {
    const see = (code) => {
      const computed = [];
      collectEdges({ tracked: ['contracts/x.ts'], readText: () => `${code}\n`, map: MAP, computed });
      return computed.map((one) => one.line);
    };
    expect(see(`setTimeout('retry');\n${own}`)).toEqual([]);
    // Not the other timer, not the one of the global object, and never `Function`.
    expect(see(`${own}\nsetInterval('run()');\nwindow.setTimeout('run()');\n${own.replaceAll('setTimeout', 'Function')}\nFunction('run()');`)).toEqual([2, 3, 5]);
  });

  it.each([
    'declare function setTimeout(run: any): void;', 'declare const setTimeout: any;', 'declare global { function setTimeout(run: any): void; }',
    ...['globalThis', 'window', 'self', 'global', '(window as any)', 'window.self'].map((from) => `const { setTimeout } = ${from};`),
    'const { setTimeout: setTimeout } = globalThis;', 'const { a: { setTimeout } } = globalThis;', 'const { setTimeout } = on ? timers : globalThis;',
    'const setTimeout = window.setTimeout;', "const setTimeout = later ?? globalThis['setTimeout'];",
    'const run = ({ setTimeout } = globalThis) => 1;', 'const run = ({ setTimeout = window.setTimeout }) => 1;',
    'type Run = (setTimeout: any) => void;', "import type { setTimeout } from 'later';", "import { type setTimeout } from 'later';",
    "import type setTimeout from 'later';", "import type setTimeout = require('later');",
  ])('counts a text for a timer that the file does not have as its own: %s', (code) => {
    const computed = [];
    collectEdges({ tracked: ['contracts/x.ts'], readText: () => `${code}\nsetTimeout('run()');\n`, map: MAP, computed });
    expect(computed.map((one) => [one.line, one.code])).toEqual([[2, true]]);
  });

  it.each([
    ['import', `setTimeout("import('../scripts/gone.mjs')");`],
    ['require', 'setTimeout("require(name)");'],
    ['import in a computed part', "setTimeout('x' + (() => import(name)));"],
    ['a mock', `setTimeout("mock('./gone.mjs')");`],
    ['a mock with a computed path', 'setTimeout("mock(name)");'],
    ['a mock in a template', 'setTimeout(`${n}; mock(name)`);'],
    ['a mock in a computed part', `setTimeout('x' + f("mock(name)"));`],
    ['a word in two parts', `setTimeout("imp" + "ort(name)");`],
  ])('counts a text for a timer of the own file if the call loads a file: %s', (_word, code) => {
    const see = (text) => { const computed = []; collectEdges({ tracked: ['contracts/x.ts'], readText: () => text, map: MAP, computed }); return computed.filter((one) => one.code).map((one) => one.line); };
    const own = 'const setTimeout = later;';
    expect(see(`require('a');\n${own}\nsetTimeout('retry');\n${code}\nsetTimeout('retry');\nimport('b');\n`)).toEqual([4]);
    // A word that only holds it is a name.
    expect(see(`${own}\nsetTimeout('required');\nsetTimeout('important things');\n`)).toEqual([]);
  });

  it('does not take a member or a type with the name of a timer for an own one', () => {
    const computed = [];
    collectEdges({ tracked: ['contracts/x.ts'], readText: () => "const a = { setTimeout: 1, setTimeout() {} };\nclass B { setTimeout() {} }\na.setTimeout;\nsetTimeout('run()');\n", map: MAP, computed });
    expect(computed.map((one) => one.line)).toEqual([4]);
  });

  it('leaves out calls that run no text, and functions of other objects with the same name', () => {
    const codes = ['eval()', 'new Function', 'new Function()', 'setTimeout(run, 5)', "setTimeout(() => run('a'), 5)", "setTimeout(on ? run : stop, 'a')", "setTimeout(n + m)", "page.eval('a')", "this.setTimeout('a')", "db['eval'](text)", 'evaluate(text)', 'const eval2 = Function'];
    const computed = [];
    collectEdges({ tracked: ['contracts/x.ts'], readText: () => `${codes.join(';\n')};\n`, map: MAP, computed });
    expect(computed).toEqual([]);
  });

  it.each([
    ["var await = 4, g = 1;\nawait /2; require('../scripts/a.mjs') /g;"],
    ["var await = 1;\nvoid [await]; require('../scripts/a.mjs');"],
  ])('finds an import in a CommonJS file that has "await" as a name: %j', (code) => {
    const got = [];
    runInNewContext(code, { require: (path) => { got.push(path); return 1; } });
    expect(got).toEqual(['../scripts/a.mjs']);
    const computed = [];
    const edges = collectEdges({ tracked: ['contracts/x.cjs', 'scripts/a.mjs'], readText: (path) => (path === 'contracts/x.cjs' ? code : ''), map: MAP, computed });
    expect([edges.map((edge) => edge.to), computed]).toEqual([['scripts/a.mjs'], []]);
  });

  it('reads a file with an error in both readings as a module', () => {
    const text = "const = 1;\nawait /'/.test(n); import('../scripts/a.mjs'); // '\n";
    expect(collect({ 'contracts/x.ts': text, 'scripts/a.mjs': '' }).map((edge) => edge.line)).toEqual([2]);
  });

  it('counts what a file with an error holds, also as a script, once', () => {
    const computed = [];
    const edges = collectEdges({ tracked: ['contracts/x.ts', 'scripts/a.mjs'], readText: (path) => (path === 'contracts/x.ts' ? "const = 1;\nimport(name);\neval(name);\nimport('../scripts/a.mjs');\n" : ''), map: MAP, computed });
    expect([edges.map((edge) => edge.line), computed.map((one) => [one.line, !!one.unreadable, !!one.code])]).toEqual([[4], [[1, true, false], [2, false, false], [3, false, true]]]);
  });

  it('drops every sign up to the blank at the end of the path of an import, as Node does', () => {
    const sees = (code) => collect({ 'contracts/x.ts': `${code}\n`, 'scripts/a.mjs': '' }).length;
    for (const end of [' ', '  ', '\\0', '\\x1f', '\\t \\n', '?q ']) {
      for (const code of [`import '../scripts/a.mjs${end}';`, `export * from '../scripts/a.mjs${end}';`, `import('../scripts/a.mjs${end}');`]) expect(sees(code), code).toBe(1);
    }
    for (const end of ['\\xa0', ' ?q']) expect(sees(`import '../scripts/a.mjs${end}';`), end).toBe(0);
    expect(sees("require('../scripts/a.mjs ');")).toBe(0);
  });

  it('leaves out what only looks like an import, in a comment or a text', () => {
    const text = "// import '../scripts/a.mjs';\n/* require('../scripts/a.mjs') */\nconst a = 'import(\"../scripts/a.mjs\")' + `import '../scripts/a.mjs'`;\n/** See import('../scripts/a.mjs'). */\nlet b;\n";
    expect(collect({ 'contracts/x.ts': text, 'scripts/a.mjs': '' })).toEqual([]);
  });

  it.each([
    ["// loaded from /*\nimport(/* @vite-ignore */ on ? '../scripts/a.mjs' : name);", 1],
    ["// all from /*.js\nimport(/* why */ on ? '../scripts/a.mjs' : '');", 0],
    ["const all = 'from /**';\nimport(/* why */ on ? '../scripts/a.mjs' : '');", 0],
  ])('finds an import after an open "/*" in a comment or text: %j', (text, count) => {
    const computed = [];
    const edges = collectEdges({ tracked: ['contracts/x.ts', 'scripts/a.mjs'], readText: () => text, map: MAP, computed });
    expect([edges.filter((edge) => edge.from === 'contracts/x.ts').map((edge) => [edge.to, edge.line]), computed.filter((one) => one.from === 'contracts/x.ts').length]).toEqual([[['scripts/a.mjs', 2]], count]);
  });

  it('leaves out a path in backticks after a word in a comment', () => {
    const text = '// Moved here from `../scripts/a.mjs`.\n/* What we import `../scripts/a.mjs` for. */\n';
    expect(collect({ 'contracts/x.ts': text, 'scripts/a.mjs': '' })).toEqual([]);
  });

  it('leaves out imports inside one home, packages and computed imports', () => {
    expect(collect({
      'contracts/x.ts': "import './y';\nimport 'vitest';\nawait import(name);\nnew require;\nrequire('x/../../scripts/a.mjs');\n", 'contracts/y.ts': '', 'scripts/a.mjs': '',
    })).toEqual([]);
  });

  it.each([
    ['a template with a computed end', 'await import(`../scripts/a.mjs${end}`);'],
    ['a template with a computed path', 'await import(`../scripts/${name}.mjs`);'],
    ['a template with a computed path in its own folder', 'await import(`./${name}.mjs`);'],
    ['a computed path before a fixed query', 'await import(`../scripts/a.mjs${end}?v=1`);'],
    ['a computed path before a computed query', 'require(`../scripts/${name}?v=${n}`);'],
    ['a joined text', "await import('../scripts/a' + end);"],
    ['a joined text in require', "require('../scripts/a' + end);"],
    ['a joined text after a comment', "require('../scripts/a' /* why */ + end);"],
    ['a joined text after a type', "await import('../scripts/a' as string + end);"],
    ['a joined text after a type in brackets', "await import(('../scripts/a' as string) + end);"],
    ['a text with a "!" that is changed by a call', "require('../scripts/a.mjs'!.replace('a', name));"],
    ['a joined text after a "!"', "require('../scripts/a'! + end);"],
    ['a path after a comment that does not end', "import(/* '../scripts/a.mjs');"],
    ['a path after another word of the family without a bracket', "require '../scripts/a.mjs';"],
    ['a joined text after a type of several names', "require('../scripts/a' as Path[] | b.Path + end);"],
    ['a text in brackets that is changed by a call', "await import(('../scripts/a.mjs').replace('a', name));"],
    ['a text of which one character is read in a call', "require('../scripts/a.mjs'.at(1));"],
    ['a text that is changed by a call', "require('../scripts/a.mjs'.replace('a', name));"],
  ])('leaves out %s: only a complete fixed text is an import', (_name, code) => {
    // Not even a file whose name is the text of the template.
    const files = Object.fromEntries(['a.mjs', 'index.mjs', '${name}', '${name}.mjs'].map((name) => [`scripts/${name}`, '']));
    expect(collect({ ...files, 'contracts/x.ts': `${code}\n` })).toEqual([]);
  });

  it.each([
    ["'../scripts/a.mjs' || '../scripts/b.mjs'", 'ab'],
    ["'../scripts/a.mjs' ?? ('../scripts/b.mjs' as string) ?? '../scripts/c.mjs'", 'abc'],
    ["'../scripts/a.mjs' && '../scripts/b.mjs'", 'b'],
    ["'../scripts/a.mjs' ? '../scripts/b.mjs' : '../scripts/c.mjs'", 'bc'],
    ["('../scripts/a.mjs' || '../scripts/b.mjs') as string", 'ab'],
    ["'../scripts/a.mjs' || '../scripts/b' + end", 'a', 1],
    ["'../scripts/a' + end || '../scripts/b.mjs'", 'b', 1],
    ["'../scripts/a.mjs' || `../scripts/b.mjs?v=${n}`", 'ab', 1],
    ["'../scripts/a.mjs?v=' + n", 'a', 1],
    ["'../scripts/h#' + n", '', 1],
    ['`../scripts/a.mjs?v=${n}`.trim()', '', 1],
    ["'../scripts/a.mjs?v=1'.replace('1', n)", '', 1],
    ["'../scripts/a.mjs' % other", '', 1],
    ["'../scripts/a.mjs' || other || '../scripts/b.mjs'", 'ab', 1],
    ["on ? '../scripts/a.mjs' : '../scripts/b.mjs'", 'ab'],
    ['on ? `../scripts/${name}` : "../scripts/b.mjs"', 'b', 1],
    ['`./${name}.mjs` && "../scripts/b.mjs"', 'b'],
    ['`./${name}.mjs` || "../scripts/b.mjs"', 'b', 1],
    ['`./${name}.mjs` ?? "../scripts/b.mjs"', 'b', 1],
    ['`../scripts/a.mjs?v=${on ? "x" : `}${n}`}` /* || ( */ && "../scripts/b.mjs"', 'b'],
    ["((name && '../scripts/a.mjs') ?? find('../scripts/c.mjs')) || '../scripts/b.mjs'", 'ab', 1],
    ["one ? two ? '../scripts/a.mjs' : other : (three && '../scripts/b.mjs')", 'ab', 1],
    ["(warn('('), '../scripts/a.mjs')", 'a'],
    ["name as Map<string, string> || '../scripts/a.mjs'", 'a', 1],
    ["(() => { if (one) /'/.test(two); return name; })() || '../scripts/a.mjs'", 'a', 1],
    ["/['\"/(]/.test(name) ? '../scripts/a.mjs' : '../scripts/b.mjs'", 'ab'],
    ["await ('../scripts/a.mjs' satisfies string)!", 'a'],
    ["<string>'../scripts/a.mjs'", 'a'],
    ["name = '../scripts/a.mjs'", '', 1],
    ["name ||= '../scripts/a.mjs'", '', 1],
    ["name ??= '../scripts/a.mjs'", '', 1],
    ["name &&= '../scripts/a.mjs'", '', 1],
    ["'../scripts/' + ('a' + `.${'mjs'}`)", '', 1],
    ["on || '../scripts/a.mjs' + query", '', 2],
    ["on || '../scripts/a.mjs?v=' + n", 'a', 2],
    ["on || `../scripts/a.mjs#${n}`", 'a', 2],
    ["'\\x2e./scripts/a.mjs'", 'a'],
    ["'vitest' || '../scripts/a.mjs'", 'a'],
    ["'../scripts/\\x61.mjs'", 'a'],
    ['`../scripts/a.mjs?v=\\`, tail` && "../scripts/b.mjs"', 'b'],
    ['`../scripts/a.mjs?v=\\`tail` && "../scripts/b.mjs"', 'b'],
    ['`../scripts/a.mjs?v=\\`${n}\\`` && "../scripts/b.mjs"', 'b'],
    ["name; '' || '../scripts/a.mjs'", '', 2],
    ["'../scripts/a.mjs', '../scripts/b.mjs'", 'a'],
    ["other, '../scripts/b.mjs'", '', 1],
    ['name', '', 1],
    ['find("../scripts/a.mjs")', '', 1],
    ['["../scripts/a.mjs"][0]', '', 1],
    ['`../scripts/${name}.mjs`', '', 1],
    ['`${name}/a.mjs`', '', 1],
    ['"../scripts/" + name', '', 1],
    ['"/" + name', '', 1],
    ['"file://" + name', '', 1],
    ['...names', '', 1],
    ['"vitest/" + name', '', 1],
    ['"vitest"', ''],
    // A condition is no value, also if it is a choice itself.
    ["(one || two) ? '../scripts/a.mjs' : '../scripts/b.mjs'", 'ab'],
    ["(one && two) && '../scripts/a.mjs'", 'a'],
    ["(one, two) ? '../scripts/a.mjs' : name", 'a', 1],
    ["(one = two) ? '../scripts/a.mjs' : '../scripts/b.mjs'", 'ab'],
    ["(one && two) || '../scripts/a.mjs'", 'a', 1],
  ])('finds the fixed paths of the argument %s, and counts what is computed', (code, names, count = 0) => {
    const files = { 'scripts/a.mjs': '', 'scripts/b.mjs': '', 'scripts/c.mjs': '' };
    for (const call of ['import', 'require', 'vi.importActual<Type>', 'require?.', 'import.defer', 'new require', 'new (require)']) {
      const computed = [];
      const text = `${call}(${code});\n`;
      const edges = collectEdges({ tracked: [...Object.keys(files), 'contracts/x.ts'], readText: (path) => files[path] ?? text, map: MAP, computed });
      expect(edges.map((edge) => edge.to), call).toEqual([...names].map((name) => `scripts/${name}.mjs`));
      expect(computed.map(({ from, home, test, line }) => [from, home, test, line]), call).toEqual(Array(count).fill(['contracts/x.ts', 'standard-def', false, 1]));
    }
  });

  it.each([['LF', '\n', 2], ['CR', '\r', 2], ['CR LF', '\r\n', 2], ['U+2028', '\u2028', 2], ['U+2029', '\u2029', 2]])('ends a line comment at %s, as JavaScript does', (_name, end, line) => {
    for (const code of ["import('../scripts/a.mjs');", "import(on ? other : '../scripts/a.mjs');", "import '../scripts/a.mjs';"]) {
      const word = /^\w+\(?/.exec(code)[0];
      const text = `${word}// why${end}${code.slice(word.length)}\n`;
      expect(collect({ 'contracts/x.ts': text, 'scripts/a.mjs': '' }).map((edge) => [edge.to, edge.line]), text).toEqual([['scripts/a.mjs', line]]);
    }
    // The end of the line itself is no part of the comment, so what follows it is read.
    expect(collect({ 'contracts/x.ts': `// why${end}import('../scripts/a.mjs');`, 'scripts/a.mjs': '' })).toHaveLength(1);
  });

  it('reads escapes and odd quotes in a static import, and counts one import once', () => {
    const files = { 'scripts/a.mjs': '', "scripts/it's.mjs": '' };
    const found = (code) => { const computed = []; const text = `\n${code}\n`; return [collectEdges({ tracked: [...Object.keys(files), 'contracts/x.ts'], readText: (path) => files[path] ?? text, map: MAP, computed }).map((edge) => [edge.to, edge.line]), computed.length]; };
    expect(found("export * from '\\x2e./scripts/a.mjs';")).toEqual([[['scripts/a.mjs', 2]], 0]);
    expect(found("import \"../scripts/it's.mjs\";")).toEqual([[["scripts/it's.mjs", 2]], 0]);
    expect(found("import(on ? '../scripts/a.mjs' : '../scripts/a.mjs');")).toEqual([[['scripts/a.mjs', 2]], 0]);
    // The first import of a file gives the line, also when only the parser sees it.
    expect(found("import(on ? '' : '../scripts/a.mjs');\nimport '../scripts/a.mjs';")).toEqual([[['scripts/a.mjs', 2]], 0]);
    // An import of a module, an object or a function is no path. The import in it counts by itself.
    expect(found("vi.mock(import('../scripts/a.mjs'), () => ({}));\nmock({ a: 1 });\nmock(() => 1);")).toEqual([[['scripts/a.mjs', 2]], 0]);
  });

  it.each([
    ["'./local.mjs?v=${stamp}' && '../scripts/build.mjs'"],
    ['`./local.mjs?v=${stamp}` && \'../scripts/build.mjs\''],
    ['`./local.mjs#${stamp}` && \'../scripts/build.mjs\''],
    ['(`./local.mjs?v=${stamp}` as string) && \'../scripts/build.mjs\''],
    ['`./local.mjs?v=${stamp}` /* choice */ || \'../scripts/build.mjs\''],
    ['`./local.mjs?v=${stamp}` ?? \'../scripts/build.mjs\''],
    ['`./local.mjs?v=${stamp}` ? \'./local.mjs\' : \'../scripts/build.mjs\''],
    ['`./local.mjs?v=${stamp}` && `./local.mjs#${other}` && \'../scripts/build.mjs\''],
    ['`./local.mjs?v=${`nested${stamp}`}` && \'../scripts/build.mjs\''],
    ['`./local.mjs?v=${"`"}` && \'../scripts/build.mjs\''],
    ['`./local.mjs?v=${/}/.source}` && \'../scripts/build.mjs\''],
    ['`./local.mjs?v=${({ value: stamp }).value}` && \'../scripts/build.mjs\''],
    ['`./local.mjs?v=${stamp /* ` */}` && \'../scripts/build.mjs\''],
    ['`./local.mjs?v=${stamp}\\`tail` && \'../scripts/build.mjs\''],
  ])('send-back 2: checks later choice arms after a complete query path: %s', (expression) => {
    for (const call of ['import', 'require', 'vi.mock', 'vi.importActual']) {
      const edges = collect({
        'contracts/x.ts': `${call}(${expression});\n`, 'contracts/local.mjs': '', 'scripts/build.mjs': '',
      });
      expect(edges.map((edge) => edge.to), call).toEqual(['scripts/build.mjs']);
      expect(kinds(checkEdges({ edges, pairs: { [PAIR]: [] }, mainPairs: null })), call).toEqual(['constellation-boundary-new']);
    }
  });

  it.each([
    ['index fallback', {}, 'scripts/pkg/index.js'],
    ['explicit index main', { main: 'index.js' }, 'scripts/pkg/index.js'],
    ['main file', { main: 'start' }, 'scripts/pkg/start.js'],
    ['main folder', { main: 'lib' }, 'scripts/pkg/lib/index.json'],
    ['missing main fallback', { main: 'gone.js' }, 'scripts/pkg/index.js'],
  ])('send-back 1: accepts a BOM-prefixed package manifest with %s', (_name, manifest, target) => {
    const root = mkdtempSync(join(tmpdir(), 'boundary-bom-'));
    const files = {
      'contracts/x.cjs': "require('../scripts/pkg');\n", 'scripts/pkg/package.json': `\uFEFF${JSON.stringify(manifest)}`, [target]: '{}',
    };
    try {
      for (const [file, text] of Object.entries(files)) {
        mkdirSync(dirname(join(root, file)), { recursive: true });
        writeFileSync(join(root, file), text);
      }
      expect(relative(realpathSync(root), createRequire(join(root, 'contracts/x.cjs')).resolve('../scripts/pkg'))).toBe(target);
      const edges = collect(files);
      expect(edges.map((edge) => edge.to)).toEqual([target]);
      expect(kinds(checkEdges({ edges, pairs: { [PAIR]: [] }, mainPairs: null }))).toEqual(['constellation-boundary-new']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it.each(['\uFEFF{broken', '\uFEFF\uFEFF{}', '{\uFEFF"main":"index.js"}'])('send-back 1: still refuses malformed manifest %j', (manifest) => {
    expect(() => collect({
      'contracts/x.cjs': "require('../scripts/pkg');\n", 'scripts/pkg/package.json': manifest, 'scripts/pkg/index.js': '',
    })).toThrow('malformed');
  });

  it('send-back 1: retains index fallback for a manifest that disappeared during the read', () => {
    expect(collect({
      'contracts/x.cjs': "require('../scripts/pkg');\n", 'scripts/pkg/package.json': null, 'scripts/pkg/index.js': '',
    }).map((edge) => edge.to)).toEqual(['scripts/pkg/index.js']);
  });

  it.each([
    'import(`../scripts/build.mjs?v=${stamp',
  ])('send-back 2: finds the path before a query without an end, counts it as computed, and its file as one with an error: %s', (text) => {
    const computed = [];
    const edges = collectEdges({ tracked: ['contracts/x.ts', 'scripts/build.mjs'], readText: (path) => (path === 'contracts/x.ts' ? text : ''), map: MAP, computed });
    expect([edges.map((edge) => edge.to), computed.map((one) => !!one.unreadable).sort()]).toEqual([['scripts/build.mjs'], [false, true]]);
  });

  it.each(['x.tsx', 'x.jsx'])('send-back 2: follows choices in JSX source %s', (file) => {
    const edges = collect({
      [`contracts/${file}`]: 'const view = <div>{import(`./local.mjs?v=${stamp}` && "../scripts/build.mjs")}</div>;',
      'contracts/local.mjs': '', 'scripts/build.mjs': '',
    });
    expect(edges.map((edge) => edge.to)).toEqual(['scripts/build.mjs']);
  });

  it('send-back 3: checks an absolute main across homes without a fallback index', () => {
    const root = mkdtempSync(join(tmpdir(), 'boundary-absolute-main-'));
    const files = {
      'contracts/x.cjs': "require('../contracts');\n",
      'contracts/package.json': JSON.stringify({ main: join(root, 'scripts/build.cjs') }), 'scripts/build.cjs': '',
    };
    try {
      for (const [file, text] of Object.entries(files)) {
        mkdirSync(dirname(join(root, file)), { recursive: true });
        writeFileSync(join(root, file), text);
      }
      expect(relative(realpathSync(root), createRequire(join(root, 'contracts/x.cjs')).resolve('../contracts'))).toBe('scripts/build.cjs');
      const edges = collectEdges({ tracked: Object.keys(files), readText: (file) => files[file], map: MAP, roots: [root] });
      expect(edges.map((edge) => edge.to)).toEqual(['scripts/build.cjs']);
      expect(kinds(checkEdges({ edges, pairs: { [PAIR]: [] }, mainPairs: null }))).toEqual(['constellation-boundary-new']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it.each([
    ['import', "import './NAME';", 'a.mjs'],
    ['a re-export', "export * from './NAME';", 'a.mjs'],
    ['a dynamic import', "await import('./NAME');", 'a.mjs'],
    ['vi.mock', "vi.mock('./NAME');", 'a.mjs'],
    ['require', "require('./NAME');", 'NAME'],
  ])('reads a "#" or "?" in a path as %s does', (_name, code, to) => {
    // The importing file stands beside both files. Its own rule gives it another home, so the import crosses.
    const map = { ...MAP, rules: [{ glob: 'scripts/x.ts', destination: 'standard-def', override: true }, ...MAP.rules] };
    for (const name of ['a.mjs#x', 'a.mjs?x']) {
      const files = { 'scripts/x.ts': `${code.replace('NAME', name)}\n`, 'scripts/a.mjs': '', [`scripts/${name}`]: '' };
      const found = (tracked) => collectEdges({ tracked, readText: (path) => files[path], map }).map((edge) => edge.to);
      expect(found(Object.keys(files))).toEqual([`scripts/${to.replace('NAME', name)}`]);
      // With a.mjs gone, a name with "#" is found in every form, as in TypeScript and esbuild; one with "?" only by `require`.
      expect(found(['scripts/x.ts', `scripts/${name}`])).toEqual(to === 'NAME' || name.includes('#') ? [`scripts/${name}`] : []);
    }
    expect(collectEdges({ tracked: ['scripts/x.ts', 'scripts/t#x.ts'], readText: () => code.replace('NAME', 't#x'), map }).map((edge) => edge.to)).toEqual(['scripts/t#x.ts']);
  });

  it('says clearly that a query without an end is too long', () => {
    const start = "import './y?";
    expect(() => collect({ 'contracts/x.ts': start + 'a'.repeat(MAX_BYTES - start.length), 'contracts/y.ts': '' })).toThrow('has a path of more than 4096 characters');
  });

  it('gives the line of the first import of a file, also when a later one stands on one line', () => {
    const [edge] = collect({ 'contracts/x.ts': "await import(\n  '../scripts/a.mjs'\n);\n\nimport '../scripts/a.mjs';\n", 'scripts/a.mjs': '' });
    expect(edge.line).toBe(2);
  });

  it('gives the lines of many computed imports after many line breaks without reading the file again for each', () => {
    // Splitting the text for each of them takes over half a minute, so the time limit of the test fails it.
    const computed = [];
    const text = '\n'.repeat(1024 * 1024) + 'import(name);\n'.repeat(2000);
    collectEdges({ tracked: ['contracts/x.ts'], readText: () => text, map: MAP, computed });
    expect(checkEdges({ edges: [], computed, pairs: { [PAIR]: [] }, mainPairs: null }).at(-1).message).toContain(`contracts/x.ts:${1024 * 1024 + 2000} imports a path that is computed`);
  });

  it('gives the line at the end of a very long file without reading it again for each line', () => {
    // Reading every start of this file again takes over half a minute, so the time limit of the test fails it.
    const [edge] = collect({ 'contracts/x.ts': `${'const value = 1; // a line of code\n'.repeat(40_000)}await import(\n  '../scripts/a.mjs'\n);\n`, 'scripts/a.mjs': '' });
    expect(edge.line).toBe(40_002);
  });

  it.each([
    ['line breaks after an open line comment', `import//${'\n'.repeat(1000)}x;\n`, 1],
    ['ends of comments', `import${'/**/'.repeat(1000)} x;\n`, 1],
    ['words after a timer of the own file', `const setTimeout = later;\nsetTimeout('retry');\n${"import('b');\n".repeat(1000)}`, 1000],
  ])('makes no list of match objects for %s', (_name, text, words) => {
    // In a file of 8 MiB such a list can take more memory than there is. Here a small file is enough: every match that matchAll hands
    // out is counted. The text patterns take each word before a path once, one at a time; a list of all places would add 1000 more.
    const matchAll = RegExp.prototype[Symbol.matchAll];
    let matches = 0;
    RegExp.prototype[Symbol.matchAll] = function* counted(string) {
      for (const match of matchAll.call(this, string)) { matches += 1; yield match; }
    };
    try { collect({ 'contracts/x.ts': text }); } finally { RegExp.prototype[Symbol.matchAll] = matchAll; }
    expect(matches).toBeLessThan(words + 10);
  });

  it('finds a path after several comments, also when one of them holds the start of an import', () => {
    const [edge] = collect({ 'contracts/x.ts': "await import/* import( */(/**/ // require(\n  /* two */'../scripts/a.mjs');\n", 'scripts/a.mjs': '' });
    expect(edge.line).toBe(2);
  });

  // A file with so many brackets in each other, or so long a path, is not read; that is said clearly, and soon. How many brackets
  // are too many depends on the machine.
  const DEEP = [undefined, 'is nested too deeply to read'];
  const LONG = ['has a path of more than 4096 characters, which is not followed'];

  it.each([
    ['comments that never end', (n) => 'import/*'.repeat(n)],
    ['comments that all end at the same place', (n) => `${'import/*'.repeat(n)}*/`],
    ['comments that follow each other', (n) => `import${'/*import/**/'.repeat(n / 2)}`],
    ['line comments on one line', (n) => 'import//'.repeat(n)],
    ['types that never end', (n) => "import('./y' as ".repeat(n / 2)],
    ['choices that all run into one', (n) => "import(\"./y\"/*' /**/||'./y?".repeat(n / 2)],
    ['brackets after comments that end at one place', (n) => `${'import(/*'.repeat(n)}*/${'('.repeat(n * 4)}`, DEEP],
    ['"!" after comments that end at one place', (n) => `${"import('./y'/*".repeat(n / 2)}*/${'!'.repeat(n * 4)}`],
    ['a type after comments that end at one place', (n) => `${"import('./y'/*".repeat(n / 2)}*/ as ${'a|'.repeat(n * 2)}`],
    ['a path in a call after comments that end at one place', (n) => `${'import(/*'.repeat(n)}*/'./y?${'a'.repeat(n * 4)}`, LONG],
    ['a path without a bracket after comments that end at one place', (n) => `${'from/*'.repeat(n)}*/'./y?${'a'.repeat(n * 4)}`],
    ['a path with blanks in it', (n) => `import './y${' '.repeat(n * 8)}x'`, LONG],
    ['computed imports', (n) => 'import(x);'.repeat(n * 8)],
    ['one package name after comments that end at one place', (n) => `${'import(/*'.repeat(n)}*/'y${'a'.repeat(n * 8)}')`],
    ['a text of many computed parts', (n) => `import(\`${'${a}'.repeat(n * 8)}\`)`],
    ['queries that never end', (n) => "import'./y?\"".repeat(n / 2)],
    ['one query that never ends', (n) => `import'./y?${'"'.repeat(n * 8)}`, LONG],
  ])('reads a long file with %s about as fast as an ordinary one', (_name, make, allowed = [undefined]) => {
    const time = (text, said = [undefined]) => {
      const start = performance.now();
      let message;
      try { collect({ 'contracts/x.ts': text, 'contracts/y.ts': '' }); } catch (error) { ({ message } = error); }
      const took = performance.now() - start;
      expect(said).toContain(message);
      return took;
    };
    // Measured against ordinary imports of the same size on the same machine, so its speed does not matter. Reading to the end
    // for each word takes hundreds of times as long.
    const text = make(20_000);
    const ordinary = "import './y';\n".repeat(text.length / 14);
    const best = (...one) => Math.min(...[1, 2, 3].map(() => time(...one)));
    expect(best(text, allowed) / best(ordinary)).toBeLessThan(30);
  });

  it('reads many paths with blanks in the middle about as fast as paths with blanks at the end', () => {
    const blanks = ' '.repeat(4000);
    const time = (line) => {
      const text = line.repeat(200);
      const start = performance.now();
      collect({ 'contracts/x.ts': text, 'contracts/y.ts': '' });
      return performance.now() - start;
    };
    const best = (line) => Math.min(...[1, 2, 3].map(() => time(line)));
    // Trying every blank as the start of the end takes hundreds of times as long.
    expect(best(`import './y${blanks}x';\n`) / best(`import './yx${blanks}';\n`)).toBeLessThan(30);
  });

  it('reads the package.json of a folder once, however often and in whatever way require names it', () => {
    const files = { 'scripts/main/package.json': '{"main":"start.js"}', 'scripts/main/start.js': '' };
    const paths = ['main', 'main', 'main/', 'main/.', './main', 'main?a', 'main?b', 'main#c'];
    for (const name of ['x', 'y']) files[`contracts/${name}.ts`] = paths.map((path) => `require('../scripts/${path}');\n`).join('');
    const reads = [];
    const readText = (path) => { reads.push(path); return files[path]; };
    expect(collectEdges({ tracked: Object.keys(files), readText, map: MAP }).map((edge) => edge.to)).toEqual(['scripts/main/start.js', 'scripts/main/start.js']);
    expect(reads.filter((path) => path.endsWith('package.json'))).toHaveLength(1);
  });

  it('resolves an import of the parent folder', () => {
    const files = { 'scripts/defs/x.ts': "\nimport { a } from '..';\n", 'scripts/index.ts': '' };
    const map = { ...MAP, rules: [{ glob: 'scripts/defs/**', destination: 'standard-def', override: true }, ...MAP.rules] };
    expect(plain(collectEdges({ tracked: Object.keys(files), readText: (path) => files[path], map })))
      .toEqual([{ from: 'scripts/defs/x.ts', to: 'scripts/index.ts', pair: PAIR, test: false, line: 2 }]);
  });

  it('finds a TypeScript file for require, which Node alone would not', () => {
    expect(collect({ 'contracts/x.ts': "require('../scripts/typed');\n", 'scripts/typed.ts': '' }).map((edge) => edge.to)).toEqual(['scripts/typed.ts']);
  });

  it('sorts, and leaves out a listed file that is not there', () => {
    const edges = collect({
      'scripts/b.mjs': "import '../blocks/z.ts';\nimport '../blocks/a.ts';\n", 'contracts/x.ts': "import '../scripts/b.mjs';\n",
      'scripts/gone.mjs': null, 'blocks/a.ts': '', 'blocks/z.ts': '',
    });
    expect(edges.map(({ from, to }) => [from, to])).toEqual([
      ['contracts/x.ts', 'scripts/b.mjs'], ['scripts/b.mjs', 'blocks/a.ts'], ['scripts/b.mjs', 'blocks/z.ts'],
    ]);
    expect(countPairs(edges)).toEqual({ 'longshore -> plateau': 2, [PAIR]: 1 });
  });

  it('counts an untracked file that has a home, ignores one that has none, and refuses a tracked one that has none', () => {
    const files = { 'contracts/new.ts': "import '../scripts/a.mjs';\n", 'unknown/x.mjs': "import '../scripts/a.mjs';\n", 'scripts/a.mjs': '' };
    expect(collect(files, ['contracts/new.ts', 'unknown/x.mjs']).map((edge) => edge.from)).toEqual(['contracts/new.ts']);
    expect(() => collect(files)).toThrow('Unclassified path: unknown/x.mjs');
  });

  it('[A3] counts test code that other code imports, through any number of steps, as other code', () => {
    const files = {
      'contracts/x.ts': "import './__fixtures__/one';\n",
      'contracts/__fixtures__/one.ts': "export * from '../__tests__/two';\n",
      'contracts/__tests__/two.ts': "export * from './one.test';\nimport '../__fixtures__/one';\n",
      'contracts/__tests__/one.test.ts': "export * from '../../scripts/a.mjs';\n",
      'contracts/__tests__/alone.test.ts': "import './helper';\nimport '../../scripts/a.mjs';\n",
      'contracts/__tests__/helper.ts': "import '../../scripts/a.mjs';\n",
      'scripts/a.mjs': '',
    };
    const way = ['contracts/x.ts', 'contracts/__fixtures__/one.ts', 'contracts/__tests__/two.ts'];
    expect(collect(files).map((edge) => [edge.from, edge.test, edge.way])).toEqual([
      ['contracts/__tests__/alone.test.ts', true, []], ['contracts/__tests__/helper.ts', true, []],
      ['contracts/__tests__/one.test.ts', false, way],
    ]);
    const [finding, ...rest] = checkEdges({ edges: collect(files), pairs: { [PAIR]: [] }, mainPairs: null });
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ file: 'contracts/__tests__/one.test.ts', files: [...way, 'scripts/a.mjs', OWNERSHIP_PATH, ALLOWLIST_PATH] });
    expect(finding.message).toContain([...way, 'contracts/__tests__/one.test.ts'].join(' > '));
  });

  it('knows test code by name or folder', () => {
    for (const path of ['a/b.test.mjs', 'a/b.spec.ts', 'a/__tests__/b.mjs', 'a/__fixtures__/b.mjs', 'a/__mocks__/b.ts', 'tests/a.ts']) {
      expect(isTestCode(path), path).toBe(true);
    }
    for (const path of ['a/tests/b.mjs', 'a/test.mjs', 'contracts/x.ts']) expect(isTestCode(path), path).toBe(false);
  });

  it('keeps both package.json files when `require` finds nothing with the "#" and a folder without it', () => {
    const files = {
      'scripts/p#v/package.json': '{"main":"gone.js"}', 'scripts/p/package.json': '{"main":"a.cjs"}', 'scripts/p/a.cjs': '',
    };
    const both = ['scripts/p#v/package.json', 'scripts/p/package.json'];
    const direct = { ...files, 'contracts/x.cjs': "require('../scripts/p#v');" };
    expect(collect(direct)).toMatchObject([{ from: 'contracts/x.cjs', to: 'scripts/p/a.cjs', manifests: both }]);
    // A run limited to the package.json of the first look fails too.
    expect(checkEdges({ edges: collect(direct), pairs: { [PAIR]: [] }, mainPairs: null })[0].files).toEqual(expect.arrayContaining(both));
    // The same when test code is on the way.
    expect(collect({
      'contracts/x.cjs': "require('./p#v');", 'contracts/p#v/package.json': '{"main":"gone.js"}',
      'contracts/p/package.json': '{"main":"../__tests__/t.cjs"}', 'contracts/__tests__/t.cjs': "require('../../scripts/b.cjs');", 'scripts/b.cjs': '',
    })).toMatchObject([{ to: 'scripts/b.cjs', test: false, manifests: ['contracts/p#v/package.json', 'contracts/p/package.json'] }]);
  });

  it.each(['#', '?'].flatMap((mark) => [
    'made-up-value', 'made-up-value/../ghost', 'made-up-value/a/../../ghost', 'made-up-value/../',
  ].map((tail) => [mark, tail])))('names no package.json that is not there from what follows a "%s" in the source: %s', (mark, tail) => {
    const run = (files, listed) => {
      const [asked, computed] = [new Map(), []];
      const edges = collectEdges({ tracked: Object.keys(files), readText: (path) => files[path], map: MAP, asked, computed });
      return checkEdges({ edges, computed, asked, pairs: { [PAIR]: listed }, mainPairs: null });
    };
    const there = { 'scripts/p/package.json': '{"main":"a.cjs"}', 'scripts/p/a.cjs': '' };
    const source = `require('../scripts/p${mark}${tail}');\n`;
    const helper = 'contracts/__tests__/t.cjs';
    const found = [
      ...run({ ...there, 'contracts/x.cjs': source }, []),
      // An import that the list still has, and test code on the way.
      ...run({ 'contracts/x.cjs': source }, ['contracts/x.cjs -> scripts/a.js']),
      ...run({
        'contracts/x.cjs': `require('./p${mark}${tail}');\n`, 'contracts/p/package.json': '{"main":"../__tests__/t.cjs"}',
        [helper]: "require('../../scripts/b.cjs');\nimport(name);\n", 'scripts/b.cjs': '',
      }, []),
    ];
    expect(kinds(found)).toEqual(['constellation-boundary-new', 'constellation-boundary-stale', 'constellation-boundary-computed', 'constellation-boundary-new']);
    expect(JSON.stringify(found)).not.toContain('made-up-value');
    for (const one of found) {
      expect(one.files.some((file) => /\/p\/package\.json$/.test(file)), one.kind).toBe(true);
      for (const file of ['scripts/ghost/package.json', 'contracts/ghost/package.json', 'scripts/package.json', 'contracts/package.json']) {
        expect(one.files, one.kind).not.toContain(file);
      }
    }
  });

  it.each(['#', '?'].flatMap((mark) => ['tracked', 'untracked', 'gone'].map((state) => [mark, state])))(
    'keeps a %s path\'s normalized package.json when it is %s', (mark, state) => {
      const manifest = 'scripts/ghost/package.json';
      const files = {
        'contracts/x.cjs': `require('../scripts/p${mark}value/../ghost');\n`,
        'scripts/p/package.json': '{"main":"a.cjs"}', 'scripts/p/a.cjs': '',
        ...(state === 'gone' ? {} : { [manifest]: '{}' }),
      };
      const asked = new Map();
      const untracked = state === 'untracked' ? [manifest] : [];
      const edges = collectEdges({
        tracked: Object.keys(files).filter((file) => !untracked.includes(file)), untracked,
        gone: new Set(state === 'gone' ? [manifest] : []), readText: (path) => files[path], map: MAP, asked,
      });
      const manifests = [manifest, 'scripts/p/package.json'];
      expect(edges).toMatchObject([{ to: 'scripts/p/a.cjs', manifests }]);
      expect([...asked.get('contracts/x.cjs')]).toEqual(manifests);
      const findings = checkEdges({ edges, asked, pairs: { [PAIR]: [] }, mainPairs: null });
      expect(partitionLocal(findings.map((descriptor) => ({ descriptor })), { local: true, fileSet: new Set([manifest]) }).blocking).toHaveLength(1);
    },
  );
});

describe('checkEdges', () => {
  const edge = (from, to, extra) => ({ from, to, pair: PAIR, test: false, way: [], manifests: [], line: 7, ...extra });
  const one = edge('contracts/x.ts', 'scripts/a.mjs');
  const entry = 'contracts/x.ts -> scripts/a.mjs';
  const check = (edges, listed, mainPairs = null) => checkEdges({ edges, pairs: { [PAIR]: listed }, mainPairs });

  it('[A1] refuses a new import with its file, line and what to do', () => {
    const [finding, ...rest] = check([one], []);
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ kind: 'constellation-boundary-new', file: 'contracts/x.ts' });
    expect(finding.message).toContain('contracts/x.ts:7 imports scripts/a.mjs');
    expect(finding.message).toContain('Remove the import');
  });

  it('fails a run that is limited to the importing file, the imported file, the ownership map or the list', () => {
    for (const finding of [...check([one], []), ...check([], [entry], { [PAIR]: [entry] })]) {
      const { message, ...descriptor } = finding;
      const blocks = (file) => partitionLocal([{ message, descriptor }], { local: true, fileSet: new Set([file]) }).blocking.length === 1
        && partitionFindings([{ message, descriptor }], new Set([file])).blocking.length === 1;
      for (const file of ['contracts/x.ts', 'scripts/a.mjs', OWNERSHIP_PATH, ALLOWLIST_PATH]) expect(blocks(file), `${finding.kind} ${file}`).toBe(true);
      expect(blocks('contracts/other.ts')).toBe(false);
    }
  });

  it('fails a run that is limited to the package.json that chose the imported file, or that would choose it', () => {
    const blocks = (files, path) => {
      const [{ message, ...descriptor }, ...rest] = checkEdges({ edges: collect({ 'contracts/x.cjs': "require('./p');\n", ...files }), pairs: { [PAIR]: [] }, mainPairs: null });
      expect(rest).toEqual([]);
      return partitionLocal([{ message, descriptor }], { local: true, fileSet: new Set([path]) }).blocking.length;
    };
    const manifest = 'contracts/p/package.json';
    expect(blocks({ [manifest]: '{"main":"../../scripts/a.js"}', 'scripts/a.js': '' }, manifest)).toBe(1);
    expect(blocks({ 'contracts/x.cjs': "require('../scripts/p');\n", 'scripts/p/index.js': '' }, 'scripts/p/package.json')).toBe(1);
    expect(blocks({ 'contracts/x.cjs': "require('../scripts/a');\n", 'scripts/a.js': '' }, 'scripts/a/package.json')).toBe(0);
  });

  it('fails a run that is limited to a package.json that took a listed import away, or that chose a file on the way', () => {
    const run = (files, listed) => {
      const asked = new Map();
      const computed = [];
      const edges = collectEdges({ tracked: Object.keys(files), readText: (path) => files[path], map: MAP, asked, computed });
      const findings = checkEdges({ edges, computed, asked, pairs: { [PAIR]: listed }, mainPairs: null });
      const blocks = (path) => partitionLocal(findings.map(({ message, ...descriptor }) => ({ message, descriptor })), { local: true, fileSet: new Set([path]) }).blocking.length;
      return [kinds(findings), blocks('contracts/p/package.json'), blocks('contracts/other/package.json')];
    };
    const p = (main) => ({ 'contracts/p/package.json': JSON.stringify({ main }) });
    const x = { 'contracts/x.cjs': "require('./p');\n", 'contracts/y.cjs': '', 'scripts/a.js': '' };
    // It names another file, a file that is not there, or it is gone itself.
    for (const files of [{ ...x, ...p('../y.cjs') }, { ...x, ...p('gone.js') }, x]) expect(run(files, ['contracts/x.cjs -> scripts/a.js'])).toEqual([['constellation-boundary-stale'], 1, 0]);
    const helper = 'contracts/__tests__/helper.cjs';
    const way = { ...x, ...p('../__tests__/helper.cjs') };
    expect(run({ ...way, [helper]: "require('../../scripts/a');\n" }, [])).toEqual([['constellation-boundary-new'], 1, 0]);
    expect(run({ ...way, [helper]: "require('./more');\n", 'contracts/__tests__/more.js': 'import(name);\n' }, [])).toEqual([['constellation-boundary-computed'], 1, 0]);
  });

  it('fails a run that is limited to a package.json whose main gives no file, so that another file is found', () => {
    const manifest = 'scripts/p/package.json';
    const files = { 'contracts/x.cjs': "require('../scripts/p');\n", [manifest]: '{"main":"gone.js"}', 'scripts/p/index.ts': '' };
    const [{ message, ...descriptor }] = checkEdges({ edges: collect(files), pairs: { [PAIR]: [] }, mainPairs: null });
    expect(descriptor.files).toContain(manifest);
    expect(partitionLocal([{ message, descriptor }], { local: true, fileSet: new Set([manifest]) }).blocking).toHaveLength(1);
  });

  it('accepts an import that is listed here and on main', () => {
    expect(check([one], [entry], { [PAIR]: [entry] })).toEqual([]);
  });

  it('[A2] refuses a listed import that is gone', () => {
    expect(check([], [entry], { [PAIR]: [entry] })).toMatchObject([{ kind: 'constellation-boundary-stale', file: 'contracts/x.ts' }]);
  });

  it('[A2] refuses an import that arrives together with its entry', () => {
    expect(kinds(check([one], [entry], { [PAIR]: [] }))).toEqual(['constellation-boundary-grew']);
  });

  it('[A2] accepts a shorter list, and refuses a blocked pair that is taken out', () => {
    expect(check([], [], { [PAIR]: [entry] })).toEqual([]);
    expect(kinds(checkEdges({ edges: [one], pairs: {}, mainPairs: { [PAIR]: [] } }))).toEqual(['constellation-boundary-grew']);
  });

  it('accepts a first list, and a newly blocked pair with the imports of today', () => {
    expect(check([one], [entry], null)).toEqual([]);
    expect(check([one], [entry], {})).toEqual([]);
  });

  it('asks for a sorted list without repeats', () => {
    const two = edge('contracts/y.ts', 'scripts/a.mjs');
    expect(kinds(check([one, two], ['contracts/y.ts -> scripts/a.mjs', entry]))).toEqual(['constellation-boundary-order']);
    expect(kinds(check([one], [entry, entry]))).toEqual(['constellation-boundary-order']);
  });

  it('[A3] never blocks a test file, nor a pair that is only counted', () => {
    expect(check([{ ...one, test: true }, edge('blocks/x.ts', 'scripts/a.mjs', { pair: 'plateau -> longshore' })], [])).toEqual([]);
  });
});

describe('scanConstellationBoundary in a throwaway repository', () => {
  let root;
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd: root, encoding: 'utf8', maxBuffer: 1024 * 1024 }).trim();
  const write = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
  const list = (entries) => write(ALLOWLIST_PATH, JSON.stringify({ pairs: { [PAIR]: entries } }));
  const commit = () => { git('add', '-A'); git('commit', '-q', '--no-verify', '-m', 'fixture'); return git('rev-parse', 'HEAD'); };
  const scan = (base) => scanConstellationBoundary(root, { base });
  const found = (result) => result.errors.map((error) => error.descriptor.kind);
  let base;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'constellation-boundary-'));
    git('init', '-q', '--template=');
    write(OWNERSHIP_PATH, JSON.stringify({ ...MAP, rules: [...MAP.rules, { glob: 'config/**', destination: 'repo-local' }] }));
    write('scripts/a.mjs', '');
    write('contracts/x.ts', '');
    list([]);
    base = commit();
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('[A1] fails on a scratch file with a planted import, committed or not, and passes when the import is removed', () => {
    expect(found(scan(base))).toEqual([]);
    write('contracts/scratch.ts', "\nimport { a } from '../scripts/a.mjs';\n");
    expect(scan(base).errors).toMatchObject([{ descriptor: { kind: 'constellation-boundary-new', file: 'contracts/scratch.ts' } }]);
    expect(scan(base).errors[0].message).toContain('contracts/scratch.ts:2 imports scripts/a.mjs');
    commit();
    expect(found(scan(base))).toEqual(['constellation-boundary-new']);
    write('contracts/scratch.ts', '\n');
    expect(found(scan(base))).toEqual([]);
  });

  it('[A2] refuses the import and its entry in one change, against the list on main', () => {
    write('contracts/x.ts', "import '../scripts/a.mjs';\n");
    list(['contracts/x.ts -> scripts/a.mjs']);
    expect(found(scan(base))).toEqual(['constellation-boundary-grew']);
  });

  it('[A3] counts a test file apart and lets it pass', () => {
    write('contracts/__tests__/x.test.ts', "import '../../scripts/a.mjs';\n");
    const result = scan(base);
    expect(result).toMatchObject({ errors: [], counts: {}, testCounts: { [PAIR]: 1 } });
    expect(result.message).toBe(`Imports between planned homes: 0, and 1 in test files. Blocked: ${PAIR} 0. Counted only: none.`);
  });

  it('accepts the change that adds the list, and says so when it cannot look', () => {
    git('rm', '-q', '--cached', ALLOWLIST_PATH);
    git('commit', '-q', '--no-verify', '-m', 'without the list');
    expect(found(scan(git('rev-parse', 'HEAD')))).toEqual([]);
    expect(scan(null).errors[0].message).toContain('Fetch origin/main');
    write(ALLOWLIST_PATH, '{"pairs":[]}');
    expect(found(scan(base))).toEqual(['constellation-boundary-failed']);
    rmSync(join(root, OWNERSHIP_PATH));
    expect(found(scan(base))).toEqual(['constellation-boundary-failed']);
  });

  it.each(['#', '?'])('fails a run limited to a package.json that is deleted, also with a "%s" in its folder', (mark) => {
    const manifest = `scripts/p${mark}v/package.json`;
    write('contracts/x.cjs', `require('../scripts/p${mark}v');\nrequire('../scripts/q${mark}made-up-value');\n`);
    write(manifest, '{"main":"../../contracts/y.cjs"}');
    write('contracts/y.cjs', '');
    write('scripts/p/index.js', '');
    write('scripts/q/index.js', '');
    const before = commit();
    const limited = () => {
      const { errors } = scan(before);
      expect(JSON.stringify(errors)).not.toContain('made-up-value');
      const own = errors.filter(({ descriptor }) => descriptor.files.includes('scripts/p/index.js'));
      return [own.length, partitionLocal(own, { local: true, fileSet: new Set([manifest]) }).blocking.length];
    };
    expect(limited()).toEqual([0, 0]);
    // Deleted in the folder alone, then also in git.
    rmSync(join(root, manifest));
    expect(limited()).toEqual([1, 1]);
    commit();
    expect(limited()).toEqual([1, 1]);
  });

  it.each(['#', '?'])('fails that run also where only the files that git lists have the deleted package.json, with a "%s"', (mark) => {
    const manifest = `scripts/p${mark}v/package.json`;
    write('contracts/x.cjs', `require('../scripts/p${mark}v');\n`);
    write('scripts/p/index.js', '');
    const before = commit();
    const limited = () => scan(before).errors.map((error) => [
      error.descriptor.files.includes(manifest), partitionLocal([error], { local: true, fileSet: new Set([manifest]) }).blocking.length]);
    expect(limited()).toEqual([[false, 0]]);
    write(manifest, '{"main":"../../contracts/y.cjs"}');
    write('contracts/y.cjs', '');
    git('add', '--', manifest);
    expect(limited()).toEqual([]);
    rmSync(join(root, manifest));
    expect(limited()).toEqual([[true, 1]]);
    // Committed on the branch, then deleted in git too: only the last commit has it.
    write(manifest, '{"main":"../../contracts/y.cjs"}');
    commit();
    expect(limited()).toEqual([]);
    git('rm', '-q', '--', manifest);
    expect(limited()).toEqual([[true, 1]]);
  });

  it('reports a failure to look at the place where it happened', () => {
    const failure = () => {
      const { errors: [{ message, descriptor }, ...rest] } = scan(base);
      expect(rest).toEqual([]);
      expect(descriptor.kind).toBe('constellation-boundary-failed');
      if (descriptor.file) expect(message).toContain(`, at ${descriptor.file}: `);
      return descriptor.file;
    };
    write('unknown/x.mjs', "import '../scripts/a.mjs';\n");
    commit();
    expect(failure()).toBe('unknown/x.mjs');
    git('rm', '-q', '-f', 'unknown/x.mjs');
    symlinkSync('loop.ts', join(root, 'contracts/loop.ts'));
    expect(failure()).toBe('contracts/loop.ts');
    rmSync(join(root, 'contracts/loop.ts'));
    const map = readFileSync(join(root, OWNERSHIP_PATH), 'utf8');
    write(OWNERSHIP_PATH, '{"order":"other"}');
    expect(failure()).toBe(OWNERSHIP_PATH);
    write(OWNERSHIP_PATH, map);
    write(ALLOWLIST_PATH, '{');
    expect(failure()).toBe(ALLOWLIST_PATH);
    rmSync(join(root, '.git'), { recursive: true });
    expect(failure()).toBe(undefined);
  });

  it('refuses an untracked file with two homes, as the importing and as the imported file', () => {
    write(OWNERSHIP_PATH, JSON.stringify({ ...MAP, rules: [...MAP.rules, { glob: 'config/**', destination: 'repo-local' }, { glob: '**/both.ts', destination: 'plateau' }] }));
    const failsAt = (path) => {
      expect(scan(base).errors).toMatchObject([{ descriptor: { kind: 'constellation-boundary-failed', file: path } }]);
      expect(scan(base).errors[0].message).toContain(`Double-classified path: ${path}`);
    };
    write('contracts/both.ts', "import '../scripts/a.mjs';\n");
    failsAt('contracts/both.ts');
    rmSync(join(root, 'contracts/both.ts'));
    expect(found(scan(base))).toEqual([]);
    write('scripts/both.ts', '');
    write('contracts/x.ts', "import '../scripts/both';\n");
    failsAt('scripts/both.ts');
  });

  it.each([
    ['a JSON file', '../scripts/build-grouping', 'scripts/build-grouping.json'],
    ['a native file', '../scripts/native', 'scripts/native.node'],
    ['the .js file before the others', '../scripts/many', 'scripts/many.js'],
    ['the file with exactly this name first', '../scripts/exact', 'scripts/exact'],
    ['a folder with index.js', '../scripts/folder', 'scripts/folder/index.js'],
    ['a folder with index.json', '../scripts/data', 'scripts/data/index.json'],
    ['a folder with index.node', '../scripts/addon', 'scripts/addon/index.node'],
    ['a file before a folder of the same name', '../scripts/same', 'scripts/same.js'],
    ['the folder when the path ends in a slash', '../scripts/same/', 'scripts/same/index.js'],
    ['the folder when the path ends in a dot', '../scripts/same/.', 'scripts/same/index.js'],
    ['the parent folder', '..', 'index.js'],
    ['the main file of a folder', '../scripts/main', 'scripts/main/lib/start.js'],
    ['a main that is a folder', '../scripts/main-folder', 'scripts/main-folder/lib/index.json'],
    ['a main with a slash at the end, and a file of that name', '../scripts/main-slash', 'scripts/main-slash/lib.js'],
    ['a main with a slash at the end, and only the folder', '../scripts/main-slash-folder', 'scripts/main-slash-folder/lib/index.js'],
    ['the index when the main file is not there', '../scripts/main-gone', 'scripts/main-gone/index.json'],
    ['the index when there is no main', '../scripts/main-none', 'scripts/main-none/index.js'],
    ['a name with a # in it', '../scripts/odd#name', 'scripts/odd#name.js'],
    ['an absolute main inside the repository', '../scripts/m-inside', 'scripts/many.js', 'scripts/m-inside/index.js'],
    ['an absolute main that is a folder inside the repository', '../scripts/m-inside-folder', 'scripts/folder/index.js', 'scripts/m-inside-folder/index.js'],
    ['an absolute main outside the repository that is not there', '../scripts/m-outside', 'scripts/m-outside/index.js'],
    ['an absolute main inside the repository that is not there', '../scripts/m-missing', 'scripts/m-missing/index.js'],
    ['a main that leaves the repository and comes back', '../scripts/m-back', 'scripts/exact', 'scripts/m-back/index.js'],
    ['a main that leaves the repository', '../scripts/m-away', 'scripts/m-away/index.js'],
    ['an empty main, and a file beside the folder', '../scripts/m-empty/', 'scripts/m-empty/index.js'],
    ['a main that is no text', '../scripts/m-number', 'scripts/m-number/index.js'],
    ['a main that is a dot', '../scripts/m-dot', 'scripts/m-dot/index.js'],
    ['a main that is a dot, and a file beside the folder', '../scripts/m-dot-file/', 'scripts/m-dot-file.js'],
    ['a main that is a dot and a slash', '../scripts/m-dot-slash/', 'scripts/m-dot-slash.js'],
    ['a main that is the parent folder', '../scripts/m-up', 'scripts/index.js'],
    ['a main that is the folder of the repository', '../scripts/m-root', 'index.js'],
    ['a main with a backslash', '../scripts/m-backslash', 'scripts/m-backslash/index.js'],
    ['a main that is a folder with its own package.json', '../scripts/m-own', 'scripts/m-own/lib/index.js'],
  ])('resolves require as Node does: %s', (_name, path, to, ...also) => {
    const files = Object.fromEntries(['build-grouping.json', 'native.node', 'many.mjs', 'many.json', 'many.js', 'exact', 'exact.js', 'folder/index.js', 'folder/index.json',
      'folder/index.mjs', 'data/index.json', 'data/index.node', 'addon/index.node', 'same.js', 'same/index.js', 'main/lib/start.js', 'main/index.js',
      'main-slash/lib.js', 'main-slash/lib/index.js', 'main-slash-folder/lib/index.js', 'main-folder/lib/index.json', 'main-gone/index.json', 'main-none/index.js', 'odd#name.js'].map((name) => [`scripts/${name}`, '{}']));
    Object.assign(files, {
      'index.js': '', 'contracts/x.cjs': `require('${path}');\n`, 'scripts/main/package.json': '{"main":"lib/start"}', 'scripts/main-folder/package.json': '{"main":"./lib"}',
      'scripts/main-slash/package.json': '{"main":"lib/"}', 'scripts/main-slash-folder/package.json': '{"main":"lib/"}',
      'scripts/main-gone/package.json': '{"main":"gone.js"}', 'scripts/main-none/package.json': '{}',
      'scripts/index.js': '', 'scripts/m-empty.js': '', 'scripts/m-dot-file.js': '', 'scripts/m-dot-slash.js': '', 'scripts/m-outside/planned/start.js': '',
      'scripts/m-backslash/lib/start.js': '', 'scripts/m-own/lib/index.js': '', 'scripts/m-own/lib/other.js': '', 'scripts/m-own/lib/package.json': '{"main":"other.js"}',
    });
    const mains = {
      inside: join(root, 'scripts/many'), 'inside-folder': join(root, 'scripts/folder/'), outside: '/planned/start.js', missing: join(root, 'scripts/gone.js'),
      back: `../../../${basename(root)}/scripts/exact`, away: '../../../planned/start.js', empty: '', number: 5, dot: '.', 'dot-file': '.', 'dot-slash': './', up: '..', root: '../..',
      backslash: 'lib\\start.js', own: 'lib',
    };
    for (const [name, main] of Object.entries(mains)) Object.assign(files, { [`scripts/m-${name}/package.json`]: JSON.stringify({ main }), [`scripts/m-${name}/index.js`]: '' });
    for (const [file, text] of Object.entries(files)) write(file, text);
    // Node itself is asked first, so the table cannot be wrong.
    expect(relative(realpathSync(root), createRequire(join(root, 'contracts/x.cjs')).resolve(path))).toBe(to);
    expect(collectEdges({ tracked: Object.keys(files), readText: (file) => files[file], map: MAP, roots: [root] }).map((edge) => edge.to)).toEqual([to, ...also].sort());
  });

  it.each([
    ['an absolute main', (at) => join(at, 'contracts/ok.js')],
    ['a main that leaves the repository and comes back', (at) => `../../../${basename(at)}/contracts/ok.js`],
  ])('counts the index file too for %s, whether the file that it names is there or not', (_name, main) => {
    write('contracts/x.ts', "require('../scripts/main');\n");
    write('scripts/main/index.js', '');
    write('scripts/main/package.json', JSON.stringify({ main: main(root) }));
    const messages = () => scan(base).errors.map((error) => error.message);
    const wanted = [expect.stringContaining('contracts/x.ts:1 imports scripts/main/index.js')];
    expect(messages()).toEqual(wanted);
    write('contracts/ok.js', '');
    expect(messages()).toEqual(wanted);
  });

  it('follows an absolute main, by the name of the repository that is given and by its real one', () => {
    write('contracts/x.ts', "require('../scripts/main');\n");
    const link = join(root, 'link');
    symlinkSync(realpathSync(root), link);
    for (const name of [link, realpathSync(root)]) {
      write('scripts/main/package.json', JSON.stringify({ main: join(name, 'scripts/a.mjs') }));
      expect(scanConstellationBoundary(link, { base }).errors.map((error) => error.message)).toEqual([expect.stringContaining('contracts/x.ts:1 imports scripts/a.mjs')]);
    }
  });

  it('counts the index file for a main outside the repository, also when Node finds that file', () => {
    const outside = fileURLToPath(import.meta.url);
    const files = { 'contracts/x.cjs': "require('../scripts/main');\n", 'scripts/main/package.json': JSON.stringify({ main: outside }), 'scripts/main/index.js': '' };
    for (const [file, text] of Object.entries(files)) write(file, text);
    expect(createRequire(join(root, 'contracts/x.cjs')).resolve('../scripts/main')).toBe(realpathSync(outside));
    expect(scan(base).errors.map((error) => error.message)).toEqual([expect.stringContaining('contracts/x.cjs:1 imports scripts/main/index.js')]);
  });

  it('counts the pairs that do not block, and names them in the output', () => {
    write('blocks/x.ts', "import '../scripts/a.mjs';\n");
    const result = scan(base);
    expect(result).toMatchObject({ errors: [], counts: { 'plateau -> longshore': 1 } });
    expect(result.message).toContain(`Blocked: ${PAIR} 0. Counted only: plateau -> longshore 1.`);
  });

  it('refuses a computed import and a file with an error in a blocked home, and counts the others', () => {
    write('contracts/x.ts', '\nimport(name);\n');
    write('blocks/x.ts', 'import(name);\n');
    write('contracts/__tests__/x.test.ts', 'import(name);\n');
    const result = scan(base);
    expect(result.errors).toMatchObject([{ descriptor: { kind: 'constellation-boundary-computed', file: 'contracts/x.ts', files: [OWNERSHIP_PATH, ALLOWLIST_PATH] } }]);
    expect(result.errors[0].message).toBe('contracts/x.ts:2 imports a path that is computed, so it cannot be checked against the boundary of standard-def (#5482). Write each path as one fixed text.');
    expect(result.computed.map(({ from, home, test }) => [from, home, test]).sort()).toEqual([['blocks/x.ts', 'plateau', false], ['contracts/__tests__/x.test.ts', 'standard-def', true], ['contracts/x.ts', 'standard-def', false]]);
    expect(result.message).toContain('Not followed, because the path is computed, a text is run as code, or the file cannot be parsed: 2, and 1 in test files.');
    // Test code that other code imports counts as other code.
    write('contracts/x.ts', '\nimport(name);\nimport(other);\n');
    expect(scan(base).errors.map((error) => error.message.split(' ')[0])).toEqual(['contracts/x.ts:2', 'contracts/x.ts:3']);
    write('contracts/x.ts', "import './__tests__/x.test';\n");
    expect(scan(base).errors.map((error) => error.message)).toEqual([expect.stringContaining('other code imports it: contracts/x.ts > contracts/__tests__/x.test.ts.')]);
    rmSync(join(root, 'contracts/__tests__'), { recursive: true });
    write('blocks/x.ts', 'const = 1;\n');
    write('contracts/x.ts', "\nconst = 1;\nimport '../scripts/a.mjs';\n");
    expect(found(scan(base))).toEqual(['constellation-boundary-computed', 'constellation-boundary-new']);
    expect(scan(base).errors[0].message).toContain('contracts/x.ts:2 cannot be read as JavaScript or TypeScript');
  });

  it('names the package.json that took a listed import away', () => {
    write('contracts/x.cjs', "require('./p');\n");
    write('contracts/p/package.json', '{"main":"gone.js"}');
    list(['contracts/x.cjs -> scripts/a.mjs']);
    base = commit();
    expect(scan(base).errors).toMatchObject([{ descriptor: { kind: 'constellation-boundary-stale', files: ['scripts/a.mjs', 'contracts/p/package.json', OWNERSHIP_PATH, ALLOWLIST_PATH] } }]);
  });

  it('says clearly that a configuration file has a byte-order mark, and that a file is in UTF-16', () => {
    for (const path of [OWNERSHIP_PATH, ALLOWLIST_PATH]) {
      const before = readFileSync(join(root, path), 'utf8');
      write(path, `\ufeff${before}`);
      expect(failure()).toEqual([path, 'starts with a byte-order mark; save it without one']);
      write(path, before);
    }
    write('contracts/x.ts', "\ufeffimport '../scripts/a.mjs';\n");
    expect(found(scan(base))).toEqual(['constellation-boundary-new']);
    for (const bytes of [Buffer.from("\ufeffimport '../scripts/a.mjs';\n", 'utf16le'), Buffer.from("\ufeffimport '../scripts/a.mjs';\n", 'utf16le').swap16()]) {
      write('contracts/x.ts', bytes);
      expect(failure()).toEqual(['contracts/x.ts', 'is written in UTF-16; only UTF-8 is read']);
    }
  });

  it('does not count a file that was deleted but is still listed', () => {
    write('contracts/x.ts', "import '../scripts/a.mjs';\n");
    list(['contracts/x.ts -> scripts/a.mjs']);
    base = commit();
    expect(found(scan(base))).toEqual([]);
    rmSync(join(root, 'scripts/a.mjs'));
    expect(found(scan(base))).toEqual(['constellation-boundary-stale']);
    write('scripts/a.mjs/readme.md', 'a folder took its place');
    expect(found(scan(base))).toEqual(['constellation-boundary-stale']);
    rmSync(join(root, 'scripts'), { recursive: true });
    write('scripts', 'a file took the place of the folder');
    expect(found(scan(base))).toEqual(['constellation-boundary-stale']);
  });

  /** The one failure of a scan: its file, and what the message says after the name of the file. `files`: other file calls for it. */
  const failure = (files) => {
    const { errors, message } = scanConstellationBoundary(root, { base, files });
    expect(errors).toMatchObject([{ message, descriptor: { kind: 'constellation-boundary-failed' } }]);
    const { file } = errors[0].descriptor;
    return [file, message.split(`, at ${file}: `)[1]];
  };

  it('reads only regular files of a limited size, and names any other', () => {
    write('contracts/x.ts', ' '.repeat(MAX_BYTES));
    expect(found(scan(base))).toEqual([]);
    truncateSync(join(root, 'contracts/x.ts'), MAX_BYTES + 1);
    expect(failure()).toEqual(['contracts/x.ts', `has more than ${MAX_BYTES} bytes`]);
    write('contracts/x.ts', '');
    for (const target of ['x.ts', 'gone.ts', '/dev/zero']) {
      symlinkSync(target, join(root, 'contracts/link.ts'));
      expect(failure()).toEqual(['contracts/link.ts', 'is a link; only a regular file is read']);
      rmSync(join(root, 'contracts/link.ts'));
    }
  });

  it('follows a path of at most 4096 characters, and names the file with a longer one', () => {
    /** A path of `length` characters to scripts/a.mjs. */
    const path = (length) => `../scripts/${'/'.repeat(length - 16)}a.mjs`;
    expect(path(4096)).toHaveLength(4096);
    const reason = 'has a path of more than 4096 characters, which is not followed';
    for (const code of [(to) => `require('${to}');\n`, (to) => `import '${to}';\n`, (to) => `import('${to}');\n`, (to) => `vi.mock('${to}');\n`]) {
      write('contracts/x.ts', code(path(4096)));
      expect(found(scan(base))).toEqual(['constellation-boundary-new']);
      write('contracts/x.ts', code(path(4097)));
      expect(failure()).toEqual(['contracts/x.ts', reason]);
    }
    write('contracts/x.ts', "require('../scripts/main');\n");
    const main = (length) => write('scripts/main/package.json', JSON.stringify({ main: `../${'/'.repeat(length - 8)}a.mjs` }));
    main(4096);
    expect(found(scan(base))).toEqual(['constellation-boundary-new']);
    main(4097);
    expect(failure()).toEqual(['scripts/main/package.json', reason]);
  });

  const LINKED = 'is in a linked folder, which is not followed';

  it('refuses a listed file in a linked folder, whether it is there or not', () => {
    const outside = mkdtempSync(join(tmpdir(), 'constellation-boundary-outside-'));
    try {
      write('contracts/deep/er/y.ts', '');
      write('scripts/deep/notes.md', '');
      commit();
      mkdirSync(join(outside, 'er'));
      for (const [folder, path] of [['contracts/deep', 'contracts/deep/er/y.ts'], ['scripts/deep', 'scripts/deep/notes.md']]) {
        renameSync(join(root, folder), join(root, 'kept'));
        symlinkSync(outside, join(root, folder));
        expect(failure()).toEqual([path, LINKED]);
        writeFileSync(join(outside, 'er/y.ts'), "import '../../../scripts/a.mjs';\n");
        writeFileSync(join(outside, 'notes.md'), '');
        expect(failure()).toEqual([path, LINKED]);
        rmSync(join(root, folder));
        renameSync(join(root, 'kept'), join(root, folder));
        expect(found(scan(base))).toEqual([]);
      }
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('reads a file to its end when it comes in small parts, and closes each file', () => {
    const open = new Set();
    let opened = 0;
    let parts = 0;
    const files = {
      openSync: (...args) => { const file = openSync(...args); open.add(file); opened += 1; return file; },
      readSync: (file, bytes, start, length, place) => { parts += 1; return readSync(file, bytes, start, Math.min(length, 700), place); },
      closeSync: (file) => { open.delete(file); closeSync(file); },
    };
    write('contracts/x.ts', `${' '.repeat(1000)}\nimport '../scripts/a.mjs';\n`);
    write('contracts/y.ts', Buffer.from('\ufeffa', 'utf16le'));
    expect(failure(files)[0]).toBe('contracts/y.ts');
    rmSync(join(root, 'contracts/y.ts'));
    [opened, parts] = [0, 0];
    expect(found(scanConstellationBoundary(root, { base, files }))).toEqual(['constellation-boundary-new']);
    // The two configuration files, contracts/x.ts and scripts/a.mjs. Each takes a part more to find its end, contracts/x.ts two.
    expect([opened, parts]).toEqual([4, 8]);
    expect([...open]).toEqual([]);
  });

  it('fails for a file that ends before the size that it has', () => {
    const file = join(root, 'contracts/x.ts');
    const text = `${' '.repeat(1000)}\nimport '../scripts/a.mjs';\n`;
    writeFileSync(file, text);
    let mine;
    let parts = 0;
    // One part, then no more, while the size and the time of the file stay as they are.
    expect(failure({
      openSync: (path, ...more) => { const opened = openSync(path, ...more); if (path === file) mine = opened; return opened; },
      readSync: (opened, bytes, start, length, place) => {
        if (opened !== mine) return readSync(opened, bytes, start, length, place);
        parts += 1;
        return parts === 1 ? readSync(opened, bytes, start, Math.min(length, 700), place) : 0;
      },
      closeSync: (opened) => { if (opened === mine) mine = undefined; closeSync(opened); },
    })).toEqual(['contracts/x.ts', 'changed while it was read; run the check again']);
  });

  it('gives an empty list of what is not followed when it could not look', () => {
    write(OWNERSHIP_PATH, 'no JSON');
    expect(scan(base).computed).toEqual([]);
  });

  it('reads the file that it opened, whatever takes its place in between', () => {
    const outside = mkdtempSync(join(tmpdir(), 'constellation-boundary-outside-'));
    const file = join(root, 'contracts/x.ts');
    const folder = join(root, 'contracts');
    const kept = join(root, 'kept');
    /** The failure of a scan in which `first` runs just before contracts/x.ts is opened, and `then` just after. */
    const during = (first, then = () => {}) => {
      let swaps = 0;
      const result = failure({ openSync: (path, ...more) => {
        if (path !== file) return openSync(path, ...more);
        swaps += 1;
        first();
        try { return openSync(path, ...more); } finally { then(); }
      } });
      expect(swaps, 'contracts/x.ts was opened by the given call').toBe(1);
      return result;
    };
    const away = () => { renameSync(folder, kept); symlinkSync(outside, folder); };
    const back = () => { rmSync(folder); renameSync(kept, folder); };
    try {
      writeFileSync(join(outside, 'x.ts'), "import '../scripts/a.mjs';\n");
      expect(during(away)).toEqual(['contracts/x.ts', LINKED]);
      back();
      const changed = ['contracts/x.ts', 'changed while it was read; run the check again'];
      expect(during(away, back)).toEqual(changed);
      // An editor that saves by putting a new file in its place, and a file that is deleted.
      expect(during(() => {}, () => { writeFileSync(join(root, 'new'), ''); renameSync(join(root, 'new'), file); })).toEqual(changed);
      expect(during(() => {}, () => rmSync(file))).toEqual(changed);
      writeFileSync(file, '');
      // The same number of a file on another disk.
      expect(failure({ fstatSync: (opened) => Object.assign(fstatSync(opened), { dev: -1 }) })[1]).toBe(changed[1]);
      expect(during(() => {}, () => appendFileSync(file, ' '.repeat(MAX_BYTES + 1)))).toEqual(['contracts/x.ts', `has more than ${MAX_BYTES} bytes`]);
      expect(during(() => { rmSync(file); symlinkSync(join(outside, 'x.ts'), file); })).toEqual(['contracts/x.ts', 'is a link; only a regular file is read']);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('refuses a file that is written in place while it is read', () => {
    const file = join(root, 'contracts/x.ts');
    /** What a scan gives in which `change` runs after the first part of contracts/x.ts was read. */
    const during = (change) => {
      writeFileSync(file, `${' '.repeat(2000)}\n`);
      // Long ago, so that a clock with large steps gives another time now.
      utimesSync(file, 1, 1);
      let mine;
      let changes = 0;
      const result = scanConstellationBoundary(root, { base, files: {
        openSync: (path, ...more) => { const opened = openSync(path, ...more); if (path === file) mine = opened; return opened; },
        readSync: (opened, bytes, start, length, place) => {
          const more = readSync(opened, bytes, start, Math.min(length, 700), place);
          if (opened === mine && !changes) { changes += 1; change(); }
          return more;
        },
        closeSync: (opened) => { if (opened === mine) mine = undefined; closeSync(opened); },
      } });
      expect(changes, 'contracts/x.ts was changed between two parts').toBe(1);
      return result.errors.map((error) => [error.descriptor.file, error.message.split(': ').at(-1)]);
    };
    const changed = [['contracts/x.ts', 'changed while it was read; run the check again']];
    const text = "import '../scripts/a.mjs';\n";
    // The same size, then another size with the time of before.
    expect(during(() => writeFileSync(file, text + ' '.repeat(2001 - text.length)))).toEqual(changed);
    expect(during(() => { appendFileSync(file, ' '); utimesSync(file, 1, 1); })).toEqual(changed);
    expect(during(() => { truncateSync(file, 10); utimesSync(file, 1, 1); })).toEqual(changed);
    // A file that only gets another name for a moment holds the same.
    expect(during(() => { renameSync(file, join(root, 'other')); renameSync(join(root, 'other'), file); })).toEqual([]);
  });

  it('never reads more than MAX_BYTES and one byte of a file', () => {
    const file = join(root, 'contracts/x.ts');
    writeFileSync(file, '');
    truncateSync(file, MAX_BYTES + 1000);
    for (const part of [Infinity, 1024 * 1024]) {
      let mine;
      let total = 0;
      let furthest = 0;
      const failed = failure({
        openSync: (path, ...more) => { const opened = openSync(path, ...more); if (path === file) mine = opened; return opened; },
        readSync: (opened, bytes, start, length, place) => {
          const more = readSync(opened, bytes, start, Math.min(length, part), place);
          if (opened === mine) { total += more; furthest = Math.max(furthest, start + length); }
          return more;
        },
      });
      expect([failed, total, furthest]).toEqual([['contracts/x.ts', `has more than ${MAX_BYTES} bytes`], MAX_BYTES + 1, MAX_BYTES + 1]);
    }
  });

  it('fails by name for a file that is nested too deeply for the parser', () => {
    write('contracts/x.ts', `${'('.repeat(100_000)}1${')'.repeat(100_000)};\nimport '../scripts/a.mjs';\n`);
    expect(failure()).toEqual(['contracts/x.ts', 'is nested too deeply to read']);
  });

  it('does not wait for a pipe in the place of a file', () => {
    rmSync(join(root, 'contracts/x.ts'));
    execFileSync('mkfifo', [join(root, 'contracts/x.ts')]);
    // In a process of its own, so that waiting fails this test instead of stopping the whole run.
    const code = `import { scanConstellationBoundary } from ${JSON.stringify(pathToFileURL(join(ROOT, 'scripts/lib/constellation-boundary.mjs')).href)};
      console.log(scanConstellationBoundary(${JSON.stringify(root)}, { base: ${JSON.stringify(base)} }).message);`;
    const run = spawnSync(process.execPath, ['--input-type=module', '--eval', code], { encoding: 'utf8', timeout: 10_000, killSignal: 'SIGKILL' });
    expect(run.stdout).toContain(', at contracts/x.ts: is not a regular file');
  }, 20_000);

  it('refuses a configuration file that is a link, is in a linked folder, or is not there', () => {
    const outside = mkdtempSync(join(tmpdir(), 'constellation-boundary-outside-'));
    try {
      for (const path of [OWNERSHIP_PATH, ALLOWLIST_PATH]) {
        const text = readFileSync(join(root, path), 'utf8');
        writeFileSync(join(outside, 'valid.json'), text);
        rmSync(join(root, path));
        expect(failure()).toEqual([path, 'is not there']);
        symlinkSync(join(outside, 'valid.json'), join(root, path));
        expect(failure()).toEqual([path, 'is a link; only a regular file is read']);
        rmSync(join(root, path));
        write(path, text);
      }
      expect(found(scan(base))).toEqual([]);
      renameSync(join(root, 'config'), join(outside, 'config'));
      symlinkSync(join(outside, 'config'), join(root, 'config'));
      expect(failure()).toEqual([ALLOWLIST_PATH, LINKED]);
      // Also when git does not list it.
      git('rm', '-q', '-r', '--cached', 'config');
      expect(failure()).toEqual([OWNERSHIP_PATH, LINKED]);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('says only "malformed" for a file that is no JSON, never what is in it', () => {
    const text = 'some words that are no JSON';
    for (const path of [OWNERSHIP_PATH, ALLOWLIST_PATH]) {
      const before = readFileSync(join(root, path), 'utf8');
      write(path, text);
      expect(failure()).toEqual([path, 'malformed']);
      expect(JSON.stringify(scan(base))).not.toContain('words');
      write(path, before);
    }
    write('scripts/folder/package.json', text);
    write('contracts/x.ts', "require('../scripts/folder');\n");
    expect(failure()).toEqual(['scripts/folder/package.json', 'malformed']);
    write('contracts/x.ts', '');
    write(ALLOWLIST_PATH, text);
    base = commit();
    list([]);
    expect(failure()).toEqual([ALLOWLIST_PATH, 'malformed']);
    write(ALLOWLIST_PATH, 'null');
    expect(failure()).toEqual([ALLOWLIST_PATH, `${ALLOWLIST_PATH} must hold "pairs": an object with a list of "from -> to" texts per pair`]);
  });

  it('finds the commit that it shares with main by itself', () => {
    expect(scanConstellationBoundary(root).errors[0].message).toContain('no common commit with origin/main');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    expect(found(scanConstellationBoundary(root))).toEqual([]);
  });

  it('leaves out a tracked file that was deleted', () => {
    rmSync(join(root, 'contracts/x.ts'));
    expect(found(scan(base))).toEqual([]);
  });
});

describe('this repository', () => {
  it('[A2] has exactly the listed imports in the blocked pairs, and standard-def into longshore has none', () => {
    const result = scanConstellationBoundary(ROOT, { base: 'HEAD' });
    // An uncommitted list is compared with the one in HEAD; everything else is today's tree.
    expect(result.errors).toEqual([]);
    expect(result.counts[PAIR] ?? 0).toBe(0);
    expect(JSON.parse(readFileSync(join(ROOT, ALLOWLIST_PATH), 'utf8')).pairs).toEqual({ [PAIR]: [] });
  });

  it('is checked by check:standards, which fails on every finding', () => {
    const checker = readFileSync(join(ROOT, 'scripts', 'check-standards.mjs'), 'utf8');
    expect(checker).toContain("import { scanConstellationBoundary } from './lib/constellation-boundary.mjs';");
    expect(checker).toContain('const constellationBoundary = scanConstellationBoundary(ROOT);');
  });

  it('lets a failure to look fail check:standards in every mode, and scopes the other findings', () => {
    const checker = readFileSync(join(ROOT, 'scripts', 'check-standards.mjs'), 'utf8');
    // The real lines of the check, from this rule up to its report.
    const part = checker.slice(checker.indexOf('const constellationBoundary = '), checker.indexOf('// ── Report ──'));
    const failures = [{ kind: 'constellation-boundary-failed' }, { kind: 'constellation-boundary-failed', file: 'contracts/x.ts' }]
      .map((descriptor) => ({ message: 'could not look', descriptor }));
    const other = { message: 'new import', descriptor: { kind: 'constellation-boundary-new', file: 'contracts/x.ts' } };
    for (const scope of [[], ['--scope=mine']]) {
      for (const local of [false, true]) {
        for (const files of [null, [], ['contracts/own.ts']]) {
          for (const finding of [...failures, other]) {
            const errors = [];
            const context = {
              errors, err: (message, descriptor) => errors.push({ message, descriptor }), mark: () => {}, ROOT: '', join: (...parts) => parts.join('/'),
              scanConstellationBoundary: () => ({ errors: [finding] }), process: { argv: scope },
              LOCAL_MODE: local, LOCAL_FILES_LIST: files, filesArgEarly: files ? '--files=' : undefined,
              EFFECTIVE_FILES: files && new Set(files), LINKED_FILES: null, readFileSync: () => '', execFileSync: () => '',
              parseClaims: () => ({}), porcelainFiles: () => [], mineFiles: () => new Set(['contracts/own.ts']), partitionFindings, partitionLocal,
            };
            runInNewContext(`${part}\nglobalThis.notes = externalErrors;`, context);
            const blocks = finding !== other || (!scope.length && !files);
            expect([errors.length, context.notes.length], JSON.stringify({ scope, local, files, finding })).toEqual(blocks ? [1, 0] : [0, 1]);
          }
        }
      }
    }
  });
});
