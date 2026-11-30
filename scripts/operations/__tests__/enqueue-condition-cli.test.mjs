import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { main } from '../enqueue-condition.mjs';
import { withFileLock } from '../../lib/atomic-json-file.mjs';

const REPO = 'web-everything/web-everything', HEAD = 'a'.repeat(40), AT = '2026-11-29T12:00:00Z';
let root, file, logs, exec;
const queue = value => JSON.stringify({ data: { repository: { pullRequest: { mergeQueueEntry: value } } } });
const base = ['--repo', REPO, '--pr', '7'];
const add = ['add', ...base, '--id', 'soak-six-eight', '--text', 'verify soak'];
const satisfy = ['satisfy', ...base, '--id', 'soak-six-eight', '--head', HEAD.toUpperCase(), '--attest', 'observed green'];
const clear = ['clear', ...base, '--id', 'soak-six-eight', '--reason', 'withdrawn'];
const bytes = () => existsSync(file) ? readFileSync(file, 'utf8') : null;
const call = (args, extra = {}) => main(args, { dir: root, now: () => AT, exec,
  stdout: line => logs.push(line), stderr: line => logs.push(line), ...extra });
const refuse = (args, code, extra = {}) => { const before = bytes(); expect(call(args, extra)).toBe(code); expect(bytes()).toBe(before); };
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'enqueue-cli-')); file = join(root, 'web-everything--web-everything--7.json'); logs = [];
  exec = vi.fn((_cmd, args, options) => {
    expect(options).toMatchObject({ timeout: 30000, encoding: 'utf8', maxBuffer: 65536 });
    return args.includes('graphql') ? queue(null) : JSON.stringify({ state: 'open', head: { sha: HEAD } });
  });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('enqueue condition CLI', () => {
  it('add/list/clear round trip uses canonical repo; duplicate and cleared ids cannot be reused', () => {
    const args = [...add]; args[2] = 'Web-Everything/Web-Everything'; expect(call(args)).toBe(0); expect(existsSync(file)).toBe(true);
    expect(call(['list', ...base])).toBe(0); expect(logs.join('')).toContain('soak-six-eight');
    refuse(add, 2); expect(call(clear)).toBe(0); refuse(add, 2); refuse(clear, 2); refuse(satisfy, 2);
  });
  it.each([
    [], ['unknown', ...base], ['add', ...base], [...add, '--run', '1'], [...add, '--id', 'duplicate'],
    ['add', '--repo', REPO, '--pr', '1.5', '--id', 'valid-id', '--text', 'verify'],
    ['add', '--repo', REPO, '--pr', '7x', '--id', 'valid-id', '--text', 'verify'],
    ['add', '--repo', REPO, '--pr', '0', '--id', 'valid-id', '--text', 'verify'],
    [...add.slice(0, -1), 'bad\ntext'], [...satisfy.slice(0, -1), ''],
  ])('bad or missing flags refuse without write: %j', (...args) => { refuse(args, 2); expect(exec).not.toHaveBeenCalled(); });
  it.each(['add', 'satisfy', 'clear', 'list'])('sibling repository is not enforced for %s', command => {
    refuse([command, '--repo', 'frontierui/frontierui', '--pr', '7'], 2);
    expect(logs.join('')).toContain('not enforced for frontierui/frontierui: its drain merges directly'); expect(exec).not.toHaveBeenCalled();
  });
  it('satisfy binds the lowercase live head, uses only one PR GET inside the lock', () => {
    expect(call(add)).toBe(0); exec.mockClear();
    const lockedExec = (cmd, args, opts) => { expect(existsSync(file + '.lock')).toBe(true); return exec(cmd, args, opts); };
    expect(call(satisfy, { exec: lockedExec })).toBe(0);
    expect(JSON.parse(bytes()).conditions[0].satisfied).toEqual({ [HEAD]: { note: 'observed green', at: AT } });
    expect(exec).toHaveBeenCalledTimes(1); expect(exec.mock.calls[0][1]).toEqual(['api', `repos/${REPO}/pulls/7`]);
  });
  it.each([
    ['closed', () => JSON.stringify({ state: 'closed', head: { sha: HEAD } })],
    ['head changed', () => JSON.stringify({ state: 'open', head: { sha: 'b'.repeat(40) } })],
    ['nonzero', () => { throw Object.assign(new Error('gh failed'), { status: 1 }); }],
    ['timeout', () => { throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }); }],
    ['non JSON', () => '{'], ['missing evidence', () => '{}'],
  ])('live-head refusal leaves bytes unchanged: %s', (_name, badExec) => { expect(call(add)).toBe(0); refuse(satisfy, 3, { exec: badExec }); });
  it('unknown or cleared id refuses before any head read', () => {
    expect(call(add)).toBe(0); exec.mockClear(); refuse([...satisfy.slice(0, 6), 'unknown-id', ...satisfy.slice(7)], 2);
    expect(exec).not.toHaveBeenCalled(); expect(call(clear)).toBe(0); refuse(satisfy, 2); expect(exec).not.toHaveBeenCalled();
  });
  it.each([add, satisfy, clear])('unreadable file: every write refuses: %j', (...args) => {
    writeFileSync(file, '{'); refuse(args, 2); expect(logs.join('')).toContain('unreadable'); expect(exec).not.toHaveBeenCalled();
  });
  it('invalid result refuses with exit 2; lock timeout and write failure preserve bytes', () => {
    refuse(add, 2, { now: () => 'invalid' });
    writeFileSync(file + '.lock', 'fixture-owner');
    refuse(add, 2, { lock: (path, fn) => withFileLock(path, fn, { timeoutMs: 0, probeHolderLiveness: () => 'alive' }) });
    rmSync(file + '.lock');
    refuse(add, 2, { write: () => { throw new Error('write failed'); } });
    expect(call(add)).toBe(0); refuse(clear, 2, { write: () => { throw new Error('write failed'); } });
  });
  it('an invalid final satisfaction result refuses after the live read with unchanged bytes', () => {
    expect(call(add)).toBe(0); exec.mockClear();
    const now = vi.fn().mockReturnValueOnce(AT).mockReturnValueOnce(AT).mockReturnValue('invalid');
    refuse(satisfy, 2, { now }); expect(exec).toHaveBeenCalledTimes(1);
    expect(now).toHaveBeenCalledTimes(3);
  });
  it('a result over 64 KiB refuses with no write and names the operator fallback', () => {
    const conditions = Array.from({ length: 108 }, (_, i) => ({ id: `condition-${i}`, text: 'x'.repeat(500), setAt: AT, satisfied: {} }));
    const store = { version: 1, repo: REPO, pr: 7, conditions };
    // A valid input under the byte cap whose next atomic pretty-print exceeds it.
    writeFileSync(file, JSON.stringify(store)); expect(Buffer.byteLength(bytes())).toBeLessThan(65536);
    refuse(add, 2); expect(logs.join('')).toMatch(/64 KiB.*(remove|operator)/);
  });
  it.each([
    ['queued', () => queue({ id: 'entry' }), 'already in the merge queue'],
    ['failed', () => { throw new Error('failed'); }, 'queue state unknown'],
    ['timeout', () => { throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }); }, 'queue state unknown'],
    ['non JSON', () => '{', 'queue state unknown'],
    ['GraphQL errors', () => JSON.stringify({ errors: [{ message: 'denied' }], data: { repository: { pullRequest: { mergeQueueEntry: null } } } }), 'queue state unknown'],
    ['missing PR', () => '{}', 'queue state unknown'],
    ['missing entry', () => JSON.stringify({ data: { repository: { pullRequest: {} } } }), 'queue state unknown'],
    ['ambiguous entry', () => queue(false), 'queue state unknown'],
  ])('add stays written and exits 4: %s', (_name, queueExec, note) => {
    expect(call(add, { exec: (...args) => { expect(bytes()).not.toBeNull(); return queueExec(...args); } })).toBe(4);
    expect(JSON.parse(bytes()).conditions[0].id).toBe('soak-six-eight'); expect(logs.join('')).toContain(note);
  });

  const concurrent = async (commands) => {
    const moduleUrl = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '../enqueue-condition.mjs')).href;
    const source = `import { main } from ${JSON.stringify(moduleUrl)};
      process.send('ready'); process.once('message', () => {
        const code = main(JSON.parse(process.env.CASE_ARGV), { dir: process.env.CASE_DIR, now: () => '${AT}',
          stdout: () => {}, stderr: () => {}, exec: (_c, args) => args.includes('graphql') ? '${queue(null)}' : '${JSON.stringify({ state: 'open', head: { sha: HEAD } })}' });
        process.exit(code);
      });`;
    const children = commands.map(args => spawn(process.execPath, ['--input-type=module', '-e', source], {
      cwd: root, env: { PATH: process.env.PATH, HOME: root, TMPDIR: root, WE_UNDER_TEST: '1', CASE_DIR: root, CASE_ARGV: JSON.stringify(args) },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'], timeout: 15000,
    }));
    try {
      const errors = children.map(() => '');
      children.forEach((child, i) => child.stderr.on('data', chunk => { errors[i] = (errors[i] + chunk).slice(-4096); }));
      const results = children.map(child => new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); }));
      await Promise.all(children.map((child, i) => new Promise((resolve, reject) => { child.once('message', resolve); child.once('error', reject); child.once('exit', () => reject(new Error('child exited before barrier: ' + errors[i]))); })));
      children.forEach(child => child.send('go'));
      return await Promise.all(results);
    } finally { children.forEach(child => { if (child.exitCode === null) child.kill(); }); }
  };
  it('concurrent add and satisfy under the lock keep both writes', async () => {
    expect(call(add)).toBe(0);
    expect(await concurrent([[...add.slice(0, 6), 'another-condition', ...add.slice(7)], satisfy])).toEqual([0, 0]);
    const entries = JSON.parse(bytes()).conditions; expect(entries).toHaveLength(2); expect(entries[0].satisfied[HEAD].note).toBe('observed green');
  }, 20000);
  it('concurrent clear versus satisfy never attests a replacement condition', async () => {
    expect(call(add)).toBe(0); const codes = await concurrent([clear, satisfy]); expect(codes[0]).toBe(0); expect([0, 2]).toContain(codes[1]);
    const entries = JSON.parse(bytes()).conditions; expect(entries).toHaveLength(1); expect(entries[0].cleared.reason).toBe('withdrawn');
    expect(Boolean(entries[0].satisfied[HEAD])).toBe(codes[1] === 0); refuse(add, 2);
  }, 20000);
});
