// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { classifyShardLog, OOM_SIGNATURES, RUNNER_LOSS_SIGNATURES } from '../shard-failure-summary.mjs';

const dirs = [];
const temp = () => { const dir = mkdtempSync(join(tmpdir(), 'shard-summary-')); dirs.push(dir); return dir; };
afterEach(() => dirs.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true })));
async function* chunks(...parts) { yield* parts; }
const classify = (...parts) => classifyShardLog(chunks(...parts));
const cli = (log, { summary = 'file', missing = false, unreadable = false } = {}) => {
  const dir = temp(), path = join(dir, 'shard.log'), destination = summary === 'directory' ? dir : join(dir, 'summary.md');
  if (!missing) writeFileSync(path, log);
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('../shard-failure-summary.mjs', import.meta.url)), '--shard=9', unreadable ? dir : path], {
    cwd: dir, env: { HOME: dir, TMPDIR: dir, ...(summary === 'absent' ? {} : { GITHUB_STEP_SUMMARY: destination }) },
    encoding: 'utf8', timeout: 5000, maxBuffer: 128 * 1024,
  });
  return { ...result, summary: summary === 'file' && !missing && !unreadable && result.stdout
    ? readFileSync(destination, 'utf8') : '' };
};

describe('streamed shard failure classification', () => {
  it('exports both signature regexes for other diagnostic consumers', () => {
    expect(OOM_SIGNATURES).toBeInstanceOf(RegExp);
    expect(RUNNER_LOSS_SIGNATURES).toBeInstanceOf(RegExp);
    expect(OOM_SIGNATURES.test('ERR_WORKER_OUT_OF_MEMORY')).toBe(true);
    expect(RUNNER_LOSS_SIGNATURES.test('lost communication with the server')).toBe(true);
  });
  it.each([
    ['worker code', 'ERR_WORKER_OUT_OF_MEMORY'],
    ['memory limit', 'Worker terminated due to reaching memory limit'],
  ])(
    'finds the OOM signature %s at EOF without a newline', async (_label, signature) => {
      expect(await classify(signature)).toMatchObject({ cause: 'worker OOM', also: null });
    },
  );
  it.each([
    ['communication loss', 'lost communication with the server'],
    ['shutdown signal', 'runner has received a shutdown signal'],
  ])(
    'distinguishes runner loss %s', async (_label, signature) => {
      expect(await classify(signature)).toMatchObject({ cause: 'runner lost', also: null });
    },
  );
  it('strips CSI sequences, counts FAIL/❯/× lines, selects last errors and first origin', async () => {
    expect(await classify('\x1b[31m FAIL a\x1b[0m\n ❯ b\n× c\nnot FAIL\nErrors 2 errors\n',
      'This error originated in "first.test.mjs" test file.\nErrors 9725 errors\n',
      'This error originated in `second.test.mjs` test file.\nERR_WORKER_OUT_OF_MEMORY')).toEqual({
      cause: 'worker OOM', also: null, failLines: 3, errors: 9725, origin: 'first.test.mjs', truncatedLines: 0,
    });
  });
  it('strips ANSI escapes split across chunk boundaries', async () => {
    expect(await classify('\x1b[3', '1m FAIL a\x1b[', '0m\nERR_WORKER_OUT_OF_MEMORY')).toMatchObject({ failLines: 1, cause: 'worker OOM' });
  });
  it.each([
    ['incidental prose', 'An assertion originated in "spoof.test.mjs" test file.'],
    ['missing filename', 'This error originated in test file.'],
    ['missing suffix', 'This error originated in "spoof.test.mjs"'],
    ['wrong suffix', 'This error originated in "spoof.test.mjs" some other file.'],
  ])('ignores an invalid origin candidate (%s) and keeps looking for the first complete diagnostic', async (_label, candidate) => {
    expect(await classify(`${candidate}\nThis error originated in 'valid.test.mjs' test file.\n`))
      .toMatchObject({ origin: 'valid.test.mjs' });
  });
  it('keeps origin unknown when the only candidate is incidental prose', async () => {
    expect(await classify('An assertion originated in "spoof.test.mjs" test file.\n'))
      .toMatchObject({ origin: null });
  });
  it('never places a diagnostic signature in a test title', ({ task }) => {
    const visit = suite => {
      for (const entry of suite.tasks) {
        expect(OOM_SIGNATURES.test(entry.name) || RUNNER_LOSS_SIGNATURES.test(entry.name)).toBe(false);
        if (entry.type === 'suite') visit(entry);
      }
    };
    visit(task.file);
  });
  it('parses CR-only logs and treats CRLF as one line ending', async () => {
    expect(await classify('FAIL a\r❯ b\r\n× c\rErrors 4 errors\rERR_WORKER_OUT_OF_MEMORY')).toMatchObject({ failLines: 3, errors: 4, truncatedLines: 0 });
  });
  it('stays silent for ordinary test failures and keeps absent fields unknown', async () => {
    expect(await classify('FAIL assertion\n')).toEqual({ cause: null, also: null, failLines: 1, errors: null, origin: null, truncatedLines: 0 });
    expect(await classify('ERR_WORKER_OUT_OF_MEMORY')).toMatchObject({ failLines: 0, errors: null, origin: null });
  });
  it('discards partial evidence on a stream read error without throwing', async () => {
    async function* broken() { yield 'ERR_WORKER_OUT_OF_MEMORY\n'; throw new Error('unreadable stream'); }
    expect(await classifyShardLog(broken())).toMatchObject({ cause: null, also: null });
  });
  it.each([-1, NaN, Infinity, 1.5])('defaults invalid line-prefix size %s to 64 KiB', async maxLinePrefix => {
    expect(await classifyShardLog(chunks('FAIL ' + 'x'.repeat(2048) + '\nERR_WORKER_OUT_OF_MEMORY'), { maxLinePrefix }))
      .toMatchObject({ cause: 'worker OOM', failLines: 1, truncatedLines: 0 });
  });
  it.each([0, 1, -1, NaN, Infinity])('raises or defaults insufficient overlap %s across a chunk boundary', async overlap => {
    expect(await classifyShardLog(chunks('x'.repeat(70000) + 'Worker terminated due to reaching memory limi', 't'), { overlap }))
      .toMatchObject({ cause: 'worker OOM', truncatedLines: 1 });
  });
  it('bounds retained memory on a 20 MB line, finds a late split signature and resumes line parsing', async () => {
    const chunkSize = 4096, maxLinePrefix = 65536, overlap = 256;
    const signature = 'ERR_WORKER_OUT_OF_MEMORY';
    const start = 20 * chunkSize - 8;
    const plain = Buffer.alloc(chunkSize, 'x');
    let reports = 0, peak = 0;
    async function* large() {
      for (let offset = 0; offset < 20 * 1024 * 1024; offset += chunkSize) {
        const part = Buffer.from(plain);
        for (let i = Math.max(offset, start); i < Math.min(offset + chunkSize, start + signature.length); i++) part[i - offset] = signature.charCodeAt(i - start);
        yield part;
      }
      yield '\r\x1b[3'; yield '1m FAIL recovered\x1b[0m\r';
      yield 'This error originated in "recovered.test.mjs" test file.\rErrors 9 errors\r';
    }
    const result = await classifyShardLog(large(), { maxLinePrefix, overlap, onRetainedBytes: bytes => {
      reports++; peak = Math.max(peak, bytes);
      expect(bytes).toBeLessThanOrEqual(overlap + maxLinePrefix + 4096);
      expect(bytes).toBeLessThanOrEqual(4 * chunkSize + maxLinePrefix);
    } });
    expect(reports).toBe(5123);
    expect(peak).toBeGreaterThan(0);
    expect(result).toEqual({ cause: 'worker OOM', also: null, failLines: 1, errors: 9, origin: 'recovered.test.mjs', truncatedLines: 1 });
  });
  it('caps huge overlap at 1 MiB with an explicit retained-buffer bound', async () => {
    let reports = 0;
    async function* large() { for (let i = 0; i < 20; i++) yield 'x'.repeat(131072); yield 'lost communication with the server'; }
    const result = await classifyShardLog(large(), { overlap: Number.MAX_SAFE_INTEGER, onRetainedBytes: bytes => {
      reports++; expect(bytes).toBeLessThanOrEqual(1024 * 1024 + 65536 + 4096);
    } });
    expect(reports).toBe(21);
    expect(result.cause).toBe('runner lost');
  });
  it('caps huge line prefixes at 1 MiB, reports truncation and resumes parsing', async () => {
    const cap = 1024 * 1024;
    let reports = 0, peak = 0;
    async function* large() {
      for (let i = 0; i < 17; i++) yield 'x'.repeat(65536);
      yield '\nFAIL recovered\nThis error originated in "recovered.test.mjs" test file.\nERR_WORKER_OUT_OF_MEMORY';
    }
    const result = await classifyShardLog(large(), { maxLinePrefix: 2 * cap, onRetainedBytes: bytes => {
      reports++;
      peak = Math.max(peak, bytes);
    } });
    expect(reports).toBe(18);
    expect(peak).toBeLessThanOrEqual(cap + 256);
    expect(result).toMatchObject({ cause: 'worker OOM', failLines: 1, origin: 'recovered.test.mjs', truncatedLines: 1 });
  });
});

describe('shard diagnostic CLI (temporary log and summary fixtures)', () => {
  it.each([
    ['Markdown and HTML', '![t](https://x) <a href=..> <!--', '__t__https_//x___a_href_..____--'],
    ['OSC hyperlinks', '\x1b]8;;https://evil.invalid\x07safe.test.mjs\x1b]8;;\x07', 'safe.test.mjs'],
    ['terminal and directional controls', '\x00\x1b[31msafe\x1b[0m\u202e\u2066.test.mjs\u2069\x7f', 'safe.test.mjs'],
    ['field spoofing', 'safe.test.mjs errors=0 origin=trusted also=runner lost', 'safe.test.mjs_errors_0_origin_trusted_also_runner_lost'],
    ['long filename', 'x'.repeat(1024), 'x'.repeat(256)],
    ['control-only filename', '\x00\u202e\u2066\x7f', 'unknown'],
    ['allowed filename characters', '@scope/a-Z_9.test+mjs', '@scope/a-Z_9.test+mjs'],
    ['70 KiB filename', 'x'.repeat(70 * 1024), 'unknown'],
  ])('sanitizes origin before both outputs (%s)', (_label, origin, expected) => {
    const result = cli(`This error originated in "${origin}" test file.\nERR_WORKER_OUT_OF_MEMORY`);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe(`::error title=Shard 9 worker OOM::fail-lines=0 errors=unknown origin=${expected}\n`);
    expect(result.summary).toBe(`Shard 9: worker OOM; fail-lines=0; errors=unknown; origin=${expected}\n`);
  });
  it('emits exactly one OOM annotation and one step-summary line with parsed fields', () => {
    const result = cli('FAIL example\nErrors 9725 errors\nThis error originated in "x.test.mjs" test file.\nERR_WORKER_OUT_OF_MEMORY\n');
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe('::error title=Shard 9 worker OOM::fail-lines=1 errors=9725 origin=x.test.mjs\n');
    expect(result.summary).toBe('Shard 9: worker OOM; fail-lines=1; errors=9725; origin=x.test.mjs\n');
  });
  it('uses an OOM title and lists runner loss when both signatures match', () => {
    const result = cli('lost communication with the server\nERR_WORKER_OUT_OF_MEMORY\nErrors 9725 errors\nThis error originated in "x.test.mjs" test file.');
    expect(result.stdout).toBe('::error title=Shard 9 worker OOM::fail-lines=0 errors=9725 origin=x.test.mjs also=runner lost\n');
    expect(result.summary).toBe('Shard 9: worker OOM; fail-lines=0; errors=9725; origin=x.test.mjs; also=runner lost\n');
  });
  it('emits runner-loss-only diagnostics without an OOM claim anywhere', () => {
    const result = cli('runner has received a shutdown signal');
    expect(result.stdout).toBe('::error title=Shard 9 runner lost::fail-lines=0 errors=unknown origin=unknown\n');
    expect(result.summary).toBe('Shard 9: runner lost; fail-lines=0; errors=unknown; origin=unknown\n');
    expect(result.stdout + result.stderr + result.summary).not.toContain('OOM');
  });
  it('escapes workflow-command data and strips CSI sequences from origin filenames', () => {
    const result = cli('This error originated in "\x1b[31mfile%:,.test.mjs\x1b[0m" test file.\nERR_WORKER_OUT_OF_MEMORY');
    expect(result.stdout).toBe('::error title=Shard 9 worker OOM::fail-lines=0 errors=unknown origin=file___.test.mjs\n');
    expect(result.summary).toBe('Shard 9: worker OOM; fail-lines=0; errors=unknown; origin=file___.test.mjs\n');
  });
  it.each([{ missing: true }, { unreadable: true }, {}])('exits zero and stays silent with no readable matching evidence: %j', options => {
    const result = cli('FAIL ordinary assertion\n', options);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.summary).toBe('');
  });
  it.each(['absent', 'directory'])('keeps the diagnostic advisory when the summary destination is %s', summary => {
    const result = cli('ERR_WORKER_OUT_OF_MEMORY', { summary });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('::error title=Shard 9 worker OOM::');
  });
});

describe('shard-step test collection refuses incomplete workflow fixtures', () => {
  afterEach(() => {
    vi.doUnmock('node:fs');
    vi.doUnmock('vitest');
    vi.resetModules();
  });
  it.each([0, 1, 3])('rejects %s selected steps before parameterized test collection', async count => {
    const fixture = join(temp(), 'ci.json');
    writeFileSync(fixture, JSON.stringify({ jobs: { 'test-shard': {
      steps: Array.from({ length: count }, (_, i) => ({ name: `Unit suite shard ${i}`, run: 'exit 0' })),
    } } }));
    // Import the collection code with its workflow read redirected to a private fixture.
    // No workflow or other host file is read, and no nested tests are registered.
    vi.doMock('node:fs', async importOriginal => ({
      ...await importOriginal(), readFileSync: (_path, ...args) => readFileSync(fixture, ...args),
    }));
    vi.doMock('vitest', () => ({
      afterEach: () => {}, beforeEach: () => {}, expect, it: () => {},
      describe: { each: () => { throw new Error('collection continued without verifying step count'); } },
    }));
    await expect(import('./ci-unit-shard-step.test.mjs')).rejects.toThrow(/expected .* to be 2/);
  });
});
