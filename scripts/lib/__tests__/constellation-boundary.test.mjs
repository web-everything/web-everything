/** @file constellation-boundary.test.mjs — imports between planned homes: counted, and refused in the blocked pairs (#5482). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
  ])('sees %s with its line', (_name, code) => {
    expect(plain(collect({ 'contracts/x.ts': `// first line\n${code}\n`, 'scripts/a.mjs': '' })))
      .toEqual([{ from: 'contracts/x.ts', to: 'scripts/a.mjs', pair: PAIR, test: false, line: 2 }]);
  });

  it('gives the last line of an import that is written over several lines', () => {
    const [edge] = collect({ 'contracts/x.ts': "const a = await import(\n  '../scripts/a.mjs'\n);\n", 'scripts/a.mjs': '' });
    expect(edge.line).toBe(3);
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

  it('knows test code by name or folder', () => {
    for (const path of ['a/b.test.mjs', 'a/b.spec.ts', 'a/__tests__/b.mjs', 'a/__fixtures__/b.mjs', 'a/__mocks__/b.ts', 'tests/a.ts']) {
      expect(isTestCode(path), path).toBe(true);
    }
    for (const path of ['a/tests/b.mjs', 'a/test.mjs', 'contracts/x.ts']) expect(isTestCode(path), path).toBe(false);
  });
});

describe('checkEdges', () => {
  const edge = (from, to, extra) => ({ from, to, pair: PAIR, test: false, line: 7, ...extra });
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
    expect(checker).toContain('for (const e of constellationBoundary.errors) err(e.message, e.descriptor);');
  });
});
