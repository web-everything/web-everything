/** @file constellation-boundary.test.mjs — imports between planned homes: counted, and refused in the blocked pairs (#5482). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { partitionFindings, partitionLocal } from '../../readiness/claimScope.mjs';
import {
  ALLOWLIST_PATH, OWNERSHIP_PATH, checkEdges, collectEdges, countPairs, isTestCode, scanConstellationBoundary,
} from '../constellation-boundary.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PAIR = 'standard-def -> longshore';
const MAP = {
  order: 'first-match',
  rules: [
    { glob: 'contracts/**', destination: 'standard-def' },
    { glob: 'scripts/**', destination: 'longshore' },
    { glob: 'blocks/**', destination: 'plateau' },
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
