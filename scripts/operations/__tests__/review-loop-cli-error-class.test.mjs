/**
 * @file review-loop-cli-error-class.test.mjs — REVIEW-CLI-ERROR-CLASS: review-loop-cli prints a FIXED error
 * class, never a raw error message (a probe leaked a synthetic Bearer token through park output / filing results).
 * Merge-path checklist 7 (fail-open catches: an unknown error parks, never accepts) and 8 (write ordering: a
 * failed filing leaves the state as it was) — the end-to-end negatives live in review-loop-cli.test.mjs
 * ("error-class" describe); this file pins the classifier and the static ban on `.message` in output.
 */
import { usePolicyFixture } from '../../conveyor/soak/policy-fixture.mjs';
import fs, { readFileSync, writeFileSync, mkdtempSync, symlinkSync, chmodSync, statSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { URL as NodeURL } from 'node:url';
import { describe, it, expect, vi } from 'vitest';

import * as cli from '../review-loop-cli.mjs';
import { notApplied } from '../effect-executor.mjs';
import { createRegistry, op } from '../registry.mjs';
import { effect, judge } from '../step-kinds.mjs';
import { createMemoryRunStore } from '../run-store.mjs';

// Inject descriptor operations into the real writer. Builtin module mocks can
// miss imports captured before the mock, including the hermetic fs wrappers.

const SOURCE = readFileSync(new NodeURL('../review-loop-cli.mjs', import.meta.url), 'utf8');
const CLASSES = ['auth', 'network', 'usage-limit', 'rate-limit', 'not-found', 'parse', 'publish-held', 'publish-void', 'unknown'];

describe('publish refusal classes', () => {
  const NOW = '2026-12-01T12:00:00.000Z';
  const isolated = usePolicyFixture(Date.parse(NOW));
  const held = 'review held: CI still pending on reviewed head; effect deferred: job deadline near';
  const voided = 'review void: head moved or CI became red';

  it('publish classes need strict notApplied === true', () => {
    expect(cli.ERROR_CLASSES).toEqual(CLASSES);
    for (const message of [held, voided]) {
      expect(cli.classifyErrorClass(new Error(message))).toBe('unknown');
      for (const flag of ['true', 1, {}, false, undefined, null]) {
        expect(cli.classifyErrorClass(Object.assign(new Error(message), { notApplied: flag }))).toBe('unknown');
      }
    }
    expect(cli.classifyErrorClass(notApplied(held))).toBe('publish-held');
    expect(cli.classifyErrorClass(notApplied(voided))).toBe('publish-void');
    expect(cli.classifyErrorClass(new Error('review held: CI timed out'))).toBe('network');
    expect(cli.classifyErrorClass({ notApplied: true, message: { toString: () => held } })).toBe('unknown');
  });

  it('misleading prefixes fall through to the regex list', () => {
    for (const message of [' review held: x', 'Review held: x', 'review held x',
      'error: review void: x', 'review voided: x']) {
      expect(cli.classifyErrorClass(notApplied(message))).toBe('unknown');
    }
    expect(cli.classifyErrorClass(notApplied(' Review held: timed out'))).toBe('network');
    expect(cli.classifyErrorClass(notApplied('error: review void: 404'))).toBe('not-found');
    expect(cli.classifyErrorClass(notApplied('effect deferred: job deadline near: before publish checks'))).toBe('unknown');
  });

  it('a proven refusal keeps its class over regex-bearing suffixes', () => {
    for (const [message, expected] of [
      ['review held: timed out 404', 'publish-held'],
      ['review void: 401 Bearer abc', 'publish-void'],
      ['review held: rate limit 429', 'publish-held'],
    ]) expect(cli.classifyErrorClass(notApplied(message))).toBe(expected);
  });

  it('a throwing getter yields no proof and never throws', () => {
    for (const key of ['notApplied', 'message']) {
      const error = { notApplied: true, message: held };
      Object.defineProperty(error, key, { get() { throw new Error('unreadable proof'); } });
      expect(() => cli.classifyErrorClass(error)).not.toThrow();
      expect(CLASSES).toContain(cli.classifyErrorClass(error));
      expect(cli.classifyErrorClass(error)).toBe('unknown');
    }
  });

  it('a secret-bearing refusal prints only its class', async () => {
    const logPath = join(isolated.root, 'debug.log');
    const uid = statSync(isolated.root).uid;
    const never = vi.fn(() => { throw new Error('unexpected IO'); });
    const declaration = op('publish-error-probe', {
      input: { actor: { type: 'string', required: false } },
      record: effect({ effects: () => [{ type: 'review.label-swap' }] }),
      after: effect({ effects: () => [{ type: 'fixture.write' }] }),
      unusedJudge: judge({ request: never }),
    });
    const registry = createRegistry(); registry.register(declaration);
    const stdout = [];
    const outSpy = vi.spyOn(process.stdout, 'write').mockImplementation(chunk => { stdout.push(String(chunk)); return true; });
    let out;
    try {
      out = await cli.runReviewLoopOnce({
        declaration, registry, argv: [`--cwd=${isolated.root}`, '--json'], store: createMemoryRunStore(),
        sinks: { 'review.label-swap': () => { throw notApplied('review held: Authorization: Bearer test-secret-xyz'); },
          'fixture.write': never },
        makeJudge: () => never, mintRunId: () => 'publish-secret-fixture', now: () => NOW, clock: () => Date.parse(NOW),
        appendLearning: never, fileItem: never, findFiledPrevention: never, findFiledRoundCards: never,
        findResumableRun: () => null, readResumePr: never, readAcceptancePr: never, cardReadable: never,
        acceptPolicy: { value: { unattendedAcceptRequiresCleanReferrals: true } },
        redTeamOnSkipSettings: () => ({ value: { ciHeldRecordRetryMax: 3 } }),
        advisorySettings: never, recordAdvisoryShadow: never, recordAdvisoryLoops: never, recordAdvisoryRating: never,
        diagnostics: { correlationId: () => 'fixture-correlation', log: (site, error) => cli.writeErrorDebugLog(site, error,
          { HOME: isolated.root, REVIEW_LOOP_CLI_DEBUG_LOG: logPath }, { getuid: () => uid, now: () => NOW }) },
      });
      // The executable prints these returned lines; also capture any direct writes from a sink.
      for (const line of out.lines) process.stdout.write(`${line}\n`);
    } finally { outSpy.mockRestore(); }
    expect(out.code).toBe(1);
    expect(JSON.parse(out.lines[0])).toMatchObject({ stopped: 'effect-halted', error: 'drive-run:publish-held',
      correlationId: 'fixture-correlation', debugLog: 'written' });
    expect(stdout.join('')).not.toContain('test-secret-xyz');
    expect(JSON.stringify(JSON.parse(out.lines[0]))).not.toContain('test-secret-xyz');
    expect(readFileSync(logPath, 'utf8')).toContain('test-secret-xyz');
    expect(readFileSync(logPath, 'utf8')).toContain('drive-run correlation-id=fixture-correlation');
    expect(statSync(logPath).mode & 0o777).toBe(0o600);
    expect(never).not.toHaveBeenCalled();
  });
});

describe('classifyErrorClass', () => {
  it('an error carrying a Bearer token prints only its error class', () => {
    const e = new Error('401 Unauthorized: Authorization: Bearer test-xyz-secret');
    const cls = cli.classifyErrorClass(e);
    expect(cls).toBe('auth');
    expect(cli.describeErrorClass('filing-failed', e, { log: () => {} })).toBe('filing-failed:auth');
    expect(cli.describeErrorClass('filing-failed', e, { log: () => {} })).not.toMatch(/test-xyz/);
  });

  it('maps each message shape to a class from the fixed list', () => {
    expect(cli.classifyErrorClass(new Error('connect ECONNREFUSED 1.2.3.4'))).toBe('network');
    expect(cli.classifyErrorClass(new Error('API rate limit exceeded (429)'))).toBe('rate-limit');
    expect(cli.classifyErrorClass(new Error('HTTP 404 Not Found'))).toBe('not-found');
    expect(cli.classifyErrorClass(new SyntaxError('Unexpected token < in JSON at position 0'))).toBe('parse');
  });

  it('the usage-limit sentence has its own class; a rate limit keeps its own', () => {
    const refusal = 'codex-judge-spawn: the juror failed: You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits or try again at Dec 26th, 2026 4:59 PM.';
    expect(cli.classifyErrorClass(new Error(refusal))).toBe('usage-limit');
    expect(cli.classifyErrorClass(new Error(refusal.replace('’', '\'')))).toBe('usage-limit');
    expect(cli.describeErrorClass('error-class', new Error(refusal), { log: () => {} })).toBe('error-class:usage-limit');
    expect(cli.classifyErrorClass(new Error('API rate limit exceeded (429)'))).toBe('rate-limit');
    for (const near of ['usage limit reached', 'you have hit a usage limit', 'monthly usage limit']) {
      expect(cli.classifyErrorClass(new Error(near))).toBe('unknown');
    }
    expect(cli.classifyErrorClass(refusal)).toBe('unknown');
    expect(cli.classifyErrorClass(notApplied(`review held: ${refusal}`))).toBe('publish-held');
  });

  it('an unknown error maps to class unknown', () => {
    expect(cli.classifyErrorClass(new Error('backlog write failed: disk full'))).toBe('unknown');
    expect(cli.classifyErrorClass(undefined)).toBe('unknown');
    expect(cli.classifyErrorClass('plain string with a secret')).toBe('unknown');
    for (const e of [new Error('x'), null, 42]) expect(CLASSES).toContain(cli.classifyErrorClass(e));
  });

  it('the full message goes only to the debug sink, never into the returned text', () => {
    const seen = [];
    const out = cli.describeErrorClass('error', new Error('boom Bearer abc123'), { log: (s, m) => seen.push([s, m]) });
    expect(out).toBe('error:auth');
    expect(seen).toHaveLength(1);
    expect(String(seen[0][1].message)).toMatch(/abc123/);
  });
});

describe('debug log fails closed', () => {
  it.each(['existing', 'missing'])('writes debug details to a safe %s destination with mode 0600', (initial) => {
    const dir = mkdtempSync(join(tmpdir(), 'rlc-dbg-safe-'));
    const path = join(dir, 'debug.log');
    if (initial === 'existing') writeFileSync(path, 'orig\n', { mode: 0o600 });
    const prev = process.env.REVIEW_LOOP_CLI_DEBUG_LOG;
    process.env.REVIEW_LOOP_CLI_DEBUG_LOG = path;
    try {
      expect(cli.describeErrorClass('filing-failed', new Error('Bearer safe-log-secret'))).toBe('filing-failed:auth');
      expect(readFileSync(path, 'utf8')).toContain('Bearer safe-log-secret');
      if (initial === 'existing') expect(readFileSync(path, 'utf8')).toMatch(/^orig\n/);
      expect(statSync(path).mode & 0o777).toBe(0o600);
    } finally {
      if (prev === undefined) delete process.env.REVIEW_LOOP_CLI_DEBUG_LOG;
      else process.env.REVIEW_LOOP_CLI_DEBUG_LOG = prev;
    }
  });

  it.each(['safe', 'missing'])('rejects an unsafe file substituted between lstat and open (%s path)', (initial) => {
    const dir = mkdtempSync(join(tmpdir(), 'rlc-dbg-race-'));
    const path = join(dir, 'debug.log');
    if (initial === 'safe') writeFileSync(path, 'safe', { mode: 0o600 });
    const replacement = join(dir, 'replacement.log');
    writeFileSync(replacement, 'orig', { mode: 0o644 });
    chmodSync(replacement, 0o644);
    const actualOpen = fs.openSync;
    let openedFd;
    const open = vi.fn((target, ...args) => {
      if (target === path) renameSync(replacement, path);
      const fd = actualOpen(target, ...args);
      if (target === path) openedFd = fd;
      return fd;
    });
    const close = vi.fn(fs.closeSync);
    const log = (site, error) => cli.writeErrorDebugLog(site, error, process.env,
      { openSync: open, fstatSync: fs.fstatSync, closeSync: close });
    const prev = process.env.REVIEW_LOOP_CLI_DEBUG_LOG;
    process.env.REVIEW_LOOP_CLI_DEBUG_LOG = path;
    try {
      expect(cli.describeErrorClass('filing-failed', new Error('Bearer race-secret'), { log })).toBe('filing-failed:auth');
      expect(open).toHaveBeenCalledWith(path, expect.any(Number), 0o600);
      expect(openedFd).toEqual(expect.any(Number));
      expect(close).toHaveBeenCalledWith(openedFd);
      expect(statSync(path).mode & 0o777).toBe(0o644);
      expect(readFileSync(path, 'utf8')).toBe('orig');
    } finally {
      if (prev === undefined) delete process.env.REVIEW_LOOP_CLI_DEBUG_LOG;
      else process.env.REVIEW_LOOP_CLI_DEBUG_LOG = prev;
    }
  });

  it.each(['non-regular', 'wrong-owner', 'stat-failure'])('rejects an opened debug destination with %s metadata', (kind) => {
    const dir = mkdtempSync(join(tmpdir(), 'rlc-dbg-fd-'));
    const path = join(dir, 'debug.log');
    writeFileSync(path, 'orig', { mode: 0o600 });
    const actualStat = fs.fstatSync;
    const stat = vi.fn((fd) => {
      if (kind === 'stat-failure') throw new Error('descriptor unavailable');
      const st = actualStat(fd);
      if (kind === 'non-regular') st.isFile = () => false;
      else st.uid = process.getuid() + 1;
      return st;
    });
    const close = vi.fn(fs.closeSync);
    const log = (site, error) => cli.writeErrorDebugLog(site, error, process.env,
      { openSync: fs.openSync, fstatSync: stat, closeSync: close });
    const prev = process.env.REVIEW_LOOP_CLI_DEBUG_LOG;
    process.env.REVIEW_LOOP_CLI_DEBUG_LOG = path;
    try {
      expect(cli.describeErrorClass('filing-failed', new Error('Bearer metadata-secret'), { log })).toBe('filing-failed:auth');
      expect(stat).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalledWith(stat.mock.calls[0][0]);
      expect(readFileSync(path, 'utf8')).toBe('orig');
    } finally {
      if (prev === undefined) delete process.env.REVIEW_LOOP_CLI_DEBUG_LOG;
      else process.env.REVIEW_LOOP_CLI_DEBUG_LOG = prev;
    }
  });

  it('never appends through a symlink or into a group/world-readable file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rlc-dbg-'));
    const target = join(dir, 'target.txt');
    writeFileSync(target, 'orig');
    const link = join(dir, 'link.log');
    symlinkSync(target, link);
    const open = join(dir, 'open.log');
    writeFileSync(open, 'orig', { mode: 0o644 });
    chmodSync(open, 0o644);
    for (const p of [link, open]) {
      const prev = process.env.REVIEW_LOOP_CLI_DEBUG_LOG;
      process.env.REVIEW_LOOP_CLI_DEBUG_LOG = p;
      try { cli.describeErrorClass('x', new Error('Bearer leak-me')); }
      finally { if (prev === undefined) delete process.env.REVIEW_LOOP_CLI_DEBUG_LOG; else process.env.REVIEW_LOOP_CLI_DEBUG_LOG = prev; }
    }
    expect(readFileSync(target, 'utf8')).toBe('orig');
    expect(readFileSync(open, 'utf8')).toBe('orig');
    expect(statSync(open).mode & 0o777).toBe(0o644);
  });
});

describe('every catch site in review-loop-cli maps to a class from the fixed list', () => {
  it('no output string interpolates an error message', () => {
    const offenders = SOURCE.split('\n')
      .map((line, i) => ({ line, n: i + 1 }))
      .filter(({ line }) => /\?\.message|\berror\.message|\be\.message|\berr\.message/.test(line))
      // the classifier itself is the only place allowed to read a message
      .filter(({ line }) => !/\/\/ error-class-allowed/.test(line));
    expect(offenders).toEqual([]);
  });
});
