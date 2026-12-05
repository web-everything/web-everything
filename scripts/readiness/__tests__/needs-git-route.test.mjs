import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import ts from 'typescript';
import { detectTestNeedsGit } from '../remote-exec.mjs';
import { sourceNeedsGit, testFilterArgs, routeNeedsGit, selectionUnproven, NEEDS_GIT_REASON } from '../needs-git-route.mjs';
import { findRawPushes, isLintedScript } from '../../lib/push-gate-lint.mjs';

it('keeps the scanner outside push exceptions and detects a push substituted for its cooked-text predicate', () => {
  const file = 'scripts/readiness/needs-git-route.mjs';
  const source = readFileSync(join(process.cwd(), file), 'utf8');
  const { entries } = JSON.parse(readFileSync(join(process.cwd(), 'scripts/push-gate-allowlist.json'), 'utf8'));
  // Inspect the real module as data; the substituted command is never executed.
  const calls = source.match(/\b\w+\(cooked\)/g);
  expect(calls).toHaveLength(1);
  const substituted = "import { execSync } from 'node:child_process';\n"
    + source.replace(calls[0], 'execSync("git push origin HEAD")');
  expect(isLintedScript(file)).toBe(true);
  expect(findRawPushes(substituted, file)).toEqual([expect.objectContaining({ kind: 'shell' })]);
  expect(entries[file]).toBeUndefined();
  expect(findRawPushes(source, file)).toEqual([]);
});

describe('sourceNeedsGit', () => {
  it('detects direct git spawns', () => {
    const cp = "import * as cp from 'node:child_process';\n";
    expect(sourceNeedsGit(cp + "cp.execFileSync('git', ['ls-files', '-z'])")).toBe(true);
    expect(sourceNeedsGit(cp + 'spawnSync("git", args)')).toBe(true);
    expect(sourceNeedsGit(cp + "execSync('git status')")).toBe(true);
    expect(sourceNeedsGit(cp + 'execSync(`git -C ${dir} log`)')).toBe(true);
    expect(sourceNeedsGit(cp + "const bin = 'git'; run(bin, [])")).toBe(true);
    expect(sourceNeedsGit("import { execFileSync as run } from 'child_process'; run('/usr/bin/git', [])")).toBe(true);
  });
  it('detects declared git helper imports', () => {
    expect(sourceNeedsGit("import { x } from '../git-helper.mjs';", { helpers: ['git-helper.mjs'] })).toBe(true);
  });
  it('does not flag prose or non-spawn mentions', () => {
    expect(sourceNeedsGit("const msg = 'run git later'; execFileSync('node', ['x'])")).toBe(false);
    expect(sourceNeedsGit("execFileSync('gitleaks', [])")).toBe(false);
    expect(sourceNeedsGit('')).toBe(false);
    expect(sourceNeedsGit("import { spawn } from 'node:child_process';\n// spawn('git', [])\n/* execSync('git x') */")).toBe(false);
    expect(sourceNeedsGit("import { spawnSync } from 'node:child_process'; const g = '**/*'; /* c */ spawnSync('git', []); // end")).toBe(true);
    expect(sourceNeedsGit("vi.mock('x'); spawnSync('git', [])")).toBe(false);
    expect(sourceNeedsGit("import a from '../my-git-helper.mjs'", { helpers: ['git-helper.mjs'] })).toBe(true);
    expect(sourceNeedsGit("// from '../git-helper.mjs'", { helpers: ['git-helper.mjs'] })).toBe(false);
  });
});

describe('testFilterArgs', () => {
  it('extracts filters from vitest argv', () => {
    expect(testFilterArgs(['npm', 'run', 'test:unit', '--', 'a.test.mjs', '--silent', 'b.test.mjs'])).toEqual(['a.test.mjs', 'b.test.mjs']);
    expect(testFilterArgs(['vitest', 'run', 'a.test.mjs'])).toEqual(['a.test.mjs']);
  });
  it('returns [] for non-test commands', () => {
    expect(testFilterArgs(['npm', 'run', 'check:standards'])).toEqual([]);
  });
  it('skips values of valued flags', () => {
    expect(testFilterArgs(['vitest', 'run', '--config', 'vitest.x.ts', 'a.test.mjs'])).toEqual(['a.test.mjs']);
  });
});

describe('routeNeedsGit', () => {
  const files = { 'a.test.mjs': "import { execFileSync } from 'node:child_process'; execFileSync('git', ['ls-files'])", 'b.test.mjs': 'expect(1).toBe(1)' };
  const readFile = (p) => { if (!(p in files)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return files[p]; };
  it('routes local with reason needs-git and lists the files', () => {
    const r = routeNeedsGit({ argv: ['vitest', 'run', 'a.test.mjs', 'b.test.mjs'], readFile });
    expect(r).toEqual({ local: true, reason: NEEDS_GIT_REASON, files: ['a.test.mjs'] });
    expect(NEEDS_GIT_REASON).toBe('needs-git');
  });
  it('stays remote when no selected file needs git', () => {
    expect(routeNeedsGit({ argv: ['vitest', 'run', 'b.test.mjs'], readFile })).toEqual({ local: false });
  });
  it('stays remote for unreadable files and non-test commands (no over-routing)', () => {
    expect(routeNeedsGit({ argv: ['vitest', 'run', 'missing.test.mjs'], readFile })).toEqual({ local: false });
    expect(routeNeedsGit({ argv: ['npm', 'run', 'check:standards'], readFile })).toEqual({ local: false });
  });
  it('honours a declared list', () => {
    expect(routeNeedsGit({ argv: ['vitest', 'run', 'b.test.mjs'], readFile, declared: ['b.test.mjs'] }))
      .toEqual({ local: true, reason: 'needs-git', files: ['b.test.mjs'] });
  });
  it('default reader refuses outside-root, traversal and non-files (R807: and routes them local)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ngr-'));
    try {
      mkdirSync(join(dir, 'sub'));
      const body = "import 'node:child_process'; spawnSync('git', [])";
      writeFileSync(join(dir, 'in.test.mjs'), body);
      writeFileSync(join(dir, '..', `out-${process.pid}.test.mjs`), body);
      expect(routeNeedsGit({ argv: ['vitest', 'run', 'in.test.mjs'], cwd: dir }).local).toBe(true);
      expect(routeNeedsGit({ argv: ['vitest', 'run', `../out-${process.pid}.test.mjs`], cwd: dir })).toMatchObject({ local: true, reason: 'needs-git' }); // R807: fail closed
      expect(routeNeedsGit({ argv: ['vitest', 'run', 'sub'], cwd: dir })).toMatchObject({ local: true, reason: 'needs-git' });
      expect(routeNeedsGit({ argv: ['vitest', 'run', 'src/**'], cwd: dir })).toMatchObject({ local: true, reason: 'needs-git' });
    } finally { rmSync(join(dir, '..', `out-${process.pid}.test.mjs`), { force: true }); rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('related + unproven selections (bundle transport)', () => {
  const read = (p) => { if (p === 'pure.test.mjs') return 'export {}'; if (p === 'git.test.mjs') return "import 'node:child_process'; run('git', [])"; throw Object.assign(new Error('x'), { code: 'ENOENT' }); };
  it('reads filters after vitest related', () => {
    expect(testFilterArgs(['npx', 'vitest', 'related', 'a.mjs'])).toEqual(['a.mjs']);
    expect(routeNeedsGit({ argv: ['npx', 'vitest', 'related', 'git.test.mjs'], readFile: read }).local).toBe(true);
  });
  it('plans a bundle for a selection it cannot prove git-free, not for a proven one', () => {
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', 'pure.test.mjs'], readFile: read })).toBe(false);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', 'dir/*'], readFile: read })).toBe(true);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run'], readFile: read })).toBe(true);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', 'git.test.mjs'], readFile: read })).toBe(true);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'related', 'pure.test.mjs'], readFile: read })).toBe(true);
    expect(selectionUnproven({ argv: ['node', 'x.mjs'], readFile: read })).toBe(false);
  });
  // Review finding 1: an absent plain name is a vitest substring filter; it may select a git-using test, so it stays unproven.
  it('treats an absent plain name (substring filter) as unproven', () => {
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', 'constellation-ownership.test.mjs'], readFile: read })).toBe(true);
    expect(selectionUnproven({ argv: ['npm', 'run', 'test:unit', '--', 'ownership'], readFile: read })).toBe(true);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', 'pure.test.mjs', 'absent-name'], readFile: read })).toBe(true);
  });
  // Review finding 2: the value of a test-name option is not a file filter.
  it('consumes the value of test-name and other valued options', () => {
    for (const flag of ['-t', '--testNamePattern', '--test-name-pattern', '--exclude', '--shard', '--pool', '--environment', '--outputFile']) {
      expect(testFilterArgs(['npm', 'run', 'test:unit', '--', flag, 'package.json'])).toEqual([]);
      expect(testFilterArgs(['npx', 'vitest', 'run', flag, 'package.json', 'a.test.mjs'])).toEqual(['a.test.mjs']);
    }
  });
  it('plans a bundle when only a test-name option value is given', () => {
    const readAny = () => 'export {}'; // package.json exists and is git-free, yet no file filter was named
    expect(selectionUnproven({ argv: ['npm', 'run', 'test:unit', '--', '-t', 'package.json'], readFile: readAny })).toBe(true);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', '--testNamePattern', 'package.json'], readFile: readAny })).toBe(true);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', '--testNamePattern=package.json'], readFile: readAny })).toBe(true);
  });
  it('does not read the value of --workspace/--runner as a file filter, and bundles --changed selections', () => {
    const readAny = () => 'export {}';
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', '--workspace', 'package.json'], readFile: readAny })).toBe(true);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', '--runner', 'package.json'], readFile: readAny })).toBe(true);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', '--changed', 'a.test.mjs'], readFile: readAny })).toBe(true);
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', '--changed=HEAD~1', 'a.test.mjs'], readFile: readAny })).toBe(true);
  });
  // Round 2: a readable filter is a substring filter, so it also selects every other file whose path contains it.
  describe('a readable filter that also selects other files', () => {
    const GIT = "import { execFileSync } from 'node:child_process';\nexecFileSync('git', ['rev-parse', 'HEAD']);\n";
    const mk = (files) => {
      const dir = mkdtempSync(join(tmpdir(), 'ngr-'));
      for (const [p, body] of Object.entries(files)) { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), body); }
      return dir;
    };
    const unproven = (dir, ...args) => selectionUnproven({ argv: ['npx', 'vitest', 'run', ...args], cwd: dir });
    it('is unproven when a sibling path containing the filter spawns git', () => {
      const dir = mk({ 'pure.test.mjs': 'export {};\n', 'nested/prefix-pure.test.mjs': GIT });
      try { expect(unproven(dir, 'pure.test.mjs')).toBe(true); } finally { rmSync(dir, { recursive: true, force: true }); }
    });
    it('matches case-insensitively like vitest', () => {
      const dir = mk({ 'pure.test.mjs': 'export {};\n', 'nested/Prefix-PURE.test.mjs': GIT });
      try { expect(unproven(dir, 'pure.test.mjs')).toBe(true); } finally { rmSync(dir, { recursive: true, force: true }); }
    });
    it('is proven when every path containing the filter is git-free, and ignores node_modules and non-code files', () => {
      const dir = mk({ 'pure.test.mjs': 'export {};\n', 'nested/prefix-pure.test.mjs': 'export {};\n', 'node_modules/x/pure.test.mjs': GIT, 'notes/pure.test.mjs.md': GIT });
      try { expect(unproven(dir, 'pure.test.mjs')).toBe(false); } finally { rmSync(dir, { recursive: true, force: true }); }
    });
    // Vitest also keeps a file whose path contains relative(root, filter), so a non-canonical spelling must still scan siblings.
    it('re-bases the filter on the root: absolute, ./, .// and x/../ spellings', () => {
      const dir = mk({ 'pure.test.mjs': 'export {};\n', 'x/keep.txt': '', 'nested/prefix-pure.test.mjs': GIT });
      try {
        for (const f of [join(dir, 'pure.test.mjs'), './pure.test.mjs', './/pure.test.mjs', '././pure.test.mjs', 'x/../pure.test.mjs', './x/../pure.test.mjs']) {
          expect(unproven(dir, f), f).toBe(true);
        }
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });
    it('is unproven when an option moves the root or the project set (the filter is matched against another root)', () => {
      const dir = mk({ 'sub/pure.test.mjs': 'export {};\n', 'sub/n/prefix-pure.test.mjs': GIT });
      try {
        for (const opt of [['--dir', 'sub'], ['--root', 'sub'], ['-r', 'sub'], ['--dir=sub'], ['--root=sub'], ['--workspace', 'w.ts'], ['--project', 'p'], ['--config', 'v.ts'], ['-c', 'v.ts']]) {
          expect(unproven(dir, ...opt, 'sub/pure.test.mjs'), opt.join(' ')).toBe(true);
        }
      } finally { rmSync(dir, { recursive: true, force: true }); }
    });
    it('follows symlinked directories like the vitest glob, and ignores a dangling link', () => {
      const dir = mk({ 'pure.test.mjs': 'export {};\n', 'x/keep.txt': '' });
      const outside = mk({ 'prefix-pure.test.mjs': GIT });
      try {
        symlinkSync(outside, join(dir, 'x', 'mylink'));
        expect(unproven(dir, 'pure.test.mjs')).toBe(true); // the glob follows the link to a sibling this scan must see (and cannot read: outside the root)
        rmSync(join(dir, 'x', 'mylink'));
        symlinkSync(join(dir, 'nowhere'), join(dir, 'x', 'dangling.mjs'));
        expect(unproven(dir, 'pure.test.mjs')).toBe(false); // a dangling link selects nothing
      } finally { rmSync(dir, { recursive: true, force: true }); rmSync(outside, { recursive: true, force: true }); }
    });
    it('is unproven when a matching sibling cannot be read', () => {
      const listed = selectionUnproven({ argv: ['npx', 'vitest', 'run', 'pure.test.mjs'], readFile: (p) => { if (p === 'pure.test.mjs') return 'export {};'; throw new Error('EACCES'); }, listFiles: () => ['a/pure.test.mjs'] });
      expect(listed).toBe(true);
    });
    it('is unproven when the file listing fails', () => {
      const boom = () => { throw new Error('walk-too-large'); };
      expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', 'pure.test.mjs'], readFile: () => 'export {};', listFiles: boom })).toBe(true);
    });
    it('is unproven when two filters are given and only the second also selects a git-using sibling', () => {
      const dir = mk({ 'a.test.mjs': 'export {};\n', 'b.test.mjs': 'export {};\n', 'x/prefix-b.test.mjs': GIT });
      try { expect(unproven(dir, 'a.test.mjs', 'b.test.mjs')).toBe(true); } finally { rmSync(dir, { recursive: true, force: true }); }
    });
  });
  it('still proves a named git-free file alongside a test-name option', () => {
    expect(selectionUnproven({ argv: ['npx', 'vitest', 'run', '-t', 'x', 'pure.test.mjs'], readFile: read })).toBe(false);
  });
});


describe('transitive selection closure', () => {
  let cwd;
  beforeEach(() => { cwd = mkdtempSync(join(tmpdir(), 'git-closure-')); });
  afterEach(() => { rmSync(cwd, { recursive: true, force: true }); });
  const child = "import * as cp from 'node:child_process';";
  const git = "export const command = 'git';";
  const argv = (...roots) => ['npx', 'vitest', 'run', ...roots];
  const chain = {
    'root.test.mjs': "import './lint.mjs';",
    'lint.mjs': "import './proc.mjs';",
    'proc.mjs': "export const command = 'git'; import './throttle.mjs';",
    'throttle.mjs': child,
  };
  const scan = (files, roots = ['root.test.mjs'], options = {}) => selectionUnproven({
    cwd, argv: argv(...roots), readFile: p => {
      if (!Object.hasOwn(files, p)) throw new Error('missing fixture: ' + p);
      return files[p];
    }, listFiles: () => [], ...options,
  });
  const disk = files => {
    for (const [p, text] of Object.entries(files)) {
      mkdirSync(join(cwd, p, '..'), { recursive: true }); writeFileSync(join(cwd, p), text);
    }
  };
  const diskScan = (...roots) => selectionUnproven({ cwd, argv: argv(...roots) });

  const computedLoaderAliases = [
    "const load = module['re' + 'quire']; load.call(module, './helper.cjs');",
    "const load = module['re' + 'quire']; load.apply(module, ['./helper.cjs']);",
    "const load = module['re' + 'quire'].bind(module); load('./helper.cjs');",
    "let load; load = module['re' + 'quire']; load.call(module, './helper.cjs');",
    "const key = 'require'; const load = module[key]; load.call(module, './helper.cjs');",
    "const load = (module)?.['re' + 'quire']; load?.call(module, './helper.cjs');",
    "const load = module[('require')]; load.call(module, './helper.cjs');",
    "const load = module[`re${'quire'}`]; load.call(module, './helper.cjs');",
    String.raw`const load = module['re' + 'qu\u0069re']; load.call(module, './helper.cjs');`,
    "const load = module[\n're' /* gap */ +\r'quire'\u2028]; load.call(module, './helper.cjs');",
    "const { ['re' + 'quire']: load } = module; load.call(module, './helper.cjs');",
    "let load; ({ ['re' + 'quire']: load } = module); load.call(module, './helper.cjs');",
    "const loader = module; const load = loader['re' + 'quire']; load.call(loader, './helper.cjs');",
    "const load = vi['import' + 'Actual']; load('./helper.cjs');",
    "const { ['import' + 'Mock']: load } = vi; load('./helper.cjs');",
    "const load = globalThis['ev' + 'al']; load('require(\"./helper.cjs\")');",
  ];
  it.each(computedLoaderAliases)('fails closed for computed loader values: %s', source => {
    const files = { 'root.test.cjs': source,
      'helper.cjs': "require('node:child_process').execFileSync('git', ['rev-parse', 'HEAD']);" };
    expect(scan(files, ['root.test.cjs'])).toBe(true);
    expect(scan({ ...files, 'root.test.cjs': "require('./bridge.cjs');", 'bridge.cjs': source }, ['root.test.cjs'])).toBe(true);
    expect(scan({ ...files, 'helper.cjs': 'module.exports = 1;' }, ['root.test.cjs'])).toBe(true);
  });
  it.each(computedLoaderAliases.slice(0, 3))('production detector keeps computed loader aliases local/bundled: %s', source => {
    disk({ 'root.test.cjs': source,
      'helper.cjs': "require('node:child_process').execFileSync('git', ['rev-parse', 'HEAD']);" });
    const options = { cwd, argv: argv('root.test.cjs') };
    expect(detectTestNeedsGit(options)).toBe(true);
    writeFileSync(join(cwd, 'helper.cjs'), 'module.exports = 1;');
    expect(detectTestNeedsGit(options)).toBe(true);
    writeFileSync(join(cwd, 'root.test.cjs'), "require('./helper.cjs');");
    expect(detectTestNeedsGit(options)).toBe(false);
  });

  const hiddenLoaderVariants = [
    "module . require('./helper.cjs');",
    "module /* gap */ . /* gap */ require ('./helper.cjs');",
    "module\n.\rrequire\u2028('./helper.cjs');",
    "module['require']('./helper.cjs');", 'module[`require`](`./helper.cjs`);',
    String.raw`module.requ\u0069re('./helper.cjs');`,
    "(module).require('./helper.cjs');", "module?.require?.('./helper.cjs');",
    "const load = module . require; load('./helper.cjs');",
    "const {require: load} = module; load('./helper.cjs');",
    "module['re' + 'quire']('./helper.cjs');",
    `eval ('require("./helper.cjs")');`,
    `eval /* gap */ ('require("./helper.cjs")');`,
    `eval\n('require("./helper.cjs")');`,
    `(eval)('require("./helper.cjs")');`,
    `(0, eval)('require("./helper.cjs")');`,
    String.raw`ev\u0061l('require("./helper.cjs")');`,
    `globalThis['eval']('require("./helper.cjs")');`,
    `const load = eval; load('require("./helper.cjs")');`,
    `new /* gap */ Function('return 1');`, `Function ('return 1');`,
    `new\nWorker('./helper.cjs');`,
    `import.meta . resolve('./helper.cjs');`,
    `import.meta['resolve']('./helper.cjs');`,
    `(import.meta).resolve('./helper.cjs');`,
    `const meta = import.meta; meta.resolve('./helper.cjs');`,
    `import.meta['re' + 'solve']('./helper.cjs');`,
    String.raw`const load = create\u0052equire;`,
    String.raw`process.main\u004dodule;`,
    String.raw`require('node:\u0076m');`, 'import(`node:vm`);',
  ];
  it.each(hiddenLoaderVariants)('fails closed structurally for hidden loader %s', source => {
    const files = { 'root.test.mjs': source,
      'helper.cjs': "require('node:child_process').execFileSync('git', ['rev-parse', 'HEAD']);" };
    expect(scan(files)).toBe(true);
    expect(scan({ ...files, 'root.test.mjs': "import './bridge.mjs';", 'bridge.mjs': source })).toBe(true);
  });
  it('still proves ordinary import.meta properties and literal require dependencies', () => {
    expect(scan({ 'root.test.mjs': "const url = (import.meta).url; const same = import.meta['url']; require('./helper.cjs');",
      'helper.cjs': 'module.exports = 1;' })).toBe(false);
  });
  it.each([
    "module . require('./helper.cjs');",
    `eval ('require("./helper.cjs")');`,
  ])('production detector keeps hidden loader local/bundled: %s', source => {
    disk({ 'root.test.cjs': source,
      'helper.cjs': "require('node:child_process').execFileSync('git', ['rev-parse', 'HEAD']);" });
    const options = { cwd, argv: argv('root.test.cjs') };
    expect(detectTestNeedsGit(options)).toBe(true);
    // Hidden execution remains unproven even when the current helper happens to be pure.
    writeFileSync(join(cwd, 'helper.cjs'), 'module.exports = 1;');
    expect(detectTestNeedsGit(options)).toBe(true);
    writeFileSync(join(cwd, 'root.test.cjs'), "require('./helper.cjs');");
    expect(detectTestNeedsGit(options)).toBe(false);
  });

  it.each([
    String.raw`'git\trev-parse --is-inside-work-tree'`,
    String.raw`'git\x09rev-parse HEAD'`, String.raw`'git\u0009rev-parse HEAD'`,
    String.raw`'/usr/bin/git\trev-parse HEAD'`, '`git\\t${args}`',
    String.raw`'git\n'`, String.raw`'git\r'`,
    String.raw`'git\u2028rev-parse HEAD'`, String.raw`'git\u00a0rev-parse HEAD'`,
    "'git\trev-parse HEAD'", '`git\nrev-parse HEAD`',
  ])('detects cooked shell whitespace after Git: %s', literal => {
    const files = { 'root.test.mjs': "import './helper.mjs';",
      'helper.mjs': child + `execSync(${literal});` };
    expect(scan(files)).toBe(true);
    expect(scan({ ...files, 'helper.mjs': `const command = ${literal};` })).toBe(false);
  });
  it.each([
    "vi.importActual('./helper.mjs')", "vitest.importActual('./helper.mjs')",
    "v.importActual('./helper.mjs')", "vi.importMock('./helper.mjs')",
    "vi['importActual']('./helper.mjs')", 'vi.importActual(`./helper.mjs`)',
    String.raw`vi['import\u0041ctual']('./helper.mjs')`,
    String.raw`vi.import\u0041ctual('./helper.mjs')`,
    "importActual('./helper.mjs')",
  ])('follows Vitest runtime loader %s with a pure control', loader => {
    const files = { 'root.test.mjs': `import { vi } from 'vitest'; const {head} = await ${loader}; head();`,
      'helper.mjs': child + "export const head = () => execSync('git rev-parse HEAD');" };
    expect(scan(files)).toBe(true);
    expect(scan({ ...files, 'helper.mjs': 'export const head = () => 1;' })).toBe(false);
  });
  it.each([
    "vi.importActual(name)", "vi.importMock('./' + name)", 'vi.importActual()',
    "vi.importActual('./missing.mjs')", "vi.importMock('./helper')",
    "const load = vi.importActual; load('./helper.mjs')",
    "const { importActual: load } = vi; load('./helper.mjs')",
    "const { importMock: load } = vi; load('./helper.mjs')",
    "vi['import' + 'Actual']('./helper.mjs')",
  ])('fails closed for an unresolved Vitest loader: %s', source => {
    expect(scan({ 'root.test.mjs': `import { vi } from 'vitest'; ${source};`,
      'helper.mjs': 'export {};' })).toBe(true);
  });
  it('follows a transitive Vitest loader and reads the resolved helper', () => {
    const files = { 'root.test.mjs': "import './bridge.mjs';",
      'bridge.mjs': "import {vi as v} from 'vitest'; export const head = await v.importMock('./helper.mjs');",
      'helper.mjs': child + "export const head = () => execSync('git rev-parse HEAD');" };
    const readFile = vi.fn(p => files[p]);
    expect(scan(files, undefined, { readFile })).toBe(true);
    expect(readFile).toHaveBeenCalledWith('helper.mjs');
    expect(scan({ ...files, 'helper.mjs': 'export {};' })).toBe(false);
  });
  it.each([
    ['escaped shell tab', "import './helper.mjs';",
      String.raw`import {execSync} from 'node:child_process'; execSync('git\trev-parse --is-inside-work-tree');`],
    ['vi.importActual', "import {vi} from 'vitest'; const {head} = await vi.importActual('./helper.mjs'); head();",
      "import {execSync} from 'node:child_process'; export const head = () => execSync('git rev-parse HEAD');"],
  ])('production detector requires Git for %s and proves a pure disk control', (_name, root, helper) => {
    disk({ 'root.test.mjs': root, 'helper.mjs': helper });
    const options = { cwd, argv: argv('root.test.mjs') };
    expect(detectTestNeedsGit(options)).toBe(true);
    writeFileSync(join(cwd, 'helper.mjs'), 'export const head = () => 1;');
    expect(detectTestNeedsGit(options)).toBe(false);
  });

  it('live chain is unproven while routeNeedsGit stays unchanged', () => {
    expect(scan(chain)).toBe(true);
    expect(routeNeedsGit({ cwd, argv: argv('root.test.mjs'), readFile: p => chain[p] })).toEqual({ local: false });
  });
  it('live chain with throttle imported before the git literal is unproven', () => {
    expect(scan({ ...chain, 'proc.mjs': "import './throttle.mjs'; " + git })).toBe(true);
  });
  const forms = [
    "import './lint.mjs';", "export * from './lint.mjs';", "import defer * as x from './lint.mjs';",
    "import('./lint.mjs');", "require /* gap */ ('./lint.cjs');", 'import(`./lint.mjs`);',
  ];
  it.each(forms)('follows %s to a git closure and proves its pure control', source => {
    for (const hasChild of [true, false]) expect(scan({ ...chain, 'root.test.mjs': source,
      'lint.cjs': chain['lint.mjs'], 'throttle.mjs': hasChild ? child : 'export {};',
    }), String(hasChild)).toBe(hasChild);
  });
  it.each(['js', 'cjs', 'ts', 'mts', 'cts', 'mjs'])('parses explicit .%s modules', ext => {
    expect(scan({ 'root.test.mjs': `import './helper.${ext}';`, [`helper.${ext}`]: child + git })).toBe(true);
    expect(scan({ 'root.test.mjs': `import './helper.${ext}';`, [`helper.${ext}`]: 'export {};' })).toBe(false);
  });
  it.each(['ts', 'mts', 'cts'])('follows TypeScript .%s import assignments with a pure control', ext => {
    for (const prefix of ['', 'export ']) {
      const files = { [`root.test.${ext}`]: `${prefix}import helper = require('./helper.cjs'); helper();`,
        'helper.cjs': "const { execFileSync } = require('node:child_process'); module.exports = () => execFileSync('git', ['rev-parse', 'HEAD']);" };
      expect(scan(files, [`root.test.${ext}`])).toBe(true);
      expect(scan({ ...files, 'helper.cjs': 'module.exports = () => 1;' }, [`root.test.${ext}`])).toBe(false);
    }
  });
  it('follows transitive import assignments and cooked relative paths', () => {
    const files = { 'root.test.mjs': "import './helper.ts';",
      'helper.ts': String.raw`import helper = require('./proc\u002ecjs'); helper();`, 'proc.cjs': child + git };
    expect(scan(files)).toBe(true);
    expect(scan({ ...files, 'proc.cjs': 'module.exports = () => 1;' })).toBe(false);
  });
  it.each(["'./missing.cjs'", "'./helper'", "'#alias'", 'name', ''])('fails closed for an unproven import assignment: %s', expression => {
    expect(scan({ 'root.test.ts': `import helper = require(${expression});` }, ['root.test.ts'])).toBe(true);
  });
  it('does not treat an internal namespace import alias as a module dependency', () => {
    expect(scan({ 'root.test.ts': 'namespace A { export const x = 1; } import B = A; B.x;' }, ['root.test.ts'])).toBe(false);
  });
  const childLoads = [
    specifier => `import { execFileSync } from ${specifier};`,
    specifier => `export { execFileSync } from ${specifier};`,
    specifier => `const { execFileSync } = require(${specifier});`,
    specifier => `const { execFileSync } = await import(${specifier});`,
    specifier => `import cp = require(${specifier});`,
  ];
  it.each([
    String.raw`'node:child_\u0070rocess'`, String.raw`"child_\x70rocess"`,
    String.raw`'node:child_\u{70}rocess'`, "'node:child_\\\nprocess'",
  ])('detects cooked child-process specifier %s in every dependency form', specifier => {
    for (const load of childLoads) {
      const files = { 'root.test.mjs': "import './helper.ts';", 'helper.ts': load(specifier) + git };
      expect(scan(files), load(specifier)).toBe(true);
      // Letter escapes already conservatively count as a possible Git indicator.
      expect(scan({ ...files, 'helper.ts': load("'node:fs'") + git }), load(specifier)).toBe(false);
    }
  });
  it.each([
    ['require(`node:child_\\u0070rocess`);', 'require(`node:fs`);'],
    ['import(`child_\\x70rocess`);', 'import(`fs`);'],
  ])('detects cooked template module names: %s', (source, pure) => {
    expect(scan({ 'root.test.mjs': "import './helper.mjs';", 'helper.mjs': source + git })).toBe(true);
    expect(scan({ 'root.test.mjs': "import './helper.mjs';", 'helper.mjs': pure + git })).toBe(false);
  });
  it('does not decode a literal backslash twice when checking module names', () => {
    expect(scan({ 'root.test.mjs': "import './helper.mjs';",
      'helper.mjs': String.raw`import 'node:child_\\u0070rocess';` + git })).toBe(false);
  });
  it.each([
    ['root.test.ts', "import helper = require('./helper.cjs'); helper();", 'helper.cjs',
      "const { execFileSync } = require('node:child_process'); module.exports = () => execFileSync('git', ['rev-parse', 'HEAD']);"],
    ['root.test.mjs', "import './helper.mjs';", 'helper.mjs',
      String.raw`import { execFileSync } from 'node:child_\u0070rocess'; execFileSync('git', ['rev-parse', 'HEAD']);`],
  ])('production detector marks %s as needing Git with a pure disk control', (root, source, helper, command) => {
    disk({ [root]: source, [helper]: command });
    const options = { cwd, argv: argv(root) };
    expect(detectTestNeedsGit(options)).toBe(true);
    writeFileSync(join(cwd, helper), helper.endsWith('.cjs') ? 'module.exports = () => 1;' : 'export {};');
    expect(detectTestNeedsGit(options)).toBe(false);
  });
  it('source imports fail closed on the parser diagnostic', () => {
    expect(scan({ ...chain, 'root.test.mjs': "import source x from './lint.mjs';" })).toBe(true);
  });
  it('preserves raw template git commands reached transitively', () => {
    expect(scan({ ...chain, 'proc.mjs': child + 'execSync(`git status ${args}`);' })).toBe(true);
  });
  it.each([
    [String.raw`'g\x69t'`, true, true], ["'git'", true, true], [String.raw`'g\u0069t'`, true, true],
    [String.raw`'g\u{69}t'`, true, true], [String.raw`'g\151t'`, true, false],
    [String.raw`'\x41BC'`, true, true], [String.raw`'\\x69'`, false, true],
    [String.raw`'\X41'`, false, true], [String.raw`'\U0069'`, false, true],
    [String.raw`'\x20'`, false, true], [String.raw`'\n'`, false, true], ["'0'", false, true],
    ['`g\\x69t`', true, true], ['`g\\u{69}t${args}`', true, true],
    [String.raw`'\101'`, true, false], [String.raw`'\377'`, false, false],
  ])('literal %s has indicator %s (parse valid: %s)', (literal, indicator, valid) => {
    for (const hasChild of [false, true]) expect(scan({
      'root.test.mjs': "import './helper.mjs';",
      'helper.mjs': `const word = ${literal};` + (hasChild ? child : ''),
    }), String(hasChild)).toBe(!valid || hasChild && indicator);
  });
  it.each([child, git])('one indicator alone is proven: %s', source => {
    expect(scan({ 'root.test.mjs': "import './helper.mjs';", 'helper.mjs': source })).toBe(false);
  });
  it.each(["'/usr/bin/git'", "'/usr/bin/git status'", "'git status'", '`git ${args}`'])('cooked git shape %s', literal => {
    expect(scan({ 'root.test.mjs': "import './helper.mjs';", 'helper.mjs': child + `const x = ${literal};` })).toBe(true);
  });
  it.each([
    ['`directory\n/git`', true], ['`directory\n/git status`', true],
    [String.raw`'git\n'`, true], [String.raw`'git\r'`, true],
  ])('cooked git shape handles multiline text and exact endings: %s', (literal, indicator) => {
    for (const hasChild of [false, true]) expect(scan({
      'root.test.mjs': "import './helper.mjs';" + (hasChild ? child : ''),
      'helper.mjs': `const word = ${literal};`,
    })).toBe(hasChild && indicator);
  });
  it('root and shared-module import order do not change closure membership', () => {
    for (const deps of ["import './c.mjs'; import './g.mjs';", "import './g.mjs'; import './c.mjs';"]) {
      for (const roots of [['a.test.mjs', 'b.test.mjs'], ['b.test.mjs', 'a.test.mjs']]) {
        const shared = { 'a.test.mjs': "import './s.mjs';", 'b.test.mjs': "import './s.mjs';",
          's.mjs': deps, 'c.mjs': child, 'g.mjs': git };
        expect(scan(shared, roots)).toBe(true);
        expect(scan({ ...shared, 'a.test.mjs': "import './c.mjs';", 'b.test.mjs': "import './g.mjs';" }, roots)).toBe(false);
        expect(scan({ ...shared, 'b.test.mjs': 'export {};' }, roots)).toBe(true);
        // A only caches git; B must count that same module in its own closure.
        const cached = { ...shared, 'a.test.mjs': "import './g.mjs';", 'b.test.mjs': "import './s.mjs';" };
        expect(scan(cached, roots)).toBe(true);
        expect(scan(cached, ['b.test.mjs'])).toBe(true);
      }
    }
  });
  it('shared-module-parsed-once', () => {
    const files = { 'a.test.mjs': "import './s.mjs';", 'b.test.mjs': "import './s.mjs';", 's.mjs': 'export {};' };
    const readFile = vi.fn(p => files[p]);
    const createSourceFile = vi.fn(ts.createSourceFile);
    expect(scan(files, ['a.test.mjs', 'b.test.mjs'], { readFile, loadParser: () => ({ ...ts, createSourceFile }) })).toBe(false);
    expect(readFile.mock.calls.filter(([p]) => p === 's.mjs')).toHaveLength(1);
    expect(createSourceFile.mock.calls.filter(([p]) => p.endsWith('s.mjs'))).toHaveLength(1);
  });
  it('substring selection scans the transitive closure of every matched root', () => {
    const files = { ...chain, 'pure.test.mjs': 'export {};', 'nested/prefix-pure.test.mjs': "import '../lint.mjs';" };
    const options = { listFiles: () => ['pure.test.mjs', 'nested/prefix-pure.test.mjs'] };
    expect(scan(files, ['pure.test.mjs'], options)).toBe(true);
    expect(scan({ ...files, 'throttle.mjs': 'export {};' }, ['pure.test.mjs'], options)).toBe(false);
  });
  it.each([
    "import './dir';", "require('./helper');", "import './x.wasm';", "import '#alias';",
    "import 'file:./x.mjs';", "import '/x.mjs';", "import('./' + n);", 'require(name);',
    'import();', 'require();', "import './missing.mjs';", 'const = ;',
    'const createRequire = 1;', 'import.meta.resolve("x");', 'module.require("x");',
    'process.mainModule;', 'new Function("x");', 'eval("x");', "import vm from 'node:vm';",
    "import vm from 'vm';", 'new Worker("x");',
  ])('fails closed with local/bundle fallback for unsupported or unreadable evidence: %s', source => {
    expect(scan({ 'root.test.mjs': "import './helper.mjs';", 'helper.mjs': source })).toBe(true);
  });
  it('parser load failure fails closed; parser loading is lazy and once per scan', () => {
    const loadParser = vi.fn(() => { throw new Error('parser unavailable'); });
    expect(scan({ 'root.test.mjs': 'export {};' }, undefined, { loadParser })).toBe(true);
    expect(loadParser).toHaveBeenCalledTimes(1);
    loadParser.mockClear();
    expect(scan(chain, undefined, { argv: ['node', 'x.mjs'], loadParser })).toBe(false);
    expect(loadParser).not.toHaveBeenCalled();
    expect(scan({ 'root.test.mjs': child + git }, undefined, { loadParser })).toBe(true);
    expect(loadParser).not.toHaveBeenCalled();
    loadParser.mockImplementation(() => ts);
    expect(scan({ ...chain, 'throttle.mjs': 'export {};' }, undefined, { loadParser })).toBe(false);
    expect(loadParser).toHaveBeenCalledTimes(1);
  });
  it('does not follow bare, node: or relative JSON specifiers', () => {
    expect(scan({ 'root.test.mjs': "import './d.json'; import 'node:fs'; import 'some-package';" })).toBe(false);
  });
  it('terminates cycles, preserving both indicators', () => {
    const files = { 'root.test.mjs': "import './a.mjs';", 'a.mjs': git + "import './b.mjs';", 'b.mjs': child + "import './a.mjs';" };
    expect(scan(files)).toBe(true);
    expect(scan({ ...files, 'a.mjs': "import './b.mjs';" })).toBe(false);
  });
  const modules = (count, prefix = 'm') => Object.fromEntries(Array.from({ length: count }, (_, i) =>
    [`${prefix}${i}.mjs`, i + 1 === count ? 'export {};' : `import './${prefix}${i + 1}.mjs';`]));
  it('400 modules are proven; 401 require bundle/local fallback', () => {
    expect(scan(modules(400), ['m0.mjs'])).toBe(false);
    expect(scan(modules(401), ['m0.mjs'])).toBe(true);
  });
  it('budget-across-roots', () => {
    expect(scan({ ...modules(250, 'a'), ...modules(250, 'b') }, ['a0.mjs', 'b0.mjs'])).toBe(true);
    expect(scan({ ...modules(250), 'a.test.mjs': "import './m0.mjs';", 'b.test.mjs': "import './m0.mjs';" }, ['a.test.mjs', 'b.test.mjs'])).toBe(false);
  });
  it.each(['jsx', 'tsx'])('a pure .%s root is unproven', ext => {
    expect(scan({ [`root.test.${ext}`]: 'export {};' }, [`root.test.${ext}`])).toBe(true);
  });
  it('package directories are unproven, while an explicit pure index is proven', () => {
    disk({ 'root.test.mjs': "require('./pkg');", 'pkg/package.json': '{"main":"lib.js"}',
      'pkg/lib.js': child + git, 'pkg/index.js': 'export {};' });
    expect(diskScan('root.test.mjs')).toBe(true);
    writeFileSync(join(cwd, 'root.test.mjs'), "require('./pkg/index.js');");
    expect(diskScan('root.test.mjs')).toBe(false);
  });
  it('a transitive outside-root import fails closed', () => {
    disk({ 'repo/root.test.mjs': "import './a.mjs';", 'repo/a.mjs': "import '../../outside.mjs';", 'outside.mjs': 'export {};' });
    expect(selectionUnproven({ cwd: join(cwd, 'repo'), argv: argv('root.test.mjs') })).toBe(true);
  });
  it('a transitive symlink escape fails closed', () => {
    disk({ 'repo/root.test.mjs': "import './a.mjs';", 'repo/a.mjs': "import './link.mjs';", 'outside.mjs': 'export {};' });
    symlinkSync(join(cwd, 'outside.mjs'), join(cwd, 'repo/link.mjs'));
    expect(selectionUnproven({ cwd: join(cwd, 'repo'), argv: argv('root.test.mjs') })).toBe(true);
  });
  it('a transitive oversized import fails closed', () => {
    disk({ 'root.test.mjs': "import './big.mjs';", 'big.mjs': ' '.repeat(1024 * 1024 + 1) });
    expect(diskScan('root.test.mjs')).toBe(true);
  });
  it('alias-cycle-terminates', () => {
    disk({ 'root.test.mjs': "import './a.mjs';", 'a.mjs': "import './alias.mjs';" });
    symlinkSync('a.mjs', join(cwd, 'alias.mjs'));
    expect(diskScan('root.test.mjs')).toBe(false);
  });
  it('symlink-import-resolves-from-target-directory in both root orders', () => {
    disk({ 'a.test.mjs': "import './alias/link.mjs';", 'b.test.mjs': "import './target/helper.mjs';",
      'alias/sibling.mjs': 'export {};', 'target/helper.mjs': "import './sibling.mjs';",
      'target/sibling.mjs': child + git });
    symlinkSync('../target/helper.mjs', join(cwd, 'alias/link.mjs'));
    expect(diskScan('a.test.mjs')).toBe(true);
    for (const roots of [['a.test.mjs', 'b.test.mjs'], ['b.test.mjs', 'a.test.mjs']]) expect(diskScan(...roots)).toBe(true);
  });
  it('production detector fails closed on parser load failure with a pure two-hop control', () => {
    disk({ 'root.test.mjs': "import './a.mjs';", 'a.mjs': "import './b.mjs';", 'b.mjs': 'export {};' });
    const options = { cwd, argv: argv('root.test.mjs') };
    expect(detectTestNeedsGit({ ...options, unproven: o => selectionUnproven({ ...o, loadParser: () => { throw new Error('x'); } }) })).toBe(true);
    expect(detectTestNeedsGit(options)).toBe(false);
  });
});
