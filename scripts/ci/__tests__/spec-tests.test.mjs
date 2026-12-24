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

  it('CLI picks tests that name data themselves or in a directly named file, comments included, and discovers new tests on every run', () => fixture(({ write, cli }) => {
    for (const [path, text] of Object.entries(readers)) write(path, text);
    expect(lines(cli('--list'))).toEqual(['comment.test.mjs', 'direct.test.mjs', 'one.test.mjs', 'src/_data/intents/__tests__/always.test.mjs']);
    write('new.test.mjs', 'const x = "_data";');
    const all = lines(cli('--list'));
    expect(all).toContain('new.test.mjs');
    const parts = [1, 2, 3].map(i => lines(cli(`--part=${i}/3`)));
    expect(parts.flat().sort()).toEqual(all);
    expect(new Set(parts.flat()).size).toBe(all.length);
  }), 30000);

  it('CLI parts are the same with and without timing entries of deleted tests', () => fixture(({ write, cli }) => {
    for (const name of ['a', 'b', 'c', 'new']) write(`${name}.test.mjs`, 'const x = "_data";');
    const live = { 'a.test.mjs': 9, 'b.test.mjs': 5, 'c.test.mjs': 1 };
    const dead = { 'gone-1.test.mjs': 100, 'gone-2.test.mjs': 100, 'gone-3.test.mjs': 100 };
    const run = (unit) => {
      write('scripts/ci/test-timings.json', JSON.stringify({ unit }));
      return [1, 2].map(i => lines(cli(`--part=${i}/2`)));
    };
    expect(run({ ...live, ...dead })).toEqual(run(live));
  }), 60000);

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

  it('leaves out a test that reaches spec data in another way; the merge group covers it', () => fixture(({ write, cli }) => {
    const tree = {
      'direct.test.mjs': readers['direct.test.mjs'],
      'two.test.mjs': readers['two.test.mjs'],
      'scripts/helper.mjs': readers['scripts/helper.mjs'],
      'scripts/reader.mjs': readers['scripts/reader.mjs'],
      'joined.test.mjs': "const script = join(ROOT, 'scripts', 'reader.mjs');",
      'tracked.test.mjs': 'execFileSync("git", ["ls-files"]);',
    };
    for (const [path, text] of Object.entries(tree)) write(path, text);
    expect(lines(cli('--list'))).toEqual(['direct.test.mjs']);
  }));
});
