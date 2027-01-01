/** @file lane-nested-callers.test.mjs — with a nested repository in a checkout, no caller reads it as "nothing changed". */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { aliasPolicyInputs, captureVerifierIdentity, verifyPolicyKey } from '../lib/verify-lane-gate.mjs';
import { defaultAwaitVerifyIo } from '../conveyor/await-verify-pass.mjs';
import { inspectLaneHead } from '../operations/fix-run.mjs';
import { createMqLiveReader, readSourceTree } from '../operations/mq-requeue-timed-out-io.mjs';
import { withGhStub } from './fixtures/shared-git-fixture.mjs';

let base;
const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const commit = (cwd, message) => git(['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--quiet', '-m', message], cwd);
const init = (dir) => {
  git(['init', '--quiet', '--initial-branch=main', dir]);
  writeFileSync(join(dir, 'file.txt'), 'one\n');
  git(['add', 'file.txt'], dir);
  commit(dir, 'first');
  return dir;
};
/** Commit a repository inside `repo` at `path`, then change a file in it. */
const nestThenEdit = (repo, path, between = () => {}) => {
  const inner = init(join(repo, path));
  git(['add', path], repo);
  commit(repo, 'holds a repository');
  between();
  git(['config', 'diff.ignoreSubmodules', 'all'], repo);
  writeFileSync(join(inner, 'file.txt'), 'two\n');
};

/** Give the entry `path` of the index another repository mode; git looks only at the type bits. */
const unusualMode = (repo, path) => {
  const file = join(repo, '.git', 'index'), index = readFileSync(file);
  // An entry's mode stands 38 bytes before its name: two sizes and ids, the object id and the flags.
  const at = index.indexOf(Buffer.from(`${path}\0`)) - 38;
  expect(index.readUInt32BE(at)).toBe(0o160000);
  index.writeUInt32BE(0o160644, at);
  const body = index.subarray(0, -20);
  writeFileSync(file, Buffer.concat([body, createHash('sha1').update(body).digest()]));
};

beforeEach(() => { base = realpathSync(mkdtempSync(join(tmpdir(), 'lane-nested-callers-'))); });
afterEach(() => { rmSync(base, { recursive: true, force: true }); });

describe('a changed file inside a nested repository', () => {
  it('gives a sibling checkout no policy key', () => {
    const tool = init(join(base, 'tool'));
    const sibling = init(join(base, 'sibling'));
    mkdirSync(join(sibling, 'plugs'));
    const inputs = () => aliasPolicyInputs({ root: tool, aliasPaths: ['../sibling/plugs'] });
    expect(inputs()).toHaveLength(1);
    const key = () => verifyPolicyKey({}, { root: tool, aliasInputs: inputs(), verifier: { sha: 'a'.repeat(40), scriptsClean: true } });
    expect(key()).not.toBe(null);
    nestThenEdit(sibling, 'inner');
    expect(inputs()).toBe(null);
    expect(key()).toBe(null);
  });

  it('keeps the verifier scripts from reading as clean', () => {
    const tool = init(join(base, 'tool'));
    mkdirSync(join(tool, 'scripts'));
    writeFileSync(join(tool, 'scripts', 'tool.mjs'), '\n');
    git(['add', 'scripts'], tool);
    commit(tool, 'scripts');
    expect(captureVerifierIdentity({ root: tool }).scriptsClean).toBe(true);
    nestThenEdit(tool, 'scripts/inner');
    expect(captureVerifierIdentity({ root: tool }).scriptsClean).toBe(false);
  });

  it('makes a waiting lane dirty', async () => {
    const lane = init(join(base, 'lane-1'));
    const io = await defaultAwaitVerifyIo({ poolRoot: base, dispatchIo: {}, stopSessionFn: () => {}, pushRefusalFn: () => null, readClaimFn: () => null });
    expect(io.laneState(lane).dirty).toBe(false);
    nestThenEdit(lane, 'inner');
    expect(io.laneState(lane).dirty).toBe(true);
  });

  it('keeps a fix lane from reading as clean', () => {
    const lane = init(join(base, 'lane-1'));
    const inspect = () => inspectLaneHead({ lanePath: lane, prHead: git(['rev-parse', 'HEAD'], lane), holder: 's', readLease: () => ({ holder: 's' }) });
    expect(inspect().clean).toBe(true);
    nestThenEdit(lane, 'inner');
    expect(inspect().clean).toBe(false);
  });

  it('keeps a fix lane from reading as clean while its index is folded', () => {
    const lane = init(join(base, 'lane-1'));
    mkdirSync(join(lane, 'far'));
    writeFileSync(join(lane, 'far', 'file.txt'), 'one\n');
    git(['add', 'far'], lane);
    commit(lane, 'far');
    const inspect = () => inspectLaneHead({ lanePath: lane, prHead: git(['rev-parse', 'HEAD'], lane), holder: 's', readLease: () => ({ holder: 's' }) });
    expect(inspect().clean).toBe(true);
    git(['sparse-checkout', 'set', '--cone', '--sparse-index'], lane);
    expect(git(['status', '--porcelain'], lane)).toBe('');
    expect(inspect().clean).toBe(false);
  });

  it('makes the checkout a merge-queue tool runs from dirty', () => {
    const tool = init(join(base, 'tool'));
    const read = () => readSourceTree({ liveExec: createMqLiveReader(execFileSync), env: process.env, cwd: tool });
    expect(read()).toEqual({ head: git(['rev-parse', 'HEAD'], tool), paths: '', dirty: false });
    nestThenEdit(tool, 'inner');
    expect(read()).toEqual({ head: git(['rev-parse', 'HEAD'], tool), paths: '', dirty: true });
  });

  /** A pool of one acquired lane: its folder, and what the collector prints for the pool. */
  const leasedLane = () => {
    const origin = join(base, 'origin.git');
    const reference = join(base, 'reference');
    git(['init', '--quiet', '--bare', '--initial-branch=main', origin]);
    init(reference);
    git(['remote', 'add', 'origin', origin], reference);
    git(['push', '--quiet', 'origin', 'main'], reference);
    const env = withGhStub({ ...process.env, LANE_POOL_ROOT: join(base, 'pool'), LANE_SESSION: 'nested-callers' });
    const run = (script, args) => {
      const r = spawnSync(process.execPath, [resolve(script), ...args, '--name=nested-callers'], { cwd: reference, env, encoding: 'utf8', timeout: 60_000 });
      expect(r.status, r.stderr).toBe(0);
      return r.stdout;
    };
    const pool = [`--origin=${origin}`, `--reference=${reference}`, '--branch=main', '--no-install'];
    run('scripts/lane-pool.mjs', ['provision', '--count=1', ...pool]);
    run('scripts/lane-pool.mjs', ['acquire', '--lane=1', ...pool]);
    const lane = join(base, 'pool', 'nested-callers', 'lane-1');
    return { lane, collect: () => run('scripts/readiness/scope-lease-collect.mjs', ['--json']) };
  };

  it('keeps an unreadable index in observed lease scope', () => {
    const { lane, collect } = leasedLane();
    const observed = () => {
      const { leases } = JSON.parse(collect());
      expect(leases).toHaveLength(1);
      expect(leases[0].session).toBe('nested-callers');
      return leases[0].observed;
    };
    expect(observed()).not.toContain('origin:.git/index');
    writeFileSync(join(lane, '.git', 'index'), 'not an index');
    expect(observed()).toContain('origin:.git/index');
  });

  it.each([['its own mode', false], ['an unusual mode beside an ordinary one', true]])('keeps the nested path in what a lease is seen to work on: %s', (_, unusual) => {
    const { lane, collect } = leasedLane();
    // The nested repository is on main already: only what changed inside it is this lane's own.
    if (unusual) nestThenEdit(lane, 'aside');
    nestThenEdit(lane, 'inner', () => git(['push', '--quiet', 'origin', 'HEAD:main'], lane));
    git(['fetch', '--quiet', 'origin'], lane);
    if (unusual) unusualMode(lane, 'inner');
    expect(collect()).toContain('inner');
  });
});
