/** @file constellation-boundary.test.mjs — imports between planned homes: counted, and refused in the blocked pairs (#5482). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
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
    ['a template with a computed query', 'await import(`../scripts/a.mjs?v=${n}`);'],
    ['a template with a computed fragment', 'await import(`../scripts/a.mjs#${n}`);'],
    ['a template in require with a computed query', 'require(`../scripts/a.mjs?v=${n}`);'],
    ['a computed query with quotes in it', "await import(`../scripts/a.mjs?v=${stamp('now')}&w=${{ a: 1 }.a}`);"],
    ['a computed query with a template in it', 'await import(`../scripts/a.mjs?v=${on ? `one` : 2}`);'],
    ['a static import before a line that starts with a plus', "import '../scripts/a.mjs'\n+n;"],
    ['a computed query with nested braces', 'await import(`../scripts/a.mjs?v=${JSON.stringify({ a: { b: 1 } })}`);'],
    ['a computed query with a lone brace in quotes', "await import(`../scripts/a.mjs?v=${n + '{'}`);"],
    ['a computed query with a call after it', 'await import(`../scripts/a.mjs?v=${n}`.trim());'],
    ['a path with a type in angle brackets', "await import('../scripts/a.mjs' as Path<string>);"],
    ['a path with two types', "require('../scripts/a.mjs' as string | URL);"],
    ['a path with a "!"', "await import('../scripts/a.mjs'!);"],
    ['quotes in the query of a static import', "import \"../scripts/a.mjs?q='x'\";"],
    ['quotes in the fragment of a dynamic import', "await import('../scripts/a.mjs#\"x\"');"],
    ['quotes in the query of a template', "await import(`../scripts/a.mjs?q='x'`);"],
    ['quotes in the query of require', "require('../scripts/a.mjs?q=`x`');"],
    ['a query that is changed by a call', "require('../scripts/a.mjs?v=1'.replace('1', n));"],
    ['an escaped quote in a query', "require('../scripts/a.mjs?q=\\'x');"],
    ['a joined query after a type', "await import('../scripts/a.mjs?v=' as string + n);"],
    ['a joined query after a checked type', "require('../scripts/a.mjs?v=' satisfies string + n);"],
    ['a joined query after a "!"', "await import('../scripts/a.mjs?v='! + n);"],
    ['a joined query after a type in brackets', "await import(('../scripts/a.mjs?v=' as string) + n);"],
    ['a text joined after the ending of a file', "await import('../scripts/a.mjs' + query);"],
    ['a text joined after the ending of a file in require', "require('../scripts/a.mjs' + query);"],
    ['a text joined after the ending of a file and a type', "await import('../scripts/a.mjs' as string + query);"],
    ['a template with a line break after the path', 'await import(`../scripts/a.mjs\n`);'],
    ['a template with a line break in the path', 'await import(`../scripts/\na.mjs`);'],
    ['a template with a line break in its query', 'await import(`../scripts/a.mjs?x\ny`);'],
    ['a template with a line break before a computed query', 'await import(`../scripts/a.mjs\n?v=${n}`);'],
    ['a text joined after a template with a line break', 'await import(`../scripts/a.mjs\n` + query);'],
    ['a path after a comment that another word opens', "mock/* from/* */ '../scripts/a.mjs';"],
    ['a path in brackets', "await import(('../scripts/a.mjs'));"],
    ['an import with a call after it', "import('../scripts/a.mjs').then(use);"],
    ['a path in brackets in an import with a call after it', "import(('../scripts/a.mjs')).then(use);"],
    ['require with a text joined to its result', "require('../scripts/a.mjs') + end;"],
    ['a path before "||"', "await import('../scripts/a.mjs' || other);"],
    ['a path before "||" in require', "require('../scripts/a.mjs' || other);"],
    ['a path before "??"', "await import('../scripts/a.mjs' ?? other);"],
    ['a path before "??" in require', "require('../scripts/a.mjs' ?? other);"],
    ['a path before "?"', "await import('../scripts/a.mjs' ? one : two);"],
    ['a path before "?" in require', "require('../scripts/a.mjs' ? one : two);"],
    ['a path before an unknown sign', "await import('../scripts/a.mjs' % other);"],
    ['a path at the end of the file', "import('../scripts/a.mjs'"],
    ['a path with a type and "||"', "await import('../scripts/a.mjs' as string || other);"],
    ['a path with a type that holds a quote', "await import('../scripts/a.mjs' as 'a');"],
    ['a path with a type that holds a "+"', "await import('../scripts/a.mjs' as { +readonly [K in Key]: string });"],
    ['a path with a comment that holds a "+" after its type', "await import('../scripts/a.mjs' as string /* + */);"],
    ['a path with a comment between a "!" and the end', "await import('../scripts/a.mjs'! /* why */);"],
    ['a joined query', "await import('../scripts/a.mjs?v=' + n);"],
    ['a joined fragment', "require('../scripts/a.mjs#' + n);"],
    ['a template with a joined query', 'await import(`../scripts/a.mjs?v=${n}` + more);'],
    ['a comment after the path of a dynamic import', "await import('../scripts/a.mjs' /* why */);"],
    ['a path with a type', "await import('../scripts/a.mjs' as string);"],
    ['a path with a checked type', "require('../scripts/a.mjs' satisfies string);"],
    ...['mock', 'doMock', 'unmock', 'doUnmock', 'importActual', 'importMock'].map((name) => [`vi.${name}`, `vi.${name}('../scripts/a.mjs');`]),
  ])('sees %s with its line', (_name, code) => {
    expect(plain(collect({ 'contracts/x.ts': `// first line\n${code}\n`, 'scripts/a.mjs': '' })))
      .toEqual([{ from: 'contracts/x.ts', to: 'scripts/a.mjs', pair: PAIR, test: false, line: 2 }]);
  });

  it('gives the line of the path in an import that is written over several lines', () => {
    const [edge] = collect({ 'contracts/x.ts': "const a = await import(\n  '../scripts/a.mjs'\n);\n", 'scripts/a.mjs': '' });
    expect(edge.line).toBe(2);
  });

  it('gives the line of a path after a line comment', () => {
    const [edge] = collect({ 'contracts/x.ts': "await import( // why\n  '../scripts/a.mjs',\n);\n", 'scripts/a.mjs': '' });
    expect(edge.line).toBe(2);
  });

  it('leaves out a path in backticks after a word in a comment', () => {
    const text = '// Moved here from `../scripts/a.mjs`.\n/* What we import `../scripts/a.mjs` for. */\n';
    expect(collect({ 'contracts/x.ts': text, 'scripts/a.mjs': '' })).toEqual([]);
  });

  it('leaves out imports inside one home, packages and computed imports', () => {
    expect(collect({
      'contracts/x.ts': "import './y';\nimport 'vitest';\nawait import(name);\n", 'contracts/y.ts': '', 'scripts/a.mjs': '',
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
    ["'../scripts/a.mjs' && '../scripts/b.mjs'", 'ab'],
    ["'../scripts/a.mjs' ? '../scripts/b.mjs' : '../scripts/c.mjs'", 'abc'],
    ["('../scripts/a.mjs' || '../scripts/b.mjs') as string", 'ab'],
    ["'../scripts/a.mjs' || '../scripts/b' + end", 'a'],
    ["'../scripts/a' + end || '../scripts/b.mjs'", ''],
    ["'../scripts/a.mjs' || `../scripts/b.mjs?v=${n}`", 'ab'],
    ["'../scripts/a.mjs' || other || '../scripts/b.mjs'", 'a'],
    ["on ? '../scripts/a.mjs' : '../scripts/b.mjs'", ''],
    ["'../scripts/a.mjs', '../scripts/b.mjs'", 'a'],
  ])('finds the fixed paths of the choice %s', (code, names) => {
    const files = { 'scripts/a.mjs': '', 'scripts/b.mjs': '', 'scripts/c.mjs': '' };
    for (const call of ['import', 'require']) {
      expect(collect({ ...files, 'contracts/x.ts': `${call}(${code});\n` }).map((edge) => edge.to)).toEqual([...names].map((name) => `scripts/${name}.mjs`));
    }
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
    '// import(`../scripts/build.mjs?v=${stamp}` && "./local.mjs");',
    'const example = \'import(`../scripts/build.mjs?v=${stamp}`)\';',
    'import(`../scripts/build.mjs?v=${stamp',
  ])('send-back 2: retains prefix accounting without a parsed template endpoint: %s', (text) => {
    const edges = collect({ 'contracts/x.ts': text, 'scripts/build.mjs': '', 'contracts/local.mjs': '' });
    expect(edges.map((edge) => edge.to)).toEqual(['scripts/build.mjs']);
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

  it('says clearly that a query without an end is too long, where the engine gives up on it', () => {
    const start = "import './y?";
    let message = '';
    try { collect({ 'contracts/x.ts': start + 'a'.repeat(MAX_BYTES - start.length), 'contracts/y.ts': '' }); } catch (error) { message = `${error.failedAt}: ${error.message}`; }
    // An engine that can read it finds no import, which is right too.
    expect(['', 'contracts/x.ts: has a text that is too long to read as a path']).toContain(message);
  });

  it('gives the line of the first import of a file, also when a later one stands on one line', () => {
    const [edge] = collect({ 'contracts/x.ts': "await import(\n  '../scripts/a.mjs'\n);\n\nimport '../scripts/a.mjs';\n", 'scripts/a.mjs': '' });
    expect(edge.line).toBe(2);
  });

  it('gives the line at the end of a very long file without reading it again for each line', () => {
    // Reading every start of this file again takes over half a minute, so the time limit of the test fails it.
    const [edge] = collect({ 'contracts/x.ts': `${'const value = 1; // a line of code\n'.repeat(40_000)}await import(\n  '../scripts/a.mjs'\n);\n`, 'scripts/a.mjs': '' });
    expect(edge.line).toBe(40_002);
  });

  it('finds a path after several comments, also when one of them holds the start of an import', () => {
    const [edge] = collect({ 'contracts/x.ts': "await import/* import( */(/**/ // require(\n  /* two */'../scripts/a.mjs');\n", 'scripts/a.mjs': '' });
    expect(edge.line).toBe(2);
  });

  it.each([
    ['comments that never end', (n) => 'import/*'.repeat(n)],
    ['comments that all end at the same place', (n) => `${'import/*'.repeat(n)}*/`],
    ['comments that follow each other', (n) => `import${'/*import/**/'.repeat(n / 2)}`],
    ['line comments on one line', (n) => 'import//'.repeat(n)],
    ['types that never end', (n) => "import('./y' as ".repeat(n / 2)],
    ['choices that all run into one', (n) => "import(\"./y\"/*' /**/||'./y?".repeat(n / 2)],
    ['brackets after comments that end at one place', (n) => `${'import(/*'.repeat(n)}*/${'('.repeat(n * 4)}`],
    ['"!" after comments that end at one place', (n) => `${"import('./y'/*".repeat(n / 2)}*/${'!'.repeat(n * 4)}`],
    ['a type after comments that end at one place', (n) => `${"import('./y'/*".repeat(n / 2)}*/ as ${'a|'.repeat(n * 2)}`],
    ['a path in a call after comments that end at one place', (n) => `${'import(/*'.repeat(n)}*/'./y?${'a'.repeat(n * 4)}`],
    ['a path without a bracket after comments that end at one place', (n) => `${'from/*'.repeat(n)}*/'./y?${'a'.repeat(n * 4)}`],
    ['queries that never end', (n) => "import'./y?\"".repeat(n / 2)],
    ['one query that never ends', (n) => `import'./y?${'"'.repeat(n * 8)}`],
  ])('reads a long file with %s about as fast as an ordinary one', (_name, make) => {
    const time = (text) => {
      const start = performance.now();
      collect({ 'contracts/x.ts': text, 'contracts/y.ts': '' });
      return performance.now() - start;
    };
    // Measured against ordinary imports of the same size on the same machine, so its speed does not matter. Reading to the end
    // for each word takes hundreds of times as long.
    const text = make(20_000);
    const ordinary = "import './y';\n".repeat(text.length / 14);
    const best = (one) => Math.min(...[1, 2, 3].map(() => time(one)));
    expect(best(text) / best(ordinary)).toBeLessThan(30);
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
});

describe('checkEdges', () => {
  const edge = (from, to, extra) => ({ from, to, pair: PAIR, test: false, way: [], line: 7, ...extra });
  const one = edge('contracts/x.ts', 'scripts/a.mjs');
  const entry = 'contracts/x.ts -> scripts/a.mjs';
  const check = (edges, listed, mainPairs = null) => checkEdges({ edges, pairs: { [PAIR]: listed }, mainPairs });

  it('[A1] refuses a new import with its file, line and what to do', () => {
    const [finding, ...rest] = check([one], []);
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ kind: 'constellation-boundary-new', file: 'contracts/x.ts' });
    expect(finding.message).toContain('contracts/x.ts:7 imports scripts/a.mjs');
    expect(finding.message).toContain('Remove the import');
    expect(finding.message).toContain('A comment or text that looks like an import counts too; reword it.');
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

  /** The one failure of a scan: its file, and what the message says after the name of the file. */
  const failure = () => {
    const { errors, message } = scan(base);
    expect(errors).toMatchObject([{ message, descriptor: { kind: 'constellation-boundary-failed' } }]);
    const { file } = errors[0].descriptor;
    return [file, message.split(`, at ${file}: `)[1]];
  };

  it('reads only regular files of a limited size, and names any other', () => {
    write('contracts/x.ts', '');
    truncateSync(join(root, 'contracts/x.ts'), MAX_BYTES);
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
        expect(failure()).toEqual([path, 'is a link, or in a linked folder']);
        rmSync(join(root, path));
        write(path, text);
      }
      expect(found(scan(base))).toEqual([]);
      renameSync(join(root, 'config'), join(outside, 'config'));
      symlinkSync(join(outside, 'config'), join(root, 'config'));
      expect(failure()).toEqual([OWNERSHIP_PATH, 'is a link, or in a linked folder']);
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
