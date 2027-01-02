// @vitest-environment node
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os, { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  askMergeOwner, reportMissingMergeOwner, resolveMergeOwnerSettings, startMergeOwnerPass,
  execMergeCall, MERGE_OWNER_TIMEOUT_MS, MERGE_OWNER_MAX_OUTPUT, MERGE_OWNER_HOST_FILE,
} from '../merge-owner-check.mjs';
import { enqueuePr, requestOperatorQueueEntry } from '../merge-queue-enqueue.mjs';
import { mergePr, MERGE_OWNER_CALL_LIMIT_MS } from '../pr-merge-gate.mjs';
import { enqueuePrestage } from '../drain-prestage.mjs';
import { keepAliveScript } from '../test-keepalive.mjs';
import { matchesSome } from '../audit-path.mjs';
import { GUARD_FLOOR } from '../protected-path-floor.mjs';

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

  it.each([undefined, 'ENOENT'])('holds when the account home lookup fails (%s), without throwing', code => {
    const lookup = vi.spyOn(os, 'userInfo').mockImplementation(() => {
      throw Object.assign(new Error('account lookup failed'), { code });
    });
    try {
      const run = vi.fn(), readFile = vi.fn();
      expect(resolveMergeOwnerSettings({ env: {}, readFile })).toMatchObject({
        configured: true, broken: 'the setting file cannot be read',
      });
      expect(askMergeOwner({ env: {}, run, readFile, log: logs().log })).toMatchObject({
        allowed: false, reason: 'the setting file cannot be read',
      });
      expect(run).not.toHaveBeenCalled();
      expect(readFile).not.toHaveBeenCalled();
      expect(reportMissingMergeOwner({ env: {}, readFile, log: logs().log })).toBe(false);
      expect(resolveMergeOwnerSettings({
        env: { WE_MERGE_OWNER_SETTINGS_FILE: '/invented/settings.json' },
        readFile: () => '{"command":["/x/tool"]}',
      })).toMatchObject({ configured: true, broken: null, command: ['/x/tool'] });
    } finally { lookup.mockRestore(); }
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
    // These tests write and delete the file at the fixed place, so they bring their own invented account home inside
    // their temp folder, whatever the suite's setup does, and stop before a write or delete anywhere else.
    const realUserInfo = os.userInfo;
    const account = home => vi.spyOn(os, 'userInfo').mockImplementation(() => ({ ...realUserInfo.call(os), homedir: home }));
    const place = () => join(os.userInfo().homedir, MERGE_OWNER_HOST_FILE);
    const own = () => {
      const path = place();
      if (!path.startsWith(`${dir}${sep}`)) throw new Error('the fixed-place tests would touch a file outside their temp folder');
      return path;
    };
    const put = body => { const path = own(); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, body); };
    const drop = () => rmSync(own(), { force: true });
    beforeEach(() => { account(join(dir, 'own-home')); });
    afterEach(() => { try { drop(); } finally { vi.restoreAllMocks(); } });
    const ask = env => { const run = vi.fn(() => 'other'); return { out: askMergeOwner({ env, run, log: logs().log }), asked: run.mock.calls.length }; };

    it('fixed-location tests preserve existing account settings', () => {
      // An invented account that already has its settings, standing for the one the tests start in.
      const theirs = join(dir, 'their-home', MERGE_OWNER_HOST_FILE), kept = '{"command":["/x/theirs"]}';
      mkdirSync(dirname(theirs), { recursive: true });
      writeFileSync(theirs, kept);
      account(join(dir, 'own-home'));
      put('{"command":["/x/tool"]}');
      drop();
      expect(readFileSync(theirs, 'utf8')).toBe(kept);
      account('/nowhere/outside');
      expect(() => put('{}')).toThrow(/outside their temp folder/);
      expect(drop).toThrow(/outside their temp folder/);
      account(join(dir, 'own-home'));
    });

    it.each(['EACCES', 'EISDIR', 'EIO'])('that fails to read with %s holds, with no variable set and no command run', code => {
      const run = vi.fn(() => 'drain'), readFile = vi.fn(() => { throw Object.assign(new Error('made up'), { code }); });
      expect(askMergeOwner({ env: {}, run, readFile, log: logs().log })).toMatchObject({ allowed: false, reason: 'the setting file cannot be read' });
      expect([readFile.mock.calls[0][0], run.mock.calls.length]).toEqual([place(), 0]);
    });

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

    it('that is a link without its target holds', () => {
      const path = own();
      mkdirSync(dirname(path), { recursive: true });
      symlinkSync(join(dir, 'no-such-target.json'), path);
      expect(ask({})).toEqual({ out: expect.objectContaining({ allowed: false, reason: 'the setting file cannot be read' }), asked: 0 });
    });

    it('that is a link to a usable setting is read', () => {
      const path = own();
      mkdirSync(dirname(path), { recursive: true });
      symlinkSync(hostFile('{"command":["/x/tool"]}'), path);
      expect(ask({})).toMatchObject({ out: { allowed: false }, asked: 1 });
    });

    it.each(['.claude', '.claude/conveyor'])('whose folder %s is a link without its target holds', folder => {
      const home = join(dir, `linked-home-${++seq}`), link = join(home, folder);
      mkdirSync(dirname(link), { recursive: true });
      symlinkSync(join(dir, `absent-folder-${seq}`), link);
      account(home);
      try {
        expect(ask({})).toMatchObject({ out: { allowed: false, reason: 'the setting file cannot be read' }, asked: 0 });
      } finally { account(join(dir, 'own-home')); }
    });

    it.each(['.claude', '.claude/conveyor'])('whose folder %s is a usable link without a setting stays unset', folder => {
      const home = join(dir, `linked-home-${++seq}`), link = join(home, folder), target = join(dir, `folder-target-${seq}`);
      mkdirSync(dirname(link), { recursive: true });
      mkdirSync(target);
      symlinkSync(target, link);
      account(home);
      try {
        expect(ask({})).toEqual({ out: { allowed: true, asked: false }, asked: 0 });
      } finally { account(join(dir, 'own-home')); }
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

// The environment of a service a test starts: invented tools only, and still the test run's empty account home.
const serviceEnv = bin => ({ PATH: bin, HOME: bin, NODE_OPTIONS: process.env.NODE_OPTIONS, TEST_ACCOUNT_HOME: process.env.TEST_ACCOUNT_HOME });

describe('a process a test starts', () => {
  it('with invented tools as its PATH still reads the test run\'s account home', () => {
    const code = "import os from 'node:os'; process.stdout.write(os.userInfo().homedir);";
    expect(execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', env: serviceEnv(dir) })).toBe(os.userInfo().homedir);
  });

  it('reads an empty account home, never the host\'s: no setting file there, so no command', () => {
    const code = `import os from 'node:os'; import { askMergeOwner } from ${JSON.stringify(new URL('../merge-owner-check.mjs', import.meta.url).href)};
      process.stdout.write(JSON.stringify([os.userInfo().homedir, askMergeOwner({ env: {} }).asked]));`;
    const [home, asked] = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' }));
    expect(home).toBe(os.userInfo().homedir);
    expect(home.startsWith(tmpdir())).toBe(true);
    expect(asked).toBe(false);
  });
});

describe('per repository', () => {
  const env = repos => ({ WE_MERGE_OWNER_COMMAND: '["/x/tool"]', WE_MERGE_OWNER_REPOS: repos });
  const ask = (e, repo) => { const run = vi.fn(() => 'other'); return { out: askMergeOwner({ env: e, repo, run, log: logs().log }), asked: run.mock.calls.length }; };

  const NAMED = '["frontier-ui/frontierui"]';

  it('a repository that is not named is not asked; a named one is, case ignored', () => {
    expect(ask(env('["Frontier-UI/FrontierUI"]'), 'own/else')).toEqual({ out: { allowed: true, asked: false }, asked: 0 });
    expect(ask(env(NAMED), 'FRONTIER-UI/frontierui')).toMatchObject({ out: { allowed: false }, asked: 1 });
  });

  it.each([undefined, null, 'bare-name'])('an unknown repository (%s) is asked', repo => {
    expect(ask(env(NAMED), repo)).toMatchObject({ out: { allowed: false }, asked: 1 });
  });

  it.each([
    ['no command', { WE_MERGE_OWNER_REPOS: NAMED }],
    ['an unknown mode', { WE_MERGE_OWNER_COMMAND: '["/x/tool"]', WE_MERGE_OWNER_MODE: 'off', WE_MERGE_OWNER_REPOS: NAMED }],
    ['an unusable own name', { WE_MERGE_OWNER_COMMAND: '["/x/tool"]', WE_MERGE_OWNER_NAME: ' ', WE_MERGE_OWNER_REPOS: NAMED }],
  ])('a broken setting (%s) holds a repository that is not listed too', (_name, e) => {
    expect(ask(e, 'own/else')).toMatchObject({ out: { allowed: false }, asked: 0 });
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

  it.each(['["web-everything/web-everything.git"]', '["web-everything/web-everything","own/else"]'])(
    'a list with a name this service does not know (%s) is a broken setting: every repository holds, unasked', repos => {
      for (const repo of ['web-everything/web-everything', 'frontier-ui/frontierui']) {
        expect(ask(env(repos), repo)).toMatchObject({ out: { allowed: false, reason: expect.stringMatching(/does not know/) }, asked: 0 });
      }
    });

  it('report mode writes one line per request, with repository and number', () => {
    const { lines, log } = logs();
    const e = { WE_MERGE_OWNER_COMMAND: '["/x/tool"]', WE_MERGE_OWNER_MODE: 'report' }, run = () => 'nobody';
    for (const num of [7, 8, 7]) askMergeOwner({ env: e, repo: 'o/r', num, log, run });
    expect(lines).toEqual([7, 8].map(n => expect.stringMatching(new RegExp(`would have held this merge \\(o/r#${n}\\) because .* answered nobody`))));
  });

  it('the file key is read', () => {
    const path = join(dir, 'repos.json');
    writeFileSync(path, JSON.stringify({ command: ['/x/tool'], repos: ['frontier-ui/frontierui'] }));
    expect(ask({ WE_MERGE_OWNER_SETTINGS_FILE: path }, 'own/else')).toMatchObject({ asked: 0 });
  });

  it('every merge call passes its repository', () => {
    const o = owner(['other'], { WE_MERGE_OWNER_REPOS: NAMED }), exec = vi.fn(), f = forge();
    mergePr({ pr: 1, repo: 'own/else', caller: 'drain', exec, env: o.env, log: logs().log });
    mergePr({ pr: 2, ownerRepo: 'own/else', caller: 'drain', exec, env: o.env, log: logs().log });
    expect(f.enqueue({ env: o.env })).toMatchObject({ ok: true }); // repo o/r is not named
    expect(() => mergePr({ pr: 3, ownerRepo: 'frontier-ui/frontierui', caller: 'drain', exec, env: o.env, log: logs().log })).toThrow(/merge held/);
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

describe('the direct merge names the repository that was asked about', () => {
  const sentBy = (extra, list) => {
    const env = { ...owner(['drain'], { WE_MERGE_OWNER_REPOS: JSON.stringify([list]) }).env, GH_REPO: 'frontier-ui/frontierui' };
    const exec = vi.fn();
    mergePr({ pr: 1, caller: 'drain', exec, env, log: logs().log, ...extra });
    return exec.mock.calls[0][1];
  };

  it.each(['web-everything/web-everything', 'frontier-ui/frontierui'])('also when GH_REPO says another one (list: %s)', list => {
    vi.stubEnv('GH_REPO', 'frontier-ui/frontierui');
    try {
      expect(sentBy({ ownerRepo: 'web-everything/web-everything' }, list))
        .toEqual(['pr', 'merge', '1', '--repo', 'web-everything/web-everything', '--merge', '--delete-branch']);
    } finally { vi.unstubAllEnvs(); }
  });

  it('a call with no known repository is as before', () => {
    expect(sentBy({}, 'web-everything/web-everything')).toEqual(['pr', 'merge', '1', '--merge', '--delete-branch']);
  });
});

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

  it('a queue call the command was asked about has its 60 s limit when no other is given', () => {
    const f = forge(), seen = [];
    const exec = (cmd, args, options) => {
      if (args.some(a => a.includes('enqueuePullRequest'))) seen.push([options.timeout, options.killSignal]);
      return f.exec(cmd, args);
    };
    expect(f.enqueue({ exec, env: owner(['drain']).env })).toMatchObject({ ok: true });
    expect(seen).toEqual([[60_000, 'SIGKILL']]);
  });

  it('every script the merge gate starts itself is on the guard list', () => {
    const started = ['../pr-merge-gate.mjs', '../merge-owner-check.mjs'].flatMap((file) => [
      ...readFileSync(new URL(file, import.meta.url), 'utf8')
        .matchAll(/join\(dirname\(fileURLToPath\(import\.meta\.url\)\), '([\w./-]+\.mjs)'\)/g),
    ].map(([, name]) => `scripts/lib/${name}`));
    expect(started).toContain('scripts/lib/run-in-group.mjs');
    expect(started.filter(path => !matchesSome(path, GUARD_FLOOR))).toEqual([]);
  });

  it('a call with a limit that ends in time gives its output and its error text as before', () => {
    const node = (code) => execMergeCall(process.execPath, ['-e', code], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20_000 });
    expect(node('process.stdout.write("made up")')).toBe('made up');
    expect(() => node('process.stderr.write("made up refusal"); process.exit(3)')).toThrow(expect.objectContaining({ status: 3, stderr: 'made up refusal' }));
  });

  it('execMergeCall enforces its deadline and terminates descendants', async () => {
    const pidFile = join(dir, `descendant-${++seq}`);
    const descendant = keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 15_000,
      postlude: `require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));` });
    const wrapper = `require('child_process').spawnSync(process.execPath, ['-e', ${JSON.stringify(descendant)}], { stdio: 'ignore', timeout: 16_000 });`;
    const started = performance.now();
    let pid;
    try {
      expect(() => execMergeCall(process.execPath, ['-e', wrapper], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 1500,
      })).toThrow(expect.objectContaining({ status: 124 }));
      expect(performance.now() - started).toBeLessThan(5000);
      pid = Number(readFileSync(pidFile, 'utf8'));
      expect(pid).toBeGreaterThan(1);
      await vi.waitFor(() => {
        expect(() => process.kill(pid, 0)).toThrow(expect.objectContaining({ code: 'ESRCH' }));
      }, { timeout: 2000, interval: 25 });
    } finally {
      if (pid > 1) try { process.kill(pid, 'SIGTERM'); } catch { /* already reaped */ }
    }
  }, 10_000);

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

// Invented `gh` and `git` in a folder that is the whole PATH, so no real one can be found. The merge (direct or into
// the queue) notes its parent, then a process BELOW the wrapper waits and writes `sent` in place of a merge.
const WAIT_MS = 1500;
function invented({ waits = true } = {}) {
  const bin = join(dir, `bin-${++seq}`), at = name => join(bin, name);
  mkdirSync(bin);
  const later = `setTimeout(() => require('fs').writeFileSync(${JSON.stringify(at('sent'))}, 'x'), ${WAIT_MS})`;
  writeFileSync(at('gh'), `#!${process.execPath}
const fs = require('fs'), args = process.argv.slice(2);
const say = x => process.stdout.write(JSON.stringify(x));
if (args[0] === 'pr' && args[1] === 'view') say({ id: 'PR_1', headRefOid: '${HEAD}', baseRefName: 'main' });
else if (args.join(' ').includes('isInMergeQueue')) say({ data: { repository: { pullRequest: { isInMergeQueue: fs.existsSync(${JSON.stringify(at('parent'))}) && !${waits}, headRefOid: '${HEAD}' } } } });
else {
  fs.writeFileSync(${JSON.stringify(at('parent'))}, String(process.ppid));
  if (${waits}) require('child_process').spawnSync(process.execPath, ['-e', ${JSON.stringify(later)}], { stdio: ['inherit', 'pipe', 'pipe'] });
  else say({ data: { enqueuePullRequest: { mergeQueueEntry: { id: 'E' } } } });
}
`, { mode: 0o755 });
  writeFileSync(at('git'), `#!${process.execPath}\nif (process.argv[2] === 'diff') process.stdout.write('a.txt\\0');\n`, { mode: 0o755 });
  const on = fn => {
    const path = process.env.PATH;
    process.env.PATH = bin;
    try { return fn(); } finally { process.env.PATH = path; }
  };
  const has = name => readdirSync(bin).includes(name);
  return { bin, at, on, has, parent: () => Number(readFileSync(at('parent'), 'utf8')) };
}
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const lib = name => new URL(`../${name}`, import.meta.url).href;

// Drive parent loss between spawn and child exit without relying on a 25 ms race or host process listings.
// The real runner source executes with process and scheduling ports; no signals leave this fixture.
const groupSource = () => readFileSync(new URL('../run-in-group.mjs', import.meta.url), 'utf8');
function groupLifecycle(source, { lead = true, parent = 10 } = {}) {
  const child = Object.assign(new EventEmitter(), { pid: 30, stdio: [null, null, null, new EventEmitter()] });
  const proc = Object.assign(new EventEmitter(), {
    argv: ['node', 'run-in-group.mjs', ...(lead ? ['--lead'] : []), '1000', '10', '/invented/tool'],
    pid: 20, ppid: parent, stderr: { write: vi.fn() }, kill: vi.fn(),
  });
  const stopped = Symbol('process exited');
  proc.exit = vi.fn(code => { proc.exitCode = code; throw stopped; });
  const act = fn => { try { fn(); } catch (e) { if (e !== stopped) throw e; } };
  const spawnCommand = vi.fn(() => child);
  const order = [], writeSync = vi.fn((fd, text) => { order.push(`answer ${fd} ${text.trim()}`); });
  proc.kill.mockImplementation((pid, signal) => { order.push(`${signal} ${pid}`); });
  act(() => runInNewContext(source.replace(/^import .*;$/gm, '').replaceAll('import.meta.url', JSON.stringify(lib('run-in-group.mjs'))), {
    process: proc, spawn: spawnCommand, writeSync, fileURLToPath: () => '/invented/run-in-group.mjs',
    setTimeout: vi.fn(), clearTimeout: vi.fn(), setInterval: vi.fn(), clearInterval: vi.fn(),
  }));
  return { child, proc, spawnCommand, act, writeSync, order };
}

describe('run-in-group lifecycle guards', () => {
  const cases = [
    {
      name: 'a leader whose caller is not its parent starts nothing',
      from: 'if (callerGone()) process.exit(1);', to: '',
      check: source => {
        const { spawnCommand, proc } = groupLifecycle(source, { parent: 99 });
        expect(spawnCommand).not.toHaveBeenCalled();
        expect(proc.exit).toHaveBeenCalledWith(1);
      },
    },
    {
      name: 'a leader ends lingering descendants when the command exits just after the runner died',
      from: "catch { /* no runner is left to read it */ }\n  endGroup();", to: "catch { return; }\n  endGroup();",
      check: source => {
        const { child, proc, writeSync } = groupLifecycle(source);
        proc.ppid = 99;
        writeSync.mockImplementation(() => { throw Object.assign(new Error('EPIPE'), { code: 'EPIPE' }); });
        child.emit('exit', 0);
        expect(proc.kill).toHaveBeenCalledWith(-proc.pid, 'SIGKILL');
      },
    },
    {
      // The runner may die at any moment after this: the leader has already ended everything.
      name: 'a leader with a live runner hands over the exit code and ends its whole group itself',
      from: "  endGroup();\n};", to: "  if (callerGone()) endGroup();\n};",
      check: source => {
        const { child, proc, order } = groupLifecycle(source);
        child.emit('exit', 3);
        expect(order).toEqual(['answer 3 3', `SIGKILL ${-proc.pid}`]);
      },
    },
    {
      // The command may have sent its call before the signal: no plain failure.
      name: 'a leader hands over 124 when a signal ended the command',
      from: 'answerAndEnd(code ?? 124)', to: 'answerAndEnd(code ?? 1)',
      check: source => {
        const { child, order } = groupLifecycle(source);
        child.emit('exit', null, 'SIGTERM');
        expect(order[0]).toBe('answer 3 124');
      },
    },
    {
      name: 'a runner answers with the code the leader handed over, not with how the leader ended',
      from: 'Number(answer) : 124', to: '124 : 124',
      check: source => {
        const { child, proc } = groupLifecycle(source, { lead: false });
        child.stdio[3].emit('data', '3\n');
        child.emit('exit', null, 'SIGKILL');
        child.emit('close', null, 'SIGKILL');
        expect(proc.exitCode).toBe(3);
      },
    },
    {
      name: 'a runner reports 124 when the leader alone is killed outright',
      from: 'Number(answer) : 124', to: 'Number(answer) : 1',
      check: source => {
        const { child, proc } = groupLifecycle(source, { lead: false });
        child.emit('exit', null, 'SIGKILL');
        child.emit('close', null, 'SIGKILL');
        expect(proc.exitCode).toBe(124);
        expect(proc.kill).toHaveBeenCalledWith(-child.pid, 'SIGKILL');
      },
    },
    {
      name: 'a runner reports 124 and ends the group on SIGTERM',
      from: 'process.exit(124)', to: 'process.exit(1)',
      check: source => {
        const { proc, child, act } = groupLifecycle(source, { lead: false });
        act(() => proc.emit('SIGTERM'));
        expect(proc.kill).toHaveBeenCalledWith(-child.pid, 'SIGKILL');
        expect(proc.exitCode).toBe(124);
      },
    },
  ];
  for (const { name, from, to, check } of cases) {
    it(name, () => check(groupSource()));
    it(`mutation guard: ${name}`, () => {
      const source = groupSource(), mutant = source.replace(from, to);
      expect(mutant).not.toBe(source);
      expect(() => check(mutant)).toThrow();
    });
  }

  it.each([0, 3, 127])('the real runner passes on exit code %s, and the command gets no extra pipe', code => {
    const run = spawnSync(process.execPath, [fileURLToPath(new URL('../run-in-group.mjs', import.meta.url)), '5000', String(process.pid), process.execPath, '-e',
      `let extra = 'none'; try { require('fs').writeSync(3, '9'); extra = 'open'; } catch {} process.stdout.write(extra); process.exitCode = ${code};`],
    { encoding: 'utf8', timeout: 15_000, stdio: ['ignore', 'pipe', 'pipe'] });
    expect([run.status, run.stdout]).toEqual([code, 'none']);
  });

  it('a command that cannot be started answers 127', () => {
    const run = spawnSync(process.execPath, [fileURLToPath(new URL('../run-in-group.mjs', import.meta.url)), '5000', String(process.pid), join(dir, 'no-such-tool')],
      { encoding: 'utf8', timeout: 15_000 });
    expect(run.status).toBe(127);
    expect(run.stderr).toContain('ENOENT');
  });

  it('direct --lead with a caller that is not its parent starts nothing', () => {
    const path = join(dir, `not-started-${++seq}`);
    expect(() => execFileSync(process.execPath, [fileURLToPath(new URL('../run-in-group.mjs', import.meta.url)),
      '--lead', '1000', '0', process.execPath, '-e', `require('fs').writeFileSync(${JSON.stringify(path)}, 'started')`],
    { timeout: 3000, stdio: 'pipe' })).toThrow(expect.objectContaining({ status: 1 }));
    expect(readdirSync(dir)).not.toContain(path.split(sep).at(-1));
  });
});

const CALLS = {
  'direct merge': {
    module: 'pr-merge-gate.mjs', fn: 'mergePr',
    args: extra => ({ pr: 1, repo: 'o/r', caller: 'drain', ...extra }),
    send: extra => mergePr(extra),
  },
  'merge queue call': {
    module: 'merge-queue-enqueue.mjs', fn: 'enqueuePr',
    args: extra => ({ repo: 'o/r', num: 7, headSha: HEAD, cwd: dir, ...extra }),
    send: extra => enqueuePr(extra),
  },
};

describe.each(Object.entries(CALLS))('an asked %s leaves nothing behind', (_name, call) => {
  it('at its time limit: what waits below the wrapper is never sent', () => {
    const tools = invented();
    let out, error;
    try { out = tools.on(() => call.send(call.args({ env: owner(['drain']).env, log: logs().log, callLimitMs: 700 }))); }
    catch (e) { error = e; }
    expect(out ?? error).toMatchObject({ endedAtLimit: true });
    expect(tools.has('parent')).toBe(true);
    pause(WAIT_MS + 500);
    expect(tools.has('sent')).toBe(false);
  });

  // The service listens for TERM, as the real one does; while it waits for a call its listener cannot run.
  it.each(['SIGTERM', 'SIGINT'])('when the service gets %s while the call runs', async signal => {
    const tools = invented(), o = owner(['drain']);
    const service = join(tools.bin, 'service.mjs');
    writeFileSync(service, `
import { writeFileSync } from 'node:fs';
import os from 'node:os';
import { ${call.fn} } from ${JSON.stringify(lib(call.module))};
writeFileSync(${JSON.stringify(tools.at('home'))}, os.userInfo().homedir);
process.on(${JSON.stringify(signal)}, () => process.exit(0));
${call.fn}({ ...${JSON.stringify(call.args({ env: o.env }))}, log: { write() {} } });
`);
    const child = spawn(process.execPath, [service], { env: serviceEnv(tools.bin), stdio: 'ignore' });
    const ended = new Promise(resolve => child.on('exit', (code, sig) => resolve(sig ?? code)));
    for (let i = 0; i < 400 && !tools.has('parent'); i++) await new Promise(r => setTimeout(r, 25));
    expect(tools.has('parent')).toBe(true);
    expect(readFileSync(tools.at('home'), 'utf8')).toBe(os.userInfo().homedir);
    await new Promise(r => setTimeout(r, 100));
    child.kill(signal);
    expect(await ended).toBe(signal);
    await new Promise(r => setTimeout(r, WAIT_MS + 500));
    expect(tools.has('sent')).toBe(false);
  }, 30_000);

  // A service in its own process group; `out` gets whether its call came back as one that may still arrive.
  const startService = async (tools, extra = {}, { needRunner = true } = {}) => {
    const service = join(tools.bin, 'service.mjs');
    writeFileSync(service, `
import { writeFileSync } from 'node:fs';
import { ${call.fn} } from ${JSON.stringify(lib(call.module))};
let out;
try { out = ${call.fn}({ ...${JSON.stringify(call.args({ env: owner(['drain']).env, ...extra }))}, log: { write() {} } }); } catch (e) { out = e; }
writeFileSync(${JSON.stringify(tools.at('out'))}, String(out?.endedAtLimit === true));
`);
    const child = spawn(process.execPath, [service], { env: serviceEnv(tools.bin), stdio: 'ignore', detached: true });
    const ended = new Promise(resolve => child.on('exit', (code, sig) => resolve(sig ?? code)));
    for (let i = 0; i < 400 && !tools.has('parent'); i++) await new Promise(r => setTimeout(r, 25));
    expect(tools.has('parent')).toBe(true);
    if (!needRunner) return { child, ended };
    // The runner is the service's one child while the call runs.
    const rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).split('\n').map(row => row.trim().split(/\s+/).map(Number));
    const runner = rows.find(([, ppid]) => ppid === child.pid)?.[0];
    expect(runner).toBeGreaterThan(1);
    return { child, ended, runner };
  };
  const later = () => new Promise(r => setTimeout(r, WAIT_MS + 500));

  it('when the runner alone is killed outright: nothing is sent, and the call may still arrive', async () => {
    const tools = invented(), { ended, runner } = await startService(tools);
    process.kill(runner, 'SIGKILL');
    expect(await ended).toBe(0);
    await later();
    expect(tools.has('sent')).toBe(false);
    expect(readFileSync(tools.at('out'), 'utf8')).toBe('true');
  }, 30_000);

  it('when the runner alone gets SIGTERM: nothing is sent, and the call may still arrive', async () => {
    const tools = invented(), { ended, runner } = await startService(tools);
    process.kill(runner, 'SIGTERM');
    expect(await ended).toBe(0);
    await later();
    expect(tools.has('sent')).toBe(false);
    expect(readFileSync(tools.at('out'), 'utf8')).toBe('true');
  }, 30_000);

  it('when the group\'s first process alone is killed outright: nothing is sent, and the call may still arrive', async () => {
    const tools = invented(), { ended } = await startService(tools, {}, { needRunner: false });
    process.kill(tools.parent(), 'SIGKILL');
    expect(await ended).toBe(0);
    await later();
    expect(tools.has('sent')).toBe(false);
    expect(readFileSync(tools.at('out'), 'utf8')).toBe('true');
  }, 30_000);

  it('when the service\'s whole process group is killed outright: nothing is sent', async () => {
    const tools = invented(), { child, ended } = await startService(tools);
    process.kill(-child.pid, 'SIGKILL');
    expect(await ended).toBe('SIGKILL');
    await later();
    expect(tools.has('sent')).toBe(false);
  }, 30_000);

  it('when the runner cannot act: the limit is kept inside the group', async () => {
    const tools = invented(), { ended, runner } = await startService(tools, { callLimitMs: 700 });
    process.kill(runner, 'SIGSTOP');
    try {
      await later();
      expect(tools.has('sent')).toBe(false);
    } finally { process.kill(runner, 'SIGCONT'); }
    expect(await ended).toBe(0);
    expect(readFileSync(tools.at('out'), 'utf8')).toBe('true');
  }, 30_000);

  it('a repository that is not named: gh is this process\'s own child, with the options as before', () => {
    const env = owner(['other'], { WE_MERGE_OWNER_REPOS: '["frontier-ui/frontierui"]' }).env, tools = invented({ waits: false });
    tools.on(() => call.send(call.args({ env, log: logs().log, callLimitMs: 700 })));
    expect(tools.parent()).toBe(process.pid);

    const exec = vi.fn(forge().exec);
    call.send(call.args({ env, log: logs().log, exec, callLimitMs: 700, cwd: '/fixture' }));
    const [, , options] = exec.mock.calls.find(([, args]) => args[1] === 'merge' || args.some(a => a.includes('enqueuePullRequest')));
    expect(options).toStrictEqual({ encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      ...(call.fn === 'enqueuePr' ? { timeout: 60_000, maxBuffer: 1024 * 1024 } : {}) });
  });

  it('a signal listener of the service is there again after the call', () => {
    const tools = invented({ waits: false }), mine = () => {};
    process.on('SIGTERM', mine);
    try {
      const before = process.listeners('SIGTERM');
      tools.on(() => call.send(call.args({ env: owner(['drain']).env, log: logs().log })));
      expect(tools.parent()).not.toBe(process.pid); // it did run in a group
      expect(process.listeners('SIGTERM')).toEqual(before);
    } finally { process.removeListener('SIGTERM', mine); }
  });
});

describe('a queue call that reached its limit', () => {
  const timedOut = () => { throw Object.assign(new Error('made up time out'), { code: 'ETIMEDOUT' }); };

  it('is not tried a second time in the same pass after a jump', () => {
    const f = forge(), sent = [];
    const exec = (cmd, args, options) => {
      if (args.some(a => a.includes('enqueuePullRequest'))) { sent.push(args); timedOut(); }
      return f.exec(cmd, args, options);
    };
    const out = f.enqueue({ exec, env: owner(['drain']).env, jump: true, sameHeadAdmission: () => ({ hold: false }) });
    expect(out).toMatchObject({ ok: false, endedAtLimit: true });
    expect(sent).toHaveLength(1);
  });

  it('whose runner was ended before an answer came is not tried a second time either', () => {
    const f = forge(), sent = [];
    const exec = (cmd, args, options) => {
      if (args.some(a => a.includes('enqueuePullRequest'))) {
        sent.push(args);
        throw Object.assign(new Error('made up kill'), { status: null, signal: 'SIGKILL' });
      }
      return f.exec(cmd, args, options);
    };
    const out = f.enqueue({ exec, env: owner(['drain']).env, jump: true, sameHeadAdmission: () => ({ hold: false }) });
    expect(out).toMatchObject({ ok: false, endedAtLimit: true });
    expect(sent).toHaveLength(1);
  });

  it('for a call nobody was asked about is an ordinary failure, as before', () => {
    const f = forge();
    const exec = (cmd, args, options) => args.some(a => a.includes('enqueuePullRequest')) ? timedOut() : f.exec(cmd, args, options);
    expect(f.enqueue({ exec, env: {} })).toEqual({ ok: false, error: 'made up time out' });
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
    // A candidate skipped unseen still reports a couple whose first half already landed in this pass.
    const skip = at('if (mergeOwnerRefused.has(ownerKey(c)) || heldThisIteration.has(candKey(c))) {');
    const block = source.slice(skip, source.indexOf('continue;', skip));
    expect(block).toContain('carrierImplsLanded = coupleStep.ordered.filter(');
    expect(block).toContain('noteSplit(');
    at('if (carrier && !carrierMerged && (mergeOwnerRefused.has(ownerKey(carrier)) || !askMergeOwner(');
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
    expect(queue).toMatch(/const send = jump => \{\s*const owner = askMergeOwner\(\{ repo, num, operator, env, log \}\);\s*if \(!owner\.allowed\) return [^\n]*\s*try \{\s*const out = JSON\.parse\(sendMergeCall\(\{ owner, operator, exec, file: 'gh', args: buildEnqueueArgs/);
    expect(text('scripts/lib/pr-merge-gate.mjs')).toMatch(/askMergeOwner\(\{ env, log, repo: ownerRepo \?\? repo, num: pr, operator: breakGlass \}\);\s*if \(!owner\.allowed\) throw [^\n]*\s*(?:\/\/[^\n]*)?\s*return sendMergeCall\(\{ owner, operator: breakGlass, exec, file: 'gh'/);
  });
});
