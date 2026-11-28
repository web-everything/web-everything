/** Synthetic normalization fixtures only; subprocesses run with an isolated cwd and environment. */
import { describe, it, expect, onTestFinished } from 'vitest';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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
  const run = args => spawnSync(process.execPath, [CLI, ...args], {
    cwd: root, env: { HOME: root, TMPDIR: root, PATH: '' },
    encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024,
  });
  return { root, run };
}

describe('never-public hash CLI', () => {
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
