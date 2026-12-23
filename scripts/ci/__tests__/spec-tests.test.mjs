import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

function fixture(fn) {
  const root = mkdtempSync(join(tmpdir(), 'spec-picker-'));
  const write = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
  write('vitest.config.ts', 'export default { test: { include: ["**/*.test.mjs", "**/*.test.mjsx"] } };');
  write('scripts/ci/test-timings.json', JSON.stringify({ unit: { 'direct.test.mjs': 8, 'one.test.mjs': 3 } }));
  const cli = (...args) => spawnSync(process.execPath, [resolve(import.meta.dirname, '../spec-tests.mjs'), `--root=${root}`, ...args], { cwd: root, encoding: 'utf8', timeout: 30000, maxBuffer: 1024 * 1024 });
  try { return fn({ root, write, cli }); } finally { rmSync(root, { recursive: true, force: true }); }
}

const readers = {
  'direct.test.mjs': 'const glob = "src/_data/*/x.json";',
  'one.test.mjs': 'const script = "scripts/reader.mjs";',
  'scripts/reader.mjs': 'const data = "src/_data/intents/x.json";',
  'two.test.mjs': 'import "./scripts/helper.mjs";',
  'scripts/helper.mjs': 'import "./reader.mjs";',
  'comment.test.mjs': '// _data\n /* _data */\n/*\n * _data\n */\nconst x = 1;',
  'src/_data/intents/__tests__/always.test.mjs': 'const x = 1;',
};

function lines(result) {
  expect(result.stderr).toBe(''); expect(result.status).toBe(0);
  return result.stdout.trim().split('\n');
}

describe('spec test picker', () => {
  it('CLI runs when invoked through a relative symlink', () => fixture(({ root, write }) => {
    write('direct.test.mjs', readers['direct.test.mjs']);
    symlinkSync(resolve(import.meta.dirname, '../spec-tests.mjs'), join(root, 'picker.mjs'));
    const result = spawnSync(process.execPath, ['./picker.mjs', `--root=${root}`, '--list'], { cwd: root, encoding: 'utf8', timeout: 30000, maxBuffer: 1024 * 1024 });
    expect(lines(result)).toEqual(['direct.test.mjs']);
  }));

  it('CLI picks direct, one-step and data tests, ignores whole-line comments, and discovers new tests on every run', () => fixture(({ write, cli }) => {
    for (const [path, text] of Object.entries(readers)) write(path, text);
    expect(lines(cli('--list'))).toEqual(['direct.test.mjs', 'one.test.mjs', 'src/_data/intents/__tests__/always.test.mjs', 'two.test.mjs']);
    write('new.test.mjs', 'const x = "_data";');
    const all = lines(cli('--list'));
    expect(all).toContain('new.test.mjs');
    const parts = [1, 2, 3].map(i => lines(cli(`--part=${i}/3`)));
    expect(parts.flat().sort()).toEqual(all);
    expect(new Set(parts.flat()).size).toBe(all.length);
  }), 30000);

  it.each([[], ['--part='], ['--part=0/2'], ['--part=2/1'], ['--part=1/0'], ['--part=wat'], ['--part=1/9007199254740992'], ['--list', '--part=1/1']].map(args => ({ args })))('CLI refuses missing/bad/ambiguous mode $args without a list', ({ args }) => fixture(({ write, cli }) => {
    write('direct.test.mjs', readers['direct.test.mjs']);
    const result = cli(...args); expect(result.status).not.toBe(0); expect(result.stdout).toBe('');
  }));

  it.each(['empty', 'empty-part', 'whitespace', 'ambiguous'])('CLI fails closed for %s with an operator-visible error', (kind) => fixture(({ write, cli }) => {
    write('a.test.mjs', kind === 'empty' ? 'const x = 1;' : 'const x = "_data";');
    if (kind === 'whitespace') write('with space.test.mjs', 'const x = 1;');
    if (kind === 'ambiguous') write('a.test.mjsx', 'const x = 1;');
    const result = cli(kind === 'empty-part' ? '--part=2/2' : '--list');
    expect(result.status).not.toBe(0); expect(result.stdout).toBe(''); expect(result.stderr).toMatch(/spec-tests:/);
  }));

  it('refuses unreadable test or direct dependency instead of trusting the opaque scan fallback', async () => {
    const { pickSpecTests } = await import('../spec-tests.mjs');
    fixture(({ root, write }) => {
      write('a.test.mjs', 'import "./reader.mjs";'); write('reader.mjs', 'const x = "_data";');
      expect(() => pickSpecTests(['missing.test.mjs'], { repoRoot: root })).toThrow();
      expect(() => pickSpecTests(['a.test.mjs'], { repoRoot: root, read: path => { if (path.endsWith('reader.mjs')) throw new Error('unreadable'); return 'import "./reader.mjs";'; } })).toThrow(/unreadable/);
    });
  });

  const list = tree => fixture(({ write, cli }) => { for (const [path, text] of Object.entries(tree)) write(path, text); return lines(cli('--list')); });
  const seed = { 'direct.test.mjs': 'const glob = "src/_data/*/x.json";' };

  it('picks a test that reads spec data through two or more imported helpers', () => {
    expect(list({ ...seed, 'deep.test.mjs': 'import "./lib/a.mjs";', 'lib/a.mjs': 'import "./b.mjs";', 'lib/b.mjs': 'export { load } from "./c.mjs";',
      'lib/c.mjs': 'export const load = () => "src/_data/intents/x.json";' })).toEqual(['deep.test.mjs', 'direct.test.mjs']);
  });

  it('follows the script a test names, then its imports, but not a path in a list inside a helper', () => {
    expect(list({ ...seed, 'spawn.test.mjs': 'const script = "lib/cli.mjs";', 'lib/cli.mjs': 'import "./b.mjs";', 'lib/b.mjs': 'import "./c.mjs";',
      'lib/c.mjs': 'const data = "src/_data/intents/x.json";', 'plain.test.mjs': 'import "./lib/lists.mjs";', 'lib/lists.mjs': 'import "./more.mjs"; const x = 1;',
      'lib/more.mjs': 'const known = ["lib/c.mjs"];' })).toEqual(['direct.test.mjs', 'spawn.test.mjs']);
  });

  it('follows a TypeScript import-equals load in a helper, and doubts one it cannot read', async () => {
    expect(list({ ...seed, 'equals.test.mjs': 'import "./lib/a.ts";', 'lib/a.ts': 'import reader = require("./reader.cjs"); export default reader;',
      'lib/reader.cjs': 'module.exports = "src/_data/intents/x.json";', 'other.test.mjs': 'import "./lib/plain.ts";',
      'lib/plain.ts': 'import x = require("./x.cjs"); export default x;', 'lib/x.cjs': 'module.exports = 1;' })).toEqual(['direct.test.mjs', 'equals.test.mjs']);
    const { moduleLoads } = await import('../spec-tests.mjs');
    expect(moduleLoads('a.ts', 'import x = require(`./${name}.cjs`);').computed).toBe(true);
    expect(moduleLoads('a.ts', 'import x = Space.Name;')).toEqual({ specs: new Set(), computed: false });
  });

  it.each([
    ['from the root', "const cli = join(ROOT, 'lib', 'cli.mjs');"],
    ['with resolve', "const cli = path.resolve(ROOT, 'lib', 'cli.mjs');"],
    ['from the test folder', "const cli = join(import.meta.dirname, '..', 'lib', 'cli.mjs');"],
    ['in one piece after the root', "const cli = join(ROOT, 'lib/cli.mjs');"],
    ['nested', "const cli = join(ROOT, join('lib', 'cli.mjs'));"],
  ])('follows a script path joined from pieces: %s', (_name, code) => {
    const tree = { ...seed, 'lib/cli.mjs': 'import "./b.mjs";', 'lib/b.mjs': 'const data = "src/_data/intents/x.json";' };
    expect(list({ ...tree, 'unit/joined.test.mjs': code })).toEqual(['direct.test.mjs', 'unit/joined.test.mjs']);
    expect(list({ ...tree, 'unit/support.test.mjs': 'import "./__tests__/run.mjs";',
      'unit/__tests__/run.mjs': code.replace("'..'", "'../..'") })).toEqual(['direct.test.mjs', 'unit/support.test.mjs']);
  });

  it('reads a line that starts with a star as code, unless a comment is open', () => {
    expect(list({ ...seed,
      'generator.test.mjs': 'const o = {\n  *rows() { yield "src/_data/intents/x.json"; },\n};',
      'product.test.mjs': 'const n = 2\n  * read("src/_data/x.json");',
      'after.test.mjs': '/**\n * words\n */\nclass A {\n  * rows() { yield "src/_data/x.json"; }\n}',
      'comment.test.mjs': '/**\n * reads src/_data/x.json\n */\nconst a = 1;',
      'indented.test.mjs': 'const a = 1;\n  /*\n   * src/_data/x.json\n   */' })).toEqual(['after.test.mjs', 'direct.test.mjs', 'generator.test.mjs', 'product.test.mjs']);
  });

  it.each([
    ['a parameter named require elsewhere', 'const f = (require) => 1; const load = require; load(name);'],
    ['a require of its own in another block', 'function a() { const { require } = tools; return require || 1; } const load = require; load(name);'],
    ['createRequire taken from its module', 'import * as m from "node:module"; const make = m.createRequire; make(import.meta.url)(name);'],
    ['createRequire passed on', 'import * as m from "node:module"; use(m.createRequire);'],
  ])('doubts a loader that escapes: %s', async (_name, code) => {
    const { moduleLoads } = await import('../spec-tests.mjs');
    expect(moduleLoads('a.mjs', code).computed).toBe(true);
  });

  it('does not doubt a dotted createRequire that is called with fixed strings', async () => {
    const { moduleLoads } = await import('../spec-tests.mjs');
    expect(moduleLoads('a.mjs', 'import m from "node:module"; const r = m.createRequire(import.meta.url); r("./b.cjs");'))
      .toEqual({ specs: new Set(['node:module', './b.cjs']), computed: false });
  });

  it('ignores joined pieces that name no file here', () => {
    expect(list({ ...seed, 'lib/cli.mjs': 'const data = "src/_data/x.json";', 'none.test.mjs':
      "const a = join(ROOT, 'lib', name); const b = join(ROOT, 'lib', 'gone.mjs'); const c = join(ROOT, '..', '..', 'out.mjs'); const d = ['x'].join('/');" })).toEqual(['direct.test.mjs']);
  });

  it('picks the real tests that run check-standards.mjs by a joined path', async () => {
    const { pickSpecTests } = await import('../spec-tests.mjs');
    const joined = ['scripts/__tests__/citation-gate-dedup.test.mjs', 'scripts/lib/__tests__/standards-sections.test.mjs'];
    expect(pickSpecTests(joined)).toEqual(joined);
  });

  it('does not count the card loader or a name-only helper as a spec reader', () => {
    expect(list({ ...seed, 'cards.test.mjs': 'import "./lib/a.mjs";', 'lib/a.mjs': 'import "./cards.mjs";', 'lib/cards.mjs': "const p = join(root, 'src', '_data', 'backlog.js');",
      'policy.test.mjs': 'import "./lib/p.mjs";', 'lib/p.mjs': 'import "../scripts/lib/provider-routing.mjs";', 'scripts/lib/provider-routing.mjs': 'const dirs = ["src/_data/"];' })).toEqual(['direct.test.mjs']);
  });

  it.each([
    ['a computed import in the test', { 'odd.test.mjs': 'const p = "x"; await import(p);' }],
    ['a computed import in a deep helper', { 'odd.test.mjs': 'import "./lib/a.mjs";', 'lib/a.mjs': 'import "./b.mjs";', 'lib/b.mjs': 'export const get = p => import(p);' }],
    ['a computed require through createRequire', { 'odd.test.mjs': 'import { createRequire } from "node:module"; const load = createRequire(import.meta.url); load(name);' }],
    ['import.meta.glob', { 'odd.test.mjs': 'const all = import.meta.glob("./data/*.json");' }],
    ['import.meta passed on', { 'odd.test.mjs': 'const meta = import.meta;' }],
    ['require under another name', { 'odd.test.mjs': 'const load = require; load("./x.cjs");' }],
    ['a createRequire result under another name', { 'odd.test.mjs': 'import { createRequire } from "node:module"; const a = createRequire(import.meta.url); const b = a; b(name);' }],
    ['a createRequire result passed on', { 'odd.test.mjs': 'import { createRequire } from "node:module"; run({ require: createRequire(import.meta.url) });' }],
    ['createRequire imported under another name', { 'odd.test.mjs': 'import { createRequire as make } from "node:module"; make(import.meta.url)(name);' }],
    ['a local import the scan cannot find', { 'odd.test.mjs': 'import "./lib/a.mjs";', 'lib/a.mjs': 'import "./reader+spec.mjs";', 'lib/reader+spec.mjs': 'const p = "src/_data/x.json";' }],
  ])('runs a test with %s, because its target is unknown', (_, tree) => {
    expect(list({ ...seed, ...tree })).toEqual(['direct.test.mjs', 'odd.test.mjs']);
  });

  it('does not treat a literal createRequire load as doubt', () => {
    expect(list({ ...seed, 'ok.test.mjs': 'import { createRequire } from "node:module"; createRequire(import.meta.url)("./x.cjs");', 'x.cjs': 'module.exports = 1;' })).toEqual(['direct.test.mjs']);
  });

  const actualAliases = name => [
    ['assigned member', `const load = vi.${name}; load(target);`],
    ['destructured member', `const { ${name}: load } = vi; load(target);`],
    ['destructured shorthand', `const { ${name} } = vi; ${name}(target);`],
    ['renamed import', `import { ${name} as load } from "vitest"; load(target);`],
    ['assigned bare loader', `import { ${name} } from "vitest"; const load = ${name}; load(target);`],
    ['passed member', `run(vi.${name});`],
    ['returned member', `const make = () => vi.${name}; make()(target);`],
    ['computed member alias', `const load = vi["${name}"]; load(target);`],
    ['quoted destructuring', `const { "${name}": load } = vi; load(target);`],
    ['wrapped member', `(0, vi.${name})(target);`],
    ['parenthesized member', `(vi.${name})(target);`],
    ['computed member call', `vi["${name}"](target);`],
    ['optional member alias', `const load = vi?.${name}; load?.(target);`],
    ['bound member', `const load = vi.${name}.bind(vi); load(target);`],
    ['escaped identifier alias', `const load = vi.\\u${name.charCodeAt(0).toString(16).padStart(4, '0')}${name.slice(1)}; load(target);`],
    ['escaped quoted alias', `const load = vi["${name.replace('Actual', '\\u0041ctual')}"]; load(target);`],
  ];

  it.each(['importActual', 'requireActual'].flatMap(name => actualAliases(name).map(([shape, code]) => ({ name, shape, code }))))(
    'CLI retains unknown dependencies from $name via $shape in a deep helper', ({ code }) => {
      expect(list({ ...seed, 'odd.test.mjs': 'import "./lib/a.mjs";', 'lib/a.mjs': 'import "./b.mjs";',
        'lib/b.mjs': code })).toEqual(['direct.test.mjs', 'odd.test.mjs']);
    });

  it.each(['importActual', 'requireActual'])('follows literal %s loads while retaining computed and escaped ones', async name => {
    const { moduleLoads } = await import('../spec-tests.mjs');
    const literal = moduleLoads('helper.mjs', `vi.${name}("./reader.mjs");`);
    expect([...literal.specs]).toEqual(['./reader.mjs']);
    expect(literal.computed).toBe(false);
    expect(moduleLoads('helper.mjs', `vi.${name}(target);`).computed).toBe(true);
    expect(moduleLoads('helper.mjs', `vi /* loader */ . ${name}(target);`).computed).toBe(true);
    expect(moduleLoads('helper.mjs', `const label = "${name}";`).computed).toBe(false);
    for (const [, code] of actualAliases(name)) expect(moduleLoads('helper.mjs', code).computed, code).toBe(true);
    expect(list({ ...seed, 'deep.test.mjs': 'import "./lib/a.mjs";', 'lib/a.mjs': `vi.${name}("./reader.mjs");`,
      'lib/reader.mjs': 'const data = "src/_data/x.json";' })).toEqual(['deep.test.mjs', 'direct.test.mjs']);
    expect(list({ ...seed, 'ok.test.mjs': 'import "./lib/a.mjs";', 'lib/a.mjs': `vi.${name}("./plain.mjs");`,
      'lib/plain.mjs': 'export const value = 1;' })).toEqual(['direct.test.mjs']);
  });

  it.each(['importActual', 'requireActual'].flatMap(name => [
    ['quoted assignment pattern', `({ "${name}": load } = vi); load(target);`],
    ['computed property name', `const { ["${name}"]: load } = vi; load(target);`],
    ['parenthesized key', `vi[("${name}")](target);`],
    ['asserted key', `vi["${name}" as const](target);`],
    ['reflected member', `const load = Reflect.get(vi, "${name}"); load(target);`],
    ['key held in a variable', `const key = "${name}"; vi[key](target);`],
    ['key held in a list', `const [key] = ["${name}"]; vi[key](target);`],
  ].map(([shape, code]) => ({ name, shape, code }))))('doubts a $name named by a string: $shape', async ({ code }) => {
    const { moduleLoads } = await import('../spec-tests.mjs');
    expect(moduleLoads('helper.ts', code).computed).toBe(true);
  });

  // Detector code spells the loaders to recognise them. Doubting it would select most of the suite.
  it.each([
    'if (text === "importActual" || "importMock" !== text) found();',
    'switch (text) { case "requireActual": found(); }',
    'const hit = ["importActual", "importMock"].includes(node.text);',
    'const names = new Set(["createRequire", "eval"]); const hit = names.has(node.text);',
  ])('does not doubt a loader name that is only compared against: %s', async code => {
    const { moduleLoads } = await import('../spec-tests.mjs');
    expect(moduleLoads('helper.mjs', code).computed).toBe(false);
  });

  it.each(['importMock', 'requireMock'])('treats %s as a loader: it loads the real module to mock it', async name => {
    const { moduleLoads } = await import('../spec-tests.mjs');
    expect(moduleLoads('helper.mjs', `vi.${name}(target);`).computed).toBe(true);
    expect(moduleLoads('helper.mjs', `const load = vi.${name}; load(target);`).computed).toBe(true);
    expect([...moduleLoads('helper.mjs', `vi.${name}("./reader.mjs");`).specs]).toEqual(['./reader.mjs']);
  });

  const viaHelper = (helper, code, extra = {}) => list({ ...seed, 'odd.test.mjs': `import "./lib/${helper}";`, [`lib/${helper}`]: code,
    'lib/reader.cjs': 'module.exports = "src/_data/x.json";', ...extra });
  const bothTests = ['direct.test.mjs', 'odd.test.mjs'];

  it.each([
    ['a subpath import the scan cannot resolve', 'a.ts', 'import reader = require("#reader"); export default reader;'],
    ['the same through a static import', 'a.mjs', 'import reader from "#reader"; export default reader;'],
    ['an extensionless target', 'a.ts', 'import reader = require("./reader"); export default reader;'],
    ['an emitted-extension target', 'a.ts', 'import reader = require("./other.js"); export default reader;'],
    ['a re-exporting import-equals', 'a.cts', 'export import reader = require("./reader.cjs");'],
    ['a computed target', 'a.ts', 'import reader = require(`./${name}.cjs`); export default reader;'],
    ['a .jsx helper', 'a.jsx', 'export * from "./reader.cjs";'],
  ])('retains a spec reader behind a helper with %s', (_shape, helper, code) => {
    expect(viaHelper(helper, code, { 'lib/other.ts': 'export default "src/_data/x.json";' })).toEqual(bothTests);
  });

  it.each([
    ['bound require', 'const load = require.bind(null); load("./reader.cjs");'],
    ['bound require, computed target', 'const load = require.bind(null); load(target);'],
    ['require.call', 'require.call(null, "./reader.cjs");'],
    ['require.apply', 'require.apply(null, [target]);'],
    ['require.main.require', 'require.main.require(target);'],
    ['a bound createRequire result', 'const r = createRequire(import.meta.url); const load = r.bind(null); load(target);'],
    ['a called createRequire()', 'createRequire(import.meta.url).call(null, target);'],
    ['bound createRequire', 'const make = createRequire.bind(null); make(import.meta.url)(target);'],
    ['called m.createRequire', 'm.createRequire.call(null, import.meta.url)(target);'],
  ])('doubts a loader member call: %s', async (_shape, code) => {
    const { moduleLoads } = await import('../spec-tests.mjs');
    expect(moduleLoads('helper.mjs', code).computed).toBe(true);
    expect(viaHelper('a.cjs', code)).toEqual(bothTests);
  });

  it('doubts a helper that exports a createRequire result, whatever it is called', () => {
    for (const name of ['load', 'require']) {
      expect(viaHelper('a.mjs', 'import { load } from "./b.mjs"; load(target);', {
        'lib/b.mjs': `import { createRequire } from "node:module"; export const ${name} = createRequire(import.meta.url);`,
      }), name).toEqual(bothTests);
    }
  });

  it.each([
    ['an escaped createRequire call', 'cr\\u0065ateRequire(import.meta.url)(target);'],
    ['createRequire on the next line', 'm.\ncreateRequire(import.meta.url)(target);'],
    ['createRequire after a comment', 'm./* c */createRequire(import.meta.url)(target);'],
    ['createRequire as a key', 'm["createRequire"](import.meta.url)(target);'],
    ['createRequire in a quoted pattern', 'const { "createRequire": make } = m; make(import.meta.url)(target);'],
    ['createRequire imported by a string', 'import { "createRequire" as make } from "node:module"; make(import.meta.url)(target);'],
    ['createRequire reflected', 'Reflect.get(m, "createRequire")(import.meta.url)(target);'],
    ['a declared require, bound', 'declare const require: any; require.bind(null)("./reader.cjs");'],
    ['a declared require, called', 'declare const require: any; require.call(null, target);'],
    ['a globally declared require', 'declare global { const require: any; } const load = require; load(target);'],
    ['an own require made by createRequire, bound', 'const require = createRequire(import.meta.url); const load = require.bind(null); load(target);'],
    ['an exported loader name', 'export const key = "importActual";'],
    ['a set of names that is then read out', 'const names = new Set(["importActual"]); for (const k of names) vi[k](target);'],
    ['a compared name that is then used as a key','for (const k in vi) if (k === "importActual") vi[k](target);'],
  ])('doubts %s', async (_shape, code) => {
    const { moduleLoads } = await import('../spec-tests.mjs');
    expect(moduleLoads('helper.ts', code).computed).toBe(true);
  });

  it.each([
    ['an octal or useless escape in a file with no load word', 'vi["imp\\ortActual"](target);'],
    ['a comment inside the target that names the data folder', 'const p = import(target +\n// _data\n"");'],
  ])('doubts %s', async (_shape, code) => {
    const { moduleLoads } = await import('../spec-tests.mjs');
    expect(moduleLoads('helper.mjs', code).computed).toBe(true);
  });

  it.each(['file:///lib/reader.cjs', '@/reader', '~/reader'])('retains a test whose helper loads %s, which the scan cannot follow', spec => {
    expect(viaHelper('a.mjs', `import reader from "${spec}";`)).toEqual(bothTests);
  });

  it('keeps the members that load nothing understood', async () => {
    const { moduleLoads } = await import('../spec-tests.mjs');
    expect(moduleLoads('a.cjs', 'require.resolve("./x"); delete require.cache[key]; createRequire(u).resolve("x"); const r = createRequire(u); r.cache; r?.resolve("x");').computed).toBe(false);
  });

  it('pins the target of every computed load that is exempt from doubt', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const { default: ts } = await import('typescript');
    const { KNOWN_LOADS } = await import('../spec-tests.mjs');
    const top = resolve(import.meta.dirname, '../../..');
    const computedLoads = path => {
      const source = ts.createSourceFile(path, readFileSync(join(top, path), 'utf8'), ts.ScriptTarget.Latest, true);
      const found = [];
      const visit = node => {
        if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
          || /^require$|\.(?:importActual|requireActual|importMock|requireMock)$|^import\.meta\.glob$/.test(node.expression.getText(source)))
          && !ts.isStringLiteralLike(node.arguments[0])) found.push(node.arguments[0].getText(source));
        // Any new way to make a loader in an exempt file needs the same audit.
        if (ts.isIdentifier(node) && node.text === 'createRequire') found.push('createRequire');
        ts.forEachChild(node, visit);
      };
      visit(source);
      return found;
    };
    // A changed or added load in an exempt file must be re-audited: it stays exempt only if it cannot read spec data.
    expect(Object.fromEntries(Object.keys(KNOWN_LOADS).map(path => [path, computedLoads(path)]))).toEqual({
      'scripts/readiness/remote-client-import.cjs': ['specifier'],
      'scripts/operations/run.mjs': ["`${pathToFileURL(join(homedir(), 'workspace/.daemon-host-gate')).href}/scripts/lib/daemon-host-guard.mjs`"],
    });
    // `specifier` comes from the caller, so the callers are pinned too.
    const users = readdirSync(join(top, 'scripts'), { recursive: true }).map(String)
      .filter(path => /\.(?:m?js|cjs|ts)$/.test(path) && !/__tests__|node_modules/.test(path) && path !== 'ci/spec-tests.mjs')
      .filter(path => readFileSync(join(top, 'scripts', path), 'utf8').includes('remote-client-import'));
    expect(users).toEqual(['readiness/heavy-admission.mjs']);
  });

  it('does not treat understood loader uses, or an own name called require, as doubt', () => {
    expect(list({ ...seed, 'ok.test.mjs': 'import { createRequire } from "node:module"; const load = createRequire(import.meta.url); load("./x.cjs"); load.resolve("./x.cjs"); const here = import.meta.dirname;',
      'late.test.mjs': 'const { createRequire } = await import("node:module"); createRequire(import.meta.url)("./x.cjs");',
      'own.test.mjs': 'const check = (require) => require || 1; const pick = ({ require }) => [require]; function b() { const require = 1; return () => require; } check(true);', 'x.cjs': 'module.exports = 1;' })).toEqual(['direct.test.mjs']);
  });

  it('keeps its exception lists true on the real tree', async () => {
    const { readFileSync } = await import('node:fs');
    const { CARD_LOADER, NAME_ONLY, KNOWN_LOADS, moduleLoads } = await import('../spec-tests.mjs');
    const text = path => readFileSync(resolve(import.meta.dirname, '../../..', path), 'utf8');
    expect([...text(CARD_LOADER).matchAll(/loadDataRegistry\(([^)]*)\)/g)].map(m => m[1])).toEqual(["'projects'"]);
    for (const path of Object.keys(NAME_ONLY)) {
      expect(text(path), path).toContain('_data');
      // explore-io.mjs builds one such path, only to publish a topic.
      if (path !== 'scripts/operations/explore-io.mjs') expect(text(path), path).not.toMatch(/\b(?:join|resolve|URL|readFileSync|readdirSync|require|import)\([^)\n]*_data/);
    }
    for (const path of Object.keys(KNOWN_LOADS)) expect(moduleLoads(path, text(path)).computed, path).toBe(true);
  });

  it('sees code after a block comment that closes on the same line', () => {
    expect(list({ ...seed, 'a.test.mjs': '/* note */ const p = "src/_data/x.json";', 'b.test.mjs': '/*\n * note */ const p = "src/_data/x.json";',
      'c.test.mjs': '/*\n*/ const p = "src/_data/x.json";', 'no.test.mjs': '/* a */ /* _data */ // _data\n /* _data */' })).toEqual(['a.test.mjs', 'b.test.mjs', 'c.test.mjs', 'direct.test.mjs']);
  });

  it('limits reader and computed-load exceptions to the audited paths in a temporary tree', async () => {
    const { CARD_LOADER, NAME_ONLY, KNOWN_LOADS, moduleLoads } = await import('../spec-tests.mjs');
    expect(CARD_LOADER).toBe('src/_data/backlog.js');
    const nameOnly = [
      'scripts/ci-card-only.mjs', 'scripts/lib/review-escalation.mjs', 'scripts/lib/review-care-exempt-paths.mjs',
      'scripts/lib/review-ui-fast-lane.mjs', 'scripts/lib/dispatch-task-type.mjs', 'scripts/lib/provider-routing.mjs',
      'scripts/lib/citation-check.mjs', 'scripts/lib/hotpatch-guards.mjs', 'scripts/readiness/lane-partition.mjs',
      'scripts/readiness/test-selection.mjs', 'scripts/check-standards-rules.mjs', 'scripts/lane-drain.mjs',
      'scripts/operations/explore-io.mjs',
    ];
    const knownLoads = ['scripts/readiness/remote-client-import.cjs', 'scripts/operations/run.mjs'];
    expect(Object.keys(NAME_ONLY)).toEqual(nameOnly);
    expect(Object.keys(KNOWN_LOADS)).toEqual(knownLoads);
    const tree = { ...seed,
      'entry.test.mjs': 'import "./lib/bridge.mjs";',
      'lib/bridge.mjs': 'import "./entry.mjs";',
      'lib/entry.mjs': [...nameOnly, ...knownLoads, CARD_LOADER].map(path => `import "../${path}";`).join('\n'),
      [CARD_LOADER]: 'loadDataRegistry("projects"); import(unknown);',
    };
    for (const path of nameOnly) tree[path] = 'const prefixes = ["src/_data/"];';
    for (const path of knownLoads) {
      tree[path] = 'const load = p => import(p);';
      expect(moduleLoads(path, tree[path]).computed, path).toBe(true);
    }
    expect(list(tree)).toEqual(['direct.test.mjs']);
    // Unlisted helpers remain conservative for both spec reads and computed loads.
    tree['lib/entry.mjs'] += '\nimport "./unlisted.mjs";';
    tree['lib/unlisted.mjs'] = 'const prefixes = ["src/_data/"];';
    expect(list(tree)).toEqual(['direct.test.mjs', 'entry.test.mjs']);
    tree['lib/unlisted.mjs'] = 'const load = p => import(p);';
    expect(list(tree)).toEqual(['direct.test.mjs', 'entry.test.mjs']);
  });
});
