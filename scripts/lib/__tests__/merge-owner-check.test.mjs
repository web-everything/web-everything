// @vitest-environment node
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os, { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  askMergeOwner, reportMissingMergeOwner, resolveMergeOwnerSettings, startMergeOwnerPass,
  MERGE_OWNER_TIMEOUT_MS, MERGE_OWNER_MAX_OUTPUT, MERGE_OWNER_HOST_FILE,
} from '../merge-owner-check.mjs';
import { enqueuePr, requestOperatorQueueEntry } from '../merge-queue-enqueue.mjs';
import { mergePr, MERGE_OWNER_CALL_LIMIT_MS } from '../pr-merge-gate.mjs';
import { enqueuePrestage } from '../drain-prestage.mjs';
import { keepAliveScript } from '../test-keepalive.mjs';

const HEAD = 'a'.repeat(40);
let dir;
const logs = () => { const lines = []; return { lines, log: { write: l => lines.push(l) } }; };

// The command answers with the next line of the answers file, so a test can change the answer between two requests.
// Each run also adds one byte to the runs file.
const SCRIPT = `
const fs = require('fs');
const [answers, runs] = process.argv.slice(2);
const n = fs.existsSync(runs) ? fs.statSync(runs).size : 0;
fs.appendFileSync(runs, 'x');
const list = JSON.parse(fs.readFileSync(answers, 'utf8'));
const a = list[Math.min(n, list.length - 1)];
if (a.hang) { ${keepAliveScript()} }
else { process.stdout.write(a.out ?? ''); process.stderr.write(a.err ?? ''); process.exitCode = a.code ?? 0; }
`;

let seq = 0;
function owner(answers, extra = {}) {
  const id = ++seq;
  const answersPath = join(dir, `answers-${id}.json`), runs = join(dir, `runs-${id}`);
  writeFileSync(answersPath, JSON.stringify(answers.map(a => typeof a === 'string' ? { out: a } : a)));
  return {
    env: { WE_MERGE_OWNER_COMMAND: JSON.stringify([process.execPath, join(dir, 'owner.cjs'), answersPath, runs]), ...extra },
    runs: () => { try { return readFileSync(runs, 'utf8').length; } catch { return 0; } },
  };
}

beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'merge-owner-')); writeFileSync(join(dir, 'owner.cjs'), SCRIPT); });
afterAll(() => rmSync(dir, { recursive: true, force: true }));
beforeEach(() => startMergeOwnerPass());

describe('the answer', () => {
  it.each(['drain\n', 'drain', 'drain\r\n'])('the exact own name %j lets the call go', out => {
    const { lines, log } = logs();
    expect(askMergeOwner({ env: owner([out]).env, log })).toEqual({ allowed: true, asked: true });
    expect(lines).toEqual([]);
  });

  it('another own name can be set', () => {
    expect(askMergeOwner({ env: owner(['me'], { WE_MERGE_OWNER_NAME: 'me' }).env }).allowed).toBe(true);
  });

  it.each([
    ['another name', 'other\n', /another name/],
    ['nobody', 'nobody\n', /answered nobody/],
    ['a near name', 'drain \n', /another name/],
    ['an empty answer', '', /no answer/],
    ['an empty line', '\n', /no answer/],
    ['two lines', 'drain\nother\n', /more than one line/],
    ['a second empty line', 'drain\n\n', /more than one line/],
    ['a non-zero exit', { out: 'drain\n', code: 1 }, /exited with 1/],
    ['too much output', 'drain'.repeat(400), /too much/],
  ])('%s holds', (_name, answer, reason) => {
    const { lines, log } = logs();
    const out = askMergeOwner({ env: owner([answer]).env, log });
    expect(out.allowed).toBe(false);
    expect(out.reason).toMatch(reason);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^merge held: /);
  });

  it('a missing program holds', () => {
    const out = askMergeOwner({ env: { WE_MERGE_OWNER_COMMAND: JSON.stringify([join(dir, 'no-such-program')]) }, log: logs().log });
    expect(out).toMatchObject({ allowed: false, reason: expect.stringMatching(/not found/) });
  });

  it('a command that hangs is stopped at the time limit and holds', () => {
    const started = Date.now();
    const out = askMergeOwner({ env: owner([{ hang: true }]).env, log: logs().log, timeoutMs: 300 });
    expect(out).toMatchObject({ allowed: false, reason: expect.stringMatching(/in time/) });
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('runs without a shell, with the stated limits', () => {
    const run = vi.fn(() => 'drain\n');
    askMergeOwner({ env: { WE_MERGE_OWNER_COMMAND: '["/x/tool","a b","; rm x"]' }, run });
    expect(run).toHaveBeenCalledWith('/x/tool',['a b', '; rm x'], expect.objectContaining({ timeout: MERGE_OWNER_TIMEOUT_MS, maxBuffer: MERGE_OWNER_MAX_OUTPUT }));
    expect(run.mock.calls[0][2].shell).toBeUndefined();
    expect([MERGE_OWNER_TIMEOUT_MS, MERGE_OWNER_MAX_OUTPUT]).toEqual([5000, 1024]);
  });

  it('the command gets PATH, HOME and TMPDIR only: a token does not arrive', () => {
    const seen = 'process.stdout.write(process.env.MADE_UP_TOKEN || process.env.WE_MERGE_OWNER_COMMAND ? "leaked" : "drain")';
    const env = { WE_MERGE_OWNER_COMMAND: JSON.stringify([process.execPath, '-e', seen]), MADE_UP_TOKEN: 'made up secret value', PATH: '/usr/bin', HOME: '/h', TMPDIR: '/t' };
    expect(askMergeOwner({ env, log: logs().log })).toEqual({ allowed: true, asked: true });
    const run = vi.fn(() => 'drain');
    askMergeOwner({ env, run });
    expect(run.mock.calls[0][2].env).toEqual({ PATH: '/usr/bin', HOME: '/h', TMPDIR: '/t' });
  });

  it('says a hold once per pass, and asks every time', () => {
    const o = owner(['other']), { lines, log } = logs();
    askMergeOwner({ env: o.env, log }); askMergeOwner({ env: o.env, log });
    expect([lines.length, o.runs()]).toEqual([1, 2]);
    startMergeOwnerPass();
    askMergeOwner({ env: o.env, log });
    expect(lines).toHaveLength(2);
  });

  it('report mode prints what it would have held and merges', () => {
    const { lines, log } = logs();
    expect(askMergeOwner({ env: owner(['other'], { WE_MERGE_OWNER_MODE: 'report' }).env, log }).allowed).toBe(true);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/would have held this merge.*merging anyway/);
  });
});

describe('the setting', () => {
  const hostFile = body => { const path = join(dir, `host-${++seq}.json`); writeFileSync(path, body); return path; };

  it('not set: no command is run', () => {
    const run = vi.fn(), { lines, log } = logs();
    expect(askMergeOwner({ env: {}, run, log })).toEqual({ allowed: true, asked: false });
    expect(run).not.toHaveBeenCalled();
    expect(lines).toEqual([]);
  });

  it('reads the host file; a variable wins over the same key', () => {
    const path = hostFile(JSON.stringify({ command: ['/x/tool'], ownName: 'me', mode: 'report' }));
    expect(resolveMergeOwnerSettings({ env: { WE_MERGE_OWNER_SETTINGS_FILE: path } }))
      .toMatchObject({ configured: true, command: ['/x/tool'], ownName: 'me', mode: 'report', broken: null });
    expect(resolveMergeOwnerSettings({ env: { WE_MERGE_OWNER_SETTINGS_FILE: path, WE_MERGE_OWNER_MODE: 'hold' } }).mode).toBe('hold');
  });

  it.each([
    ['a missing file', () => ({ WE_MERGE_OWNER_SETTINGS_FILE: join(dir, 'absent.json') })],
    ['a file that is not JSON', () => ({ WE_MERGE_OWNER_SETTINGS_FILE: hostFile('{') })],
    ['a file with a mistyped key', () => ({ WE_MERGE_OWNER_SETTINGS_FILE: hostFile('{"comand":["x"]}') })],
    ['a command that is not a list', () => ({ WE_MERGE_OWNER_COMMAND: 'tool --flag' })],
    ['an empty list', () => ({ WE_MERGE_OWNER_COMMAND: '[]' })],
    ['a mode without a command', () => ({ WE_MERGE_OWNER_MODE: 'hold' })],
    ['an unknown mode', () => ({ WE_MERGE_OWNER_COMMAND: '["/x/tool"]', WE_MERGE_OWNER_MODE: 'off' })],
    ['an empty object file', () => ({ WE_MERGE_OWNER_SETTINGS_FILE: hostFile('{}') })],
    ['a file with a comment only', () => ({ WE_MERGE_OWNER_SETTINGS_FILE: hostFile('{"$comment":"later"}') })],
    ['a file with required only', () => ({ WE_MERGE_OWNER_SETTINGS_FILE: hostFile('{"required":true}') })],
    ['required written as a string', () => ({ WE_MERGE_OWNER_SETTINGS_FILE: hostFile('{"command":["/x/tool"],"required":"true"}') })],
    ['a blank command variable', () => ({ WE_MERGE_OWNER_COMMAND: ' ' })],
    ['an empty command variable over a file command', () => ({ WE_MERGE_OWNER_COMMAND: '', WE_MERGE_OWNER_SETTINGS_FILE: hostFile('{"command":["/x/tool"]}') })],
    ['a blank settings-file variable', () => ({ WE_MERGE_OWNER_SETTINGS_FILE: '' })],
    ['a blank settings-file variable beside a command', () => ({ WE_MERGE_OWNER_SETTINGS_FILE: '  ', WE_MERGE_OWNER_COMMAND: '["/x/tool"]' })],
    ['a blank name variable', () => ({ WE_MERGE_OWNER_COMMAND: '["/x/tool"]', WE_MERGE_OWNER_NAME: ' ' })],
    ['an empty mode variable', () => ({ WE_MERGE_OWNER_COMMAND: '["/x/tool"]', WE_MERGE_OWNER_MODE: '' })],
    ['a blank repository variable', () => ({ WE_MERGE_OWNER_COMMAND: '["/x/tool"]', WE_MERGE_OWNER_REPOS: '' })],
    ['the own name nobody', () => ({ WE_MERGE_OWNER_COMMAND: '["/x/tool"]', WE_MERGE_OWNER_NAME: 'Nobody' })],
    ['a bare program name', () => ({ WE_MERGE_OWNER_COMMAND: '["tool-on-path"]' })],
    ['a relative program path', () => ({ WE_MERGE_OWNER_COMMAND: '["./owner"]' })],
    ...['ture', 'TRUE', 'yes', '', ' '].map(value => [`the required variable written ${JSON.stringify(value)}`, () => ({ WE_MERGE_OWNER_COMMAND: '["/x/tool"]', WE_MERGE_OWNER_REQUIRED: value })]),
    ['an unusable required variable and nothing else', () => ({ WE_MERGE_OWNER_REQUIRED: 'ture' })],
  ])('%s holds', (_name, env) => {
    const run = vi.fn(() => 'drain');
    expect(askMergeOwner({ env: env(), run, log: logs().log }).allowed).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it('an unreadable setting does not hold when the mode can be told to be report', () => {
    const env = { WE_MERGE_OWNER_SETTINGS_FILE: join(dir, 'absent.json'), WE_MERGE_OWNER_MODE: 'report' };
    expect(askMergeOwner({ env, log: logs().log }).allowed).toBe(true);
  });

  // One row per key: the variable wins over the file, an explicit false too.
  it.each([
    ['command', ['/x/file'], 'WE_MERGE_OWNER_COMMAND', '["/x/env"]', { command: ['/x/env'] }],
    ['ownName', 'file', 'WE_MERGE_OWNER_NAME', 'env', { ownName: 'env' }],
    ['mode', 'report', 'WE_MERGE_OWNER_MODE', 'hold', { mode: 'hold' }],
    ['repos', ['a/file'], 'WE_MERGE_OWNER_REPOS', '["a/env"]', { repos: ['a/env'] }],
    ['required', true, 'WE_MERGE_OWNER_REQUIRED', 'false', { required: false }],
    ['required', true, 'WE_MERGE_OWNER_REQUIRED', '0', { required: false }],
    ['required', false, 'WE_MERGE_OWNER_REQUIRED', 'true', { required: true }],
  ])('the variable for %s wins over the file\'s %j', (key, inFile, variable, value, expected) => {
    const path = hostFile(JSON.stringify({ command: ['/x/tool'], [key]: inFile }));
    expect(resolveMergeOwnerSettings({ env: { WE_MERGE_OWNER_SETTINGS_FILE: path, [variable]: value } })).toMatchObject(expected);
  });

  it('a usable required variable stands in for an unusable file key', () => {
    const path = hostFile('{"command":["/x/tool"],"required":"yes"}');
    expect(resolveMergeOwnerSettings({ env: { WE_MERGE_OWNER_SETTINGS_FILE: path, WE_MERGE_OWNER_REQUIRED: 'false' } })).toMatchObject({ broken: null, required: false });
  });

  describe('the file at the fixed place', () => {
    const place = () => join(os.userInfo().homedir, MERGE_OWNER_HOST_FILE);
    const put = body => { mkdirSync(dirname(place()), { recursive: true }); writeFileSync(place(), body); };
    afterEach(() => rmSync(place(), { force: true }));
    const ask = env => { const run = vi.fn(() => 'other'); return { out: askMergeOwner({ env, run, log: logs().log }), asked: run.mock.calls.length }; };

    it('is found without any variable, whatever HOME says', () => {
      put('{"command":["/x/tool"]}');
      expect(ask({ HOME: '/nowhere' })).toMatchObject({ out: { allowed: false }, asked: 1 });
    });

    it('that is not there leaves the check not set', () => {
      expect(ask({})).toEqual({ out: { allowed: true, asked: false }, asked: 0 });
    });

    it.each(['{', '{}', '[]'])('holding %j holds', body => {
      put(body);
      expect(ask({})).toMatchObject({ out: { allowed: false }, asked: 0 });
    });

    it('gives way to a named file', () => {
      put('{');
      expect(ask({ WE_MERGE_OWNER_SETTINGS_FILE: hostFile('{"command":["/x/tool"],"mode":"report"}') })).toMatchObject({ out: { allowed: true }, asked: 1 });
    });
  });

  it('a failure nobody foresaw holds', () => {
    const env = { WE_MERGE_OWNER_COMMAND: '["/x/tool"]' };
    Object.defineProperty(env, 'WE_MERGE_OWNER_NAME', { get() { throw new Error('made up'); } });
    expect(askMergeOwner({ env, run: vi.fn(() => 'drain'), log: logs().log })).toMatchObject({ allowed: false, reason: 'the merge owner check failed' });
  });

  describe('a log that cannot be written never changes the answer', () => {
    const log = { write: () => { throw new Error('made up'); } };

    it('held stays held, report and operator stay allowed', () => {
      const env = { WE_MERGE_OWNER_COMMAND: '["/x/tool"]' }, run = () => 'other';
      expect(askMergeOwner({ env, run, log }).allowed).toBe(false);
      startMergeOwnerPass();
      expect(askMergeOwner({ env: { ...env, WE_MERGE_OWNER_MODE: 'report' }, run, log }).allowed).toBe(true);
      startMergeOwnerPass();
      expect(askMergeOwner({ env, run, log, operator: true }).allowed).toBe(true);
    });

    it('required and not set stays allowed', async () => {
      vi.resetModules(); // the missing-setting line is said once per process: take a fresh one
      const fresh = await import('../merge-owner-check.mjs');
      expect(fresh.askMergeOwner({ env: { WE_MERGE_OWNER_REQUIRED: '1' }, log })).toEqual({ allowed: true, asked: false });
    });
  });

  it('required on this host and not set: reported loudly once, not held', () => {
    const { lines, log } = logs();
    const env = { WE_MERGE_OWNER_REQUIRED: '1' };
    expect(reportMissingMergeOwner({ env, log })).toBe(true);
    expect(askMergeOwner({ env, log })).toEqual({ allowed: true, asked: false });
    expect(reportMissingMergeOwner({ env, log })).toBe(false);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/NOT SET/);
  });
});

describe('per repository', () => {
  const env = repos => ({ WE_MERGE_OWNER_COMMAND: '["/x/tool"]', WE_MERGE_OWNER_REPOS: repos });
  const ask = (e, repo) => { const run = vi.fn(() => 'other'); return { out: askMergeOwner({ env: e, repo, run, log: logs().log }), asked: run.mock.calls.length }; };

  it('a repository that is not named is not asked; a named one is, case ignored', () => {
    expect(ask(env('["Own/Named"]'), 'own/else')).toEqual({ out: { allowed: true, asked: false }, asked: 0 });
    expect(ask(env('["Own/Named"]'), 'OWN/named')).toMatchObject({ out: { allowed: false }, asked: 1 });
  });

  it.each([undefined, null, 'bare-name'])('an unknown repository (%s) is asked', repo => {
    expect(ask(env('["own/named"]'), repo)).toMatchObject({ out: { allowed: false }, asked: 1 });
  });

  it('no list: every repository is asked', () => {
    expect(ask({ WE_MERGE_OWNER_COMMAND: '["/x/tool"]' }, 'own/else')).toMatchObject({ asked: 1 });
  });

  it.each(['[]', '["name-only"]', '"own/named"', '[1]', 'own/named'])('a list that is %s holds', repos => {
    expect(ask(env(repos), 'own/else')).toMatchObject({ out: { allowed: false, reason: expect.stringMatching(/repository list/) }, asked: 0 });
  });

  it('a former name of a repository still covers it, on either side', () => {
    expect(ask(env('["chalbert/web-everything"]'), 'web-everything/web-everything')).toMatchObject({ out: { allowed: false }, asked: 1 });
    expect(ask(env('["web-everything/web-everything"]'), 'chalbert/web-everything')).toMatchObject({ out: { allowed: false }, asked: 1 });
  });

  it('a listed name this service does not know is reported once', async () => {
    vi.resetModules();
    const fresh = await import('../merge-owner-check.mjs');
    const { lines, log } = logs();
    const env = { WE_MERGE_OWNER_COMMAND: '["/x/tool"]', WE_MERGE_OWNER_REPOS: '["web-everything/web-everything.git"]' };
    fresh.askMergeOwner({ env, repo: 'web-everything/web-everything', log, run: () => 'other' });
    fresh.askMergeOwner({ env, repo: 'web-everything/web-everything', log, run: () => 'other' });
    expect(lines).toEqual([expect.stringMatching(/does not know/)]);
  });

  it('report mode writes one line per request, with repository and number', () => {
    const { lines, log } = logs();
    const e = { WE_MERGE_OWNER_COMMAND: '["/x/tool"]', WE_MERGE_OWNER_MODE: 'report' }, run = () => 'nobody';
    for (const num of [7, 8, 7]) askMergeOwner({ env: e, repo: 'o/r', num, log, run });
    expect(lines).toEqual([7, 8].map(n => expect.stringMatching(new RegExp(`would have held this merge \\(o/r#${n}\\) because .* answered nobody`))));
  });

  it('the file key is read', () => {
    const path = join(dir, 'repos.json');
    writeFileSync(path, JSON.stringify({ command: ['/x/tool'], repos: ['own/named'] }));
    expect(ask({ WE_MERGE_OWNER_SETTINGS_FILE: path }, 'own/else')).toMatchObject({ asked: 0 });
  });

  it('every merge call passes its repository', () => {
    const o = owner(['other'], { WE_MERGE_OWNER_REPOS: '["own/named"]' }), exec = vi.fn(), f = forge();
    mergePr({ pr: 1, repo: 'own/else', caller: 'drain', exec, env: o.env, log: logs().log });
    mergePr({ pr: 2, ownerRepo: 'own/else', caller: 'drain', exec, env: o.env, log: logs().log });
    expect(f.enqueue({ env: o.env })).toMatchObject({ ok: true }); // repo o/r is not named
    expect(() => mergePr({ pr: 3, ownerRepo: 'own/named', caller: 'drain', exec, env: o.env, log: logs().log })).toThrow(/merge held/);
    expect([exec.mock.calls.length, f.sent, o.runs()]).toEqual([2, ['arrival'], 1]);
  });
});

describe('printed lines carry none of the command, its output or the file', () => {
  const SECRETS = ['made up secret value', 'lowercase_token_abc123', 'first-line-secret', 'cut-sho'];
  const leaked = lines => SECRETS.filter(s => lines.join('').includes(s));

  it.each(['hold', 'report'])('mode %s: output, stderr, arguments and the own name', mode => {
    const { lines, log } = logs();
    for (const answer of [`TOKEN="made up secret value"\n`, 'lowercase_token_abc123', 'first-line-secret\nsecond\n',
      { out: 'made up secret value', err: 'lowercase_token_abc123', code: 3 }, 'cut-sho'.repeat(400)]) {
      startMergeOwnerPass();
      const o = owner([answer], { WE_MERGE_OWNER_MODE: mode, WE_MERGE_OWNER_NAME: 'made up secret value' });
      askMergeOwner({ env: o.env, log });
    }
    startMergeOwnerPass();
    askMergeOwner({ env: { WE_MERGE_OWNER_COMMAND: JSON.stringify([join(dir, 'first-line-secret'), 'lowercase_token_abc123']), WE_MERGE_OWNER_MODE: mode }, log });
    expect(lines.length).toBeGreaterThan(5);
    expect(leaked(lines)).toEqual([]);
  });

  it('a setting that cannot be parsed', () => {
    const { lines, log } = logs();
    const path = join(dir, 'leaky.json');
    writeFileSync(path, '{"command":["/x/tool","made up secret value\nfirst-line-secret"], lowercase_token_abc123 cut-sho');
    askMergeOwner({ env: { WE_MERGE_OWNER_SETTINGS_FILE: path }, log });
    askMergeOwner({ env: { WE_MERGE_OWNER_COMMAND: 'lowercase_token_abc123 "made up secret value' }, log });
    expect(lines.length).toBeGreaterThan(0);
    expect(leaked(lines)).toEqual([]);
  });
});

// A forge and checkout that only exist here. `sent` lists the queue mutations that went out.
function forge({ refuseJump = false } = {}) {
  const sent = [];
  const exec = (cmd, args) => {
    if (cmd === 'git') return args[0] === 'diff' ? 'a.txt\0' : '';
    if (args[0] === 'pr') return JSON.stringify({ id: 'PR_1', headRefOid: HEAD, baseRefName: 'main' });
    if (args.some(a => a.includes('isInMergeQueue'))) {
      return JSON.stringify({ data: { repository: { pullRequest: { isInMergeQueue: sent.includes('arrival') || sent.filter(s => s === 'jump').length > 0 && !refuseJump, headRefOid: HEAD } } } });
    }
    const jump = args.some(a => a.includes('jump:true'));
    sent.push(jump ? 'jump' : 'arrival');
    return JSON.stringify(jump && refuseJump ? { errors: [{ message: 'no jump' }] }
      : { data: { enqueuePullRequest: { mergeQueueEntry: { id: 'E', position: 1 } } } });
  };
  const enqueue = extra => enqueuePr({ repo: 'o/r', num: 7, headSha: HEAD, cwd: '/fixture', exec, log: logs().log, ...extra });
  return { exec, sent, enqueue };
}

describe('every merge call asks first', () => {
  it('enqueue: the answer changes between two requests of one round', () => {
    const o = owner(['drain', 'other']), first = forge(), second = forge();
    expect(first.enqueue({ env: o.env })).toMatchObject({ ok: true });
    expect(second.enqueue({ env: o.env })).toMatchObject({ ok: false, held: true, mergeOwnerHeld: true, reason: 'merge-owner' });
    expect([first.sent, second.sent, o.runs()]).toEqual([['arrival'], [], 2]);
  });

  it('merge: the answer changes between two requests of one round', () => {
    const o = owner(['drain', 'other']), exec = vi.fn();
    mergePr({ pr: 1, caller: 'drain', exec, env: o.env, log: logs().log });
    expect(() => mergePr({ pr: 2, caller: 'drain', exec, env: o.env, log: logs().log }))
      .toThrow(expect.objectContaining({ mergeOwnerHeld: true }));
    expect(exec).toHaveBeenCalledTimes(1);
    expect(o.runs()).toBe(2);
  });

  it('the second try after a refused jump asks again', () => {
    const o = owner(['drain', 'other']), f = forge({ refuseJump: true });
    const out = f.enqueue({ env: o.env, jump: true, sameHeadAdmission: () => ({ hold: false }) });
    expect(out).toMatchObject({ ok: false, mergeOwnerHeld: true });
    expect([f.sent, o.runs()]).toEqual([['jump'], 2]);
  });

  it('an already-queued request needs no question', () => {
    const o = owner(['other']), f = forge();
    f.sent.push('arrival');
    expect(f.enqueue({ env: o.env })).toMatchObject({ ok: true, already: true });
    expect(o.runs()).toBe(0);
  });

  it('report mode sends the call; not set runs no command', () => {
    const o = owner(['other'], { WE_MERGE_OWNER_MODE: 'report' }), reported = forge(), unset = forge();
    expect(reported.enqueue({ env: o.env })).toMatchObject({ ok: true });
    expect(unset.enqueue({ env: {} })).toMatchObject({ ok: true });
    expect([reported.sent, unset.sent, o.runs()]).toEqual([['arrival'], ['arrival'], 1]);
  });

  const GOES_ON = 'another service may merge now; this is the operator\'s own command, so it goes on\n';

  it('the operator enqueue transport asks, says so and goes on, in hold mode too', () => {
    const o = owner(['other']), exec = vi.fn(() => '{}'), { lines, log } = logs();
    requestOperatorQueueEntry({ repo: 'o/r', nodeId: 'PR_1', headSha: HEAD, bin: 'gh', env: { GH_TOKEN: 'x' }, exec, ownerEnv: o.env, log });
    expect([exec.mock.calls.length, o.runs(), lines]).toEqual([1, 1, [GOES_ON]]);
  });

  it('an operator direct merge goes on when another owner is named', () => {
    const o = owner(['other'], { WE_MERGE_BREAK_GLASS: '1' }), exec = vi.fn(), { lines, log } = logs();
    mergePr({ pr: 1, repo: 'o/r', caller: 'by-hand', exec, env: o.env, log });
    expect([exec.mock.calls.length, o.runs(), lines.at(-1)]).toEqual([1, 1, GOES_ON]);
  });

  it('a direct merge the command was asked about has a time limit; the others are as before', () => {
    const limits = (env, caller = 'drain') => { const exec = vi.fn(); mergePr({ pr: 1, repo: 'o/r', caller, exec, env, log: logs().log }); const { timeout, killSignal } = exec.mock.calls[0][2]; return [timeout, killSignal]; };
    expect(MERGE_OWNER_CALL_LIMIT_MS).toBe(30_000);
    expect(limits(owner(['drain']).env)).toEqual([30_000, 'SIGKILL']);
    expect(limits({})).toEqual([undefined, undefined]);
    expect(limits(owner(['other'], { WE_MERGE_BREAK_GLASS: '1' }).env, 'by-hand')).toEqual([undefined, undefined]);
  });

  it('the drain\'s own direct merge is held with the override variable set too', () => {
    const o = owner(['other'], { WE_MERGE_BREAK_GLASS: '1' }), exec = vi.fn();
    expect(() => mergePr({ pr: 1, repo: 'o/r', caller: 'drain', exec, env: o.env, log: logs().log })).toThrow(/merge held/);
    expect(exec).not.toHaveBeenCalled();
  });

  it('the shared enqueue path goes on for the operator, on both tries', () => {
    const o = owner(['other']), f = forge({ refuseJump: true }), { lines, log } = logs();
    expect(f.enqueue({ env: o.env, operator: true, jump: true, sameHeadAdmission: () => ({ hold: false }), log })).toMatchObject({ ok: true });
    expect([f.sent, o.runs(), lines]).toEqual([['jump', 'arrival'], 2, [GOES_ON]]);
  });

  it('the prepared shortcut stops before its pre-landing writes and keeps its entry', async () => {
    const beforeEnqueue = vi.fn(), enqueue = vi.fn(), drop = vi.fn();
    const entry = { eligible: true, headSha: HEAD, labels: JSON.stringify(['ready-to-merge']), body: 'b', baseRefName: 'main', candidate: { num: 1 }, requiredChecks: ['test'] };
    const out = await enqueuePrestage({ cache: { get: () => entry, drop }, repo: 'o/r', num: 1,
      settings: { value: { prestageWhileCiRuns: true, prestageTtlMin: 30 } },
      readPr: async () => ({ headRefOid: HEAD, state: 'OPEN', labels: ['ready-to-merge'], body: 'b', baseRefName: 'main', mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN',
        statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' }], rowsComplete: true, rowsHead: HEAD }),
      mayMerge: () => false, beforeEnqueue, enqueue, withLock: async fn => ({ result: fn() }), fixClaimHeld: () => false, recordLanded: vi.fn(), blockOnCodeQL: false });
    expect(out).toMatchObject({ enqueued: false, kind: 'merge-owner' });
    expect([beforeEnqueue.mock.calls.length, enqueue.mock.calls.length, drop.mock.calls.length]).toEqual([0, 0, 0]);
  });
});

// The merge pass itself is one large function, so its handling of "not our turn" is pinned by source order.
describe('the merge pass ends its merge steps cleanly', () => {
  const source = readFileSync(new URL('../../merge-ai-prs.mjs', import.meta.url), 'utf8');
  const at = text => { const i = source.indexOf(text); expect(i, text).toBeGreaterThan(-1); return i; };

  it('asks before the pre-landing comments, and records no failure or outcome for a refusal', () => {
    expect(at('if (!askMergeOwner({ env, repo: c.repo ?? localSlug, num: c.num }).allowed) { mergeOwnerRefused.add(ownerKey(c));')).toBeLessThan(at('const preread = fetchPrComments(c.repo, c.num);'));
    expect(at("if (landLock.result?.kind === 'merge-owner')")).toBeLessThan(at('if (landLock.result?.enqueued === false) {'));
    at('if (e.mergeOwnerHeld) { mergeOwnerRefused.add(ownerKey(c));');
    at('if (mergeOwnerRefused.has(ownerKey(c)) || heldThisIteration.has(candKey(c))) continue;');
    expect(source).not.toContain('if (mergeOwnerRefused) break;');
    at("if (fast.kind !== 'merge-owner') recordEnqueue(");
    at('mayMerge: () => askMergeOwner({ env, repo: localSlug, num: Number(onlyPr) }).allowed,');
    // Every question of the pass names its request, so report mode can be counted.
    expect(source.match(/askMergeOwner\(\{[^}]*\}/g).filter(call => !/\bnum\b/.test(call))).toEqual([]);
    at('startMergeOwnerPass();');
  });
});

// A new place that merges or enqueues must go through a function that asks. This finds the ways to say it.
describe('no merge or enqueue is sent without asking', () => {
  const root = new URL('../../../', import.meta.url);
  // Scripts and workflow files under the given folders, comments taken out.
  const read = (base, folders) => {
    const found = [];
    const walk = (url) => {
      for (const e of readdirSync(url, { withFileTypes: true })) {
        if (['node_modules', '__tests__', '.git'].includes(e.name)) continue;
        const next = new URL(e.name + (e.isDirectory() ? '/' : ''), url);
        if (e.isDirectory()) walk(next);
        else if (/\.(?:mjs|js|cjs|ts|mts|sh|py|yml|yaml)$/.test(e.name) && !/\.test\./.test(e.name)) {
          const comments = /\.(?:sh|py|yml|yaml)$/.test(e.name) ? /^\s*#.*$/gm : /\/\*[\s\S]*?\*\/|(?<![:'"`\\])\/\/[^\n]*/g;
          found.push([next.pathname.slice(base.pathname.length), readFileSync(next, 'utf8').replace(comments, '')]);
        }
      }
    };
    for (const folder of folders) walk(new URL(folder, base));
    return found;
  };
  const sources = read(root, ['scripts/', 'skills-src/', '.github/workflows/']);
  const files = (re, list = sources) => list.filter(([, text]) => re.test(text)).map(([path]) => path).sort();

  // The fake forge of the simulations answers these calls; it sends nothing.
  const real = list => list.filter(path => !path.startsWith('scripts/conveyor/soak/'));

  // The command line as one string: exec, execSync, a spawned shell, a script or a workflow step.
  const SHELL_MERGE = /\bgh(?:\s+(?:-R|--repo)(?:\s+|=)[^\s'"`]+)?\s+pr\s+merge\b/;
  // Plain text that only names the command. Exact phrases, so a real call in the same file is still found.
  const MESSAGE_TEXT = ['Bash(gh pr merge:*)'];
  const withoutMessages = list => list.map(([path, text]) => [path, MESSAGE_TEXT.reduce((left, phrase) => left.split(phrase).join(''), text)]);

  it('the command is not written out as a shell line anywhere', () => {
    expect(real(files(SHELL_MERGE, withoutMessages(sources)))).toEqual([]);
  });

  it('the scan sees a shell line in every kind of file', () => {
    const planted = {
      'exec.mjs': 'exec(\'gh pr merge 1 --merge\');',
      'exec-sync.mjs': 'execSync(`gh pr merge ${n} --merge`);',
      'shell.js': 'spawnSync("sh", ["-c", "gh -R o/r pr merge 1"]);',
      'typed.mts': 'execSync(`gh --repo ${repo} pr merge 1`);',
      'run.sh': 'gh pr merge "$1" --merge\n',
      'run.py': 'subprocess.run("gh pr merge 1", shell=True)\n',
      'flow.yml': 'steps:\n  - run: gh pr merge 1\n',
    };
    const at = join(dir, 'planted');
    mkdirSync(at);
    for (const [name, body] of Object.entries(planted)) writeFileSync(join(at, name), body);
    expect(files(SHELL_MERGE, read(pathToFileURL(`${dir}/`), ['planted/'])).map(p => p.slice('planted/'.length))).toEqual(Object.keys(planted).sort());
  });

  it('the enqueue mutation and the merge argv have one home each', () => {
    expect(real(files(/enqueuePullRequest\s*\(|ENQUEUE_MUTATION|buildEnqueueArgs/))).toEqual(['scripts/lib/merge-queue-enqueue.mjs']);
    // forge-land-provider only BUILDS the argv; pr-land re-exports it and nobody runs it.
    expect(real(files(/['"`]pr['"`]\s*,\s*['"`]merge['"`]/))).toEqual(['scripts/lib/forge-land-provider.mjs', 'scripts/lib/pr-merge-gate.mjs']);
    expect(real(files(/\bbuildMergeArgs\b/))).toEqual(['scripts/lib/forge-land-provider.mjs', 'scripts/pr-land.mjs']);
    expect(sources.find(([p]) => p === 'scripts/pr-land.mjs')[1].match(/\bbuildMergeArgs\b/g)).toHaveLength(1);
    expect(real(files(/\bbuildGateMergeArgs\b/))).toEqual(['scripts/lib/pr-merge-gate.mjs']);
  });

  it('no other way to merge is used', () => {
    expect(real(files(/mergePullRequest\s*\(|enablePullRequestAutoMerge|mergeBranch\s*\(|pulls\/[^'"`\s]*\/merge\b(?!-)|repos\/[^'"`\s]*\/merges\b/))).toEqual([]);
  });

  it('each home asks directly before it sends', () => {
    const text = path => sources.find(([p]) => p === path)[1];
    const queue = text('scripts/lib/merge-queue-enqueue.mjs');
    expect(queue.match(/buildEnqueueArgs\(\{/g)).toHaveLength(3); // the declaration and the two senders
    expect(queue).toMatch(/askMergeOwner\(\{ repo, operator: true, env: ownerEnv, log \}\);\s*return JSON\.parse\(String\(exec\(bin, buildEnqueueArgs/);
    expect(text('scripts/pr-land.mjs')).toMatch(/assertMayMerge\(\{ caller: 'pr-land'[^\n]*\n\s*askMergeOwner\(\{ operator: true \}\);/);
    expect(queue).toMatch(/const send = jump => \{\s*const owner = askMergeOwner\(\{ repo, num, operator, env, log \}\);\s*if \(!owner\.allowed\) return [^\n]*\s*try \{\s*const out = JSON\.parse\(exec\('gh', buildEnqueueArgs/);
    expect(text('scripts/lib/pr-merge-gate.mjs')).toMatch(/askMergeOwner\(\{ env, log, repo: ownerRepo \?\? repo, num: pr, operator: breakGlass \}\);\s*if \(!owner\.allowed\) throw [^\n]*\s*const limit = [^\n]*\s*return exec\('gh', buildGateMergeArgs/);
  });
});
