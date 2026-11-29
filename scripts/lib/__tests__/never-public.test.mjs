/** Synthetic normalization fixtures only; subprocesses run with an isolated cwd and environment. */
import { describe, it, expect, onTestFinished } from 'vitest';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { normalizeNeverPublic } from '../never-public.mjs';

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), '../never-public.mjs');

describe('normalizeNeverPublic', () => {
  it.each([
    ['normalization-order', '\uFEFFone \t\r\ntwo\t\rthree \t\r\n\r\n', 'one\ntwo\nthree\n'],
    ['leading-bom', '\uFEFFtext', 'text\n'],
    ['only-one-leading-bom', '\uFEFF\uFEFFtext', '\uFEFFtext\n'],
    ['embedded-bom-preserved', 'a\uFEFFb', 'a\uFEFFb\n'],
    ['crlf', 'a\r\nb\r\n', 'a\nb\n'],
    ['lone-cr', 'a\rb\r', 'a\nb\n'],
    ['line-end-spaces-and-tabs', 'a \t\n b\t \n\t\n c', 'a\n b\n\n c\n'],
    ['multiple-final-newlines', 'a\n\n\n', 'a\n'],
    ['no-final-newline', 'a', 'a\n'],
    ['empty-input', '', '\n'],
    ['whitespace-only', ' \t\r\n\t\r', '\n'],
    ['unicode-preserved', 'caf\u00e9 e\u0301\u00a0\n', 'caf\u00e9 e\u0301\u00a0\n'],
    ['unicode-line-separators-preserved', 'a \u2028b\t\u2029c\n', 'a \u2028b\t\u2029c\n'],
  ])('%s', (_name, input, expected) => {
    const actual = normalizeNeverPublic(Buffer.from(input, 'utf8'));
    expect(actual).toBe(expected);
    if (!expected.startsWith('\uFEFF')) expect(normalizeNeverPublic(Buffer.from(actual, 'utf8'))).toBe(expected);
  });

  it('refuses-invalid-utf8-instead-of-replacement-decoding', () => {
    expect(() => normalizeNeverPublic(Buffer.from([0x61, 0xff]))).toThrow();
  });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'never-public-hash-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const run = (args, cli = CLI, timeout = 10_000, nodeArgs = []) => spawnSync(process.execPath, [...nodeArgs, cli, ...args], {
    cwd: root, env: { HOME: root, TMPDIR: root, PATH: '' },
    encoding: 'utf8', timeout, maxBuffer: 64 * 1024,
  });
  return { root, run };
}

describe('never-public hash CLI', () => {
  it.each([
    ['file', []], ['directory', []],
    ['file', ['--preserve-symlinks-main']], ['directory', ['--preserve-symlinks-main']],
  ])('hash-cli-through-%s-symlink: %j', (kind, nodeArgs) => {
    const { root, run } = fixture();
    const link = join(root, 'linked cli.mjs');
    symlinkSync(kind === 'file' ? CLI : dirname(CLI), link, kind === 'file' ? 'file' : 'dir');
    const cli = kind === 'file' ? link : join(link, 'never-public.mjs');
    writeFileSync(join(root, 'input.md'), '\uFEFFsynthetic \t\r\nfixture\t\r\n\r\n');
    const expected = createHash('sha256').update('synthetic\nfixture\n', 'utf8').digest('hex');
    const result = run(['--hash', 'input.md'], cli, 10_000, nodeArgs);
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(`${expected}\n`);
    expect(result.stderr).toBe('');

    writeFileSync(join(root, 'binary'), Buffer.from([0xff]));
    for (const [args, error] of [
      [[], /usage/], [['--hash', 'missing.md'], /hash-read-failed/], [['--hash', 'binary'], /invalid-utf8/],
    ]) {
      const invalid = run(args, cli, 10_000, nodeArgs);
      expect(invalid.error).toBeUndefined();
      expect(invalid.status).toBe(1);
      expect(invalid.stdout).toBe('');
      expect(invalid.stderr).toMatch(error);
    }
  });

  it.each([' ', '\t', '\n'])('hash-cli-bounds-long-%j-runs', padding => {
    const { root, run } = fixture();
    const runOfPadding = padding.repeat(1024 * 1024);
    writeFileSync(join(root, 'large.md'), `${runOfPadding}x${runOfPadding}`);
    const expected = createHash('sha256').update(`${runOfPadding}x\n`, 'utf8').digest('hex');
    const result = run(['--hash', 'large.md'], CLI, 5_000);
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(`${expected}\n`);
    expect(result.stderr).toBe('');
  }, 10_000);

  it.each([[], ['missing-entry.mjs'], ['unrelated-entry.mjs']].map(args => [args]))('import-has-no-cli-side-effects: %j', args => {
    const { root, run } = fixture();
    writeFileSync(join(root, 'unrelated-entry.mjs'), '');
    const result = run(args, `import(${JSON.stringify(pathToFileURL(CLI).href)}).then(() => console.log('imported'))`, 10_000, ['--input-type=module', '-e']);
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('imported\n');
    expect(result.stderr).toBe('');
  });

  it('hash-cli-parity', () => {
    const { root, run } = fixture();
    const bytes = Buffer.from('\uFEFFsynthetic \t\r\nfixture\t\r\n\r\n');
    const filename = 'input with spaces.md';
    writeFileSync(join(root, filename), bytes);
    const expected = createHash('sha256').update(normalizeNeverPublic(bytes), 'utf8').digest('hex');
    const result = run(['--hash', filename]);
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(`${expected}\n`);
    expect(result.stderr).toBe('');
  });

  it.each([[], ['--hash'], ['--unknown'], ['--hash', 'missing.md'], ['--hash', 'a', 'b']].map(args => [args]))(
    'refuses-invalid-arguments-or-missing-file: %j', args => {
      const { run } = fixture();
      const result = run(args);
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toMatch(/never-public:/);
    },
  );

  it('hash-cli-refuses-invalid-utf8', () => {
    const { root, run } = fixture();
    writeFileSync(join(root, 'binary'), Buffer.from([0xff]));
    const result = run(['--hash', 'binary']);
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/never-public:.*utf-?8/i);
  });
});
