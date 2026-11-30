import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import ts from 'typescript';
import { ciJobLogApiArgs, readCiJobLog, ciLogReadFailureKind } from '../gh-ci-log.mjs';
import { classifyGhRead } from '../gh-throttle.mjs';
import { classifyGhResource } from '../gh-argv.mjs';

const path = 'repos/o/r/actions/jobs/42/logs';
describe('raw CI job log transport', () => {
  it('keeps flagged job reads on the core read budget without hiding mutation flags', () => {
    const args = ciJobLogApiArgs(path);
    expect(classifyGhRead(args)).toBe(true);
    expect(classifyGhResource(args)).toBe('core');
    expect(classifyGhRead([...args, '--method', 'POST'])).toBe(false);
    expect(classifyGhRead([...args, '--input', 'body.json'])).toBe(false);
  });
  it.each([false, true])('returns the whole non-escape log byte-identically (async=%s)', async asynchronous => {
    const raw = '2026-11-17T12:00:00Z passing step\r\n2026-11-17T12:00:10Z FAIL café\r\n\ttrailing spaces  \n';
    const exec = vi.fn(asynchronous ? async () => raw : () => raw);
    const opts = { encoding: 'utf8', timeout: 1000, maxBuffer: 4096 };
    expect(await readCiJobLog({ path, exec, opts })).toEqual({ ok: true, text: raw, filtered: false });
    // Caller opts win key by key; the default stdio bound the caller did not name still reaches gh.
    expect(exec).toHaveBeenCalledWith('gh', ['api', '--allow-escape-sequences', path],
      { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
  });
  it.each([false, true])('reads escape-coded logs without stripping bytes (async=%s)', async async => {
    const raw = '\x1b[31mFAIL\x1b[0m\n';
    const read = (_command, args) => {
      if (!args.includes('--allow-escape-sequences')) throw new Error('the response contains terminal escape sequences');
      return raw;
    };
    const exec = async ? async (...args) => read(...args) : read;
    expect(await readCiJobLog({ repo: 'o/r', jobId: 42, exec })).toEqual({ ok: true, text: raw, filtered: false });
    expect(ciJobLogApiArgs(path)).toEqual(['api', '--allow-escape-sequences', path]);
  });
  it('keeps the default timeout, encoding and stdio bounds when a caller overrides only maxBuffer', () => {
    const exec = vi.fn(() => 'log');
    expect(readCiJobLog({ path, exec, opts: { maxBuffer: 64 * 1024 * 1024 } })).toEqual({ ok: true, text: 'log', filtered: false });
    expect(exec).toHaveBeenCalledWith('gh', ciJobLogApiArgs(path),
      { encoding: 'utf8', timeout: 30_000, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  });
  it('passes a 16 MiB maxBuffer by default so a multi-megabyte whole-job log is not ENOBUFS', () => {
    const exec = vi.fn(() => 'log');
    readCiJobLog({ path, exec });
    expect(exec.mock.calls[0][2]).toMatchObject({ maxBuffer: 16 * 1024 * 1024, timeout: 30_000 });
  });
  it.each([false, true])('fails closed with a typed unreadable result (async=%s)', async async => {
    const exec = async ? async () => { throw new Error('HTTP 404'); } : () => { throw new Error('HTTP 404'); };
    expect(await readCiJobLog({ path, exec })).toEqual({ ok: false, reason: 'log-unreadable', detail: 'HTTP 404' });
  });
});

describe('ciLogReadFailureKind', () => {
  const escape = 'the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway';
  it.each([
    ['escape-refused', { stderr: escape }],
    ['escape-refused', { message: escape }],
    ['escape-refused', { message: 'TERMINAL ESCAPE SEQUENCES' }],
    ['too-large', { code: 'ENOBUFS' }],
    ['too-large', { message: 'stdout maxBuffer length exceeded' }],
    ['timeout', { code: 'ETIMEDOUT' }],
    ['timeout', { signal: 'SIGTERM' }],
    ['not-found', { stderr: 'gh: Not Found (HTTP 404)' }],
    ['gone', { message: 'gh: Gone (HTTP 410)' }],
    ['auth', { message: 'gh: Unauthorized (HTTP 401)' }],
    ['auth', { message: 'gh: Forbidden (HTTP 403)' }],
    ['rate-limited', { message: 'gh: Too Many Requests (HTTP 429)' }],
    ['rate-limited', { message: 'gh: Forbidden (HTTP 403)', stderr: 'API rate limit exceeded' }],
    ['empty', new Error('unreadable log')],
    ['other', new Error('retry evidence budget exhausted')],
    ['other', new Error('unknown read failure')],
    ['escape-refused', { stderr: Buffer.concat([Buffer.alloc(4096 - Buffer.byteLength(escape), 32), Buffer.from(escape)]) }],
    ['other', { stderr: Buffer.concat([Buffer.alloc(4096, 32), Buffer.from(escape)]) }],
    ['escape-refused', { message: Buffer.from(escape) }],
    ['other', { code: 42, signal: {} }],
    ['other', { code: '', signal: '' }],
    ['gone', { message: '(HTTP 410) ... (HTTP 404)' }],
    ['not-found', { message: '(HTTP 404)', stderr: '(HTTP 410)' }],
    ['gone', { message: '(http 410)' }],
    ['escape-refused', { message: `${escape} (HTTP 404)`, code: 'ENOBUFS', signal: 'SIGTERM' }],
    ['too-large', { code: 'ENOBUFS', message: 'ETIMEDOUT', signal: 'SIGTERM' }],
    ['timeout', { code: 'ETIMEDOUT', stderr: '(HTTP 429)' }],
    ['other', { message: 'HTTP 4040' }],
    ['other', { message: '404' }],
    ['other', { message: '(HTTP 4040)' }],
    ['other', { message: 'HTTP 404' }],
    ['other', { message: 'rate limit' }],
  ])('maps each read failure to one closed-list kind: %s (case %#)', (kind, error) => {
    expect(ciLogReadFailureKind(error)).toBe(kind);
  });

  it.each([null, 'terminal escape sequences', {}, { message: 42 },
    { get message() { throw new Error('unreadable field'); } },
    new Proxy({}, { get() { throw new Error('unreadable proxy'); } })])(
    'returns other without throwing for defensive input %#', error => {
      expect(ciLogReadFailureKind(error)).toBe('other');
    });

  it.each([
    ['too-large', { code: 'ENOBUFS', get message() { throw new Error('unreadable field'); } }],
    ['timeout', { get code() { throw new Error('unreadable field'); }, signal: 'SIGTERM' }],
    ['not-found', { get signal() { throw new Error('unreadable field'); }, message: '(HTTP 404)' }],
    ['auth', { message: '(HTTP 401)', get stderr() { throw new Error('unreadable field'); } }],
    ['escape-refused', { message: {}, stderr: escape }],
    ['too-large', { code: 'ENOBUFS', message: Object.assign(Buffer.from(escape), {
      subarray() { throw new Error('malformed buffer'); },
    }) }],
  ])('classifies remaining fields independently as %s', (kind, error) => {
    expect(ciLogReadFailureKind(error)).toBe(kind);
  });

  it('returns only the kind when stderr contains a token and terminal controls', () => {
    expect(ciLogReadFailureKind({ stderr: `\x1b[31mghp_0123456789abcdefSECRET\n${escape}` })).toBe('escape-refused');
  });
});

// Inspect command arrays (including endpoint variables) and shell snippets in every text file.
function bypasses(source, name) {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  const declarations = new Map();
  let shellSource = source;
  const collect = node => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) declarations.set(node.name.text, node.initializer);
    // Error-message fixtures describe failed reads; they do not execute shell commands.
    if (ts.isNewExpression(node) && node.expression.getText(file) === 'Error') {
      for (const arg of node.arguments ?? []) {
        if (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) {
          shellSource = shellSource.slice(0, arg.getStart(file))
            + ' '.repeat(arg.getWidth(file)) + shellSource.slice(arg.end);
        }
      }
    }
    ts.forEachChild(node, collect);
  };
  collect(file);
  const expanded = (node, seen = new Set()) => {
    if (ts.isIdentifier(node) && declarations.has(node.text) && !seen.has(node.text)) {
      return expanded(declarations.get(node.text), new Set([...seen, node.text]));
    }
    return node.getText(file);
  };
  const errors = [];
  const visit = node => {
    if (ts.isArrayLiteralExpression(node)) {
      const parts = node.elements.map(element => expanded(element));
      if (/^['"]api['"]$/.test(parts[0] ?? '') && parts.some(part => /\/logs\b/.test(part))) errors.push(node.getText(file));
      if (parts.some(part => /^['"]run['"]$/.test(part)) && parts.some(part => /^['"]view['"]$/.test(part))
        && parts.some(part => /^['"]--log(?:-failed)?['"]$/.test(part))) errors.push(node.getText(file));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  if (/\bgh\s+run\s+view\b[^\n]*--log(?:-failed)?\b/.test(shellSource)
    || /\bgh\s+api\b[^\n]*\/logs\b/.test(shellSource)) errors.push('shell job-log command');
  return errors;
}

// Follow-up: finding-producing log readers on gh 2.104.
// These readers retain origin/main's transport until their log matching is addressed.
// Pin each existing bypass count so the allowlist grants no additional direct reads.
// reconcile-pass also contains the timeout classifier transport pinned separately below.
const deferredFindingReaders = new Map([
  ['scripts/conveyor/ci-auth-diagnosis.mjs', 1],
  ['scripts/conveyor/credential-inventory.mjs', 1],
  ['scripts/conveyor/ci-red-recovery-watch.mjs', 1],
  ['scripts/conveyor/main-ci-red-probe.mjs', 0], // Reads logs through ciJobLogApiArgs.
  ['scripts/conveyor/reconcile-pass.mjs', 1],
  ['scripts/conveyor/stale-base-refresh.mjs', 0], // Job-log reads use ciJobLogApiArgs.
  ['scripts/lib/drain-queue-safety.mjs', 0], // All job-log readers use ciJobLogApiArgs, including generic endpoint readers.
  ['scripts/lib/finished-ci-cache.mjs', 0],
  ['scripts/lib/red-main-quarantine-io.mjs', 1], // Only the documented shell command remains; readJobFailures uses the helper.
  ['scripts/lib/renamed-pr-refresh.mjs', 1],
  ['scripts/operations/operator-queue.mjs', 1],
  ['scripts/review-hold-probe.mjs', 1],
]);

// Generic path arguments are invisible to the endpoint scanner; pin their raw/JSON split explicitly.
const timeoutReaders = new Map([
  ['scripts/conveyor/reconcile-pass.mjs', 'plainApi'],
  ['scripts/lib/fix-facts.mjs', 'plain'],
]);

describe('CI log reader structural guard', () => {
  it('uses the shared transport only for raw timeout classifier reads', () => {
    for (const [name, reader] of timeoutReaders) {
      const source = readFileSync(resolve(name), 'utf8');
      expect(source, name).toContain(`const ${reader} = (path, raw`);
      expect(source, name).toContain("const value = exec('gh', raw ? ciJobLogApiArgs(path) : ['api', path],");
    }
  });
  it('rejects direct API arrays, endpoint aliases, run-view arrays and shell readers', () => {
    for (const source of ["exec('gh', ['api', `repos/${repo}/actions/jobs/${id}/logs`])",
      "const endpoint = `repos/${repo}/actions/jobs/${id}/logs`; exec('gh', ['api', endpoint])",
      "gh(['run', 'view', '--job', id, '--log-failed'])", 'gh run view 42 --log', 'gh api repos/o/r/actions/jobs/42/logs']) {
      expect(bypasses(source, 'fixture.mjs').length).toBeGreaterThan(0);
    }
    expect(bypasses('exec("gh", ciJobLogApiArgs(path), opts)', 'fixture.mjs')).toEqual([]);
    expect(bypasses('throw new Error("Command failed: gh api .../logs")', 'fixture.mjs')).toEqual([]);
    expect(bypasses('throw new Error(exec("gh api repos/o/r/actions/jobs/42/logs"))', 'fixture.mjs'))
      .toEqual(['shell job-log command']);
  });
  it('requires the helper outside the explicit deferred readers in scripts and skills-src', () => {
    const root = resolve('.');
    const violations = [];
    const walk = directory => {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.isSymbolicLink() || entry.name === 'node_modules' || entry.name === '__tests__') continue;
        const path = resolve(directory, entry.name);
        if (entry.isDirectory()) { walk(path); continue; }
        const name = relative(root, path);
        if (/\.(?:test|spec)\./.test(name) || name === 'scripts/lib/gh-ci-log.mjs') continue;
        const source = readFileSync(path, 'utf8');
        if (source.includes('\0')) continue;
        const issues = bypasses(source, name);
        if (name === 'scripts/conveyor/reconcile-pass.mjs') {
          // Pin the signature reader; the generic-path timeout reader is pinned separately above.
          expect(issues).toEqual(["['api', `repos/${repo}/actions/jobs/${jobId}/logs`]"]);
        } else if (timeoutReaders.has(name)) {
          expect(issues, name).toEqual([]);
        } else if (deferredFindingReaders.has(name)) {
          expect({ name, bypasses: issues.length }).toEqual({ name, bypasses: deferredFindingReaders.get(name) });
        } else {
          for (const issue of issues) violations.push(`${name}: ${issue}`);
        }
      }
    };
    walk(resolve(root, 'scripts'));
    walk(resolve(root, 'skills-src'));
    expect(violations).toEqual([]);
  });
});
