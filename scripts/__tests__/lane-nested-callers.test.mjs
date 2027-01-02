/** @file lane-nested-callers.test.mjs — with a nested repository in a checkout, no caller reads it as "nothing changed". */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { runInNewContext } from 'node:vm';
import { aliasPolicyInputs, captureVerifierIdentity, verifyPolicyKey, localChangedSet, computeWorkingTreeHash } from '../lib/verify-lane-gate.mjs';
import { nestedRepositoryState } from '../lib/lane-git-hardening.mjs';
import { defaultAwaitVerifyIo } from '../conveyor/await-verify-pass.mjs';
import { inspectLaneHead } from '../operations/fix-run.mjs';
import { createMqLiveReader, readSourceTree } from '../operations/mq-requeue-timed-out-io.mjs';
import { captureDiff, diffSummary } from '../codex-direct-task.mjs';
import { captureDiff as geminiCaptureDiff, formatReport } from '../gemini-direct-task.mjs';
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

describe('the scope collector when a read of a lane throws', () => {
  it('counts the index as worked on, not nothing', () => {
    const source = readFileSync(resolve('scripts/readiness/scope-lease-collect.mjs'), 'utf8');
    const reader = source.slice(source.indexOf('const observedForLane ='), source.indexOf('const divergedForLane ='));
    const parsed = [];
    const observedForLane = runInNewContext(`${reader}; observedForLane`, {
      observedCache: new Map(), divergedCache: new Map(), log: () => {},
      repoKeyForLane: () => 'we', upstreamForLane: () => { throw new Error('made up'); },
      parseObservedFiles: (read) => { parsed.push(read.diffOut); return [read.diffOut]; },
    });
    expect([...observedForLane({ path: '/made-up/lane-1', lane: 1 })]).toEqual(['.git/index']);
    expect(parsed).toEqual(['.git/index']);
  });
});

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
    const key = () => verifyPolicyKey({}, { root: tool, aliasInputs: [], verifier: captureVerifierIdentity({ root: tool }) });
    expect(captureVerifierIdentity({ root: tool }).scriptsClean).toBe(true);
    expect(key()).not.toBe(null);
    nestThenEdit(tool, 'scripts/inner');
    expect(captureVerifierIdentity({ root: tool }).scriptsClean).toBe(false);
    expect(key()).toBe(null);
  });

  it('is named in the direct task reports instead of "no changes"', () => {
    const lane = init(join(base, 'lane-1'));
    nestThenEdit(lane, 'inner', () => {});
    const startSha = git(['rev-parse', 'HEAD'], lane);
    const codex = captureDiff({ dir: lane, startSha });
    expect(diffSummary({ hasChanges: false, diffStat: '' })).toContain('(no changes)');
    expect(diffSummary(codex)).toContain('nested repository');
    expect(diffSummary(codex)).not.toContain('(no changes)');
    const gemini = geminiCaptureDiff({ dir: lane, startSha });
    expect(gemini.hasChanges).toBe(true);
    const report = formatReport({
      scratch: { created: false }, dir: lane, startSha, diff: gemini, gate: { ran: false },
      events: { toolErrors: [], toolCalls: [], filesTouched: [], usage: null },
    });
    expect(report).toContain('nested repository');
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

  it('counts as a change of a direct task, which says what its diff leaves out', () => {
    const dir = init(join(base, 'task'));
    let startSha;
    nestThenEdit(dir, 'inner', () => { startSha = git(['rev-parse', 'HEAD'], dir); });
    const result = captureDiff({ dir, startSha });
    expect(result.hasChanges).toBe(true);
    expect(result.note).toContain('nested repository');
  });

  /** One function of a script that runs on import, as written there, with `context` for what it calls. */
  const loaded = (script, name, context) => {
    const source = readFileSync(resolve(script), 'utf8');
    const body = source.match(new RegExp(`function ${name}\\([^]*?\\n\\}`))[0];
    return runInNewContext(`(${body})`, context);
  };
  const quiet = (args, cwd) => git(['-c', 'diff.ignoreSubmodules=dirty', ...args], cwd);

  it('keeps verify from calling the tree clean', () => {
    const lane = init(join(base, 'lane-1'));
    const clean = loaded('scripts/verify-lane.mjs', 'treeIsClean',
      { nestedRepositoryState, REPO: lane, process, tryGit: (args) => quiet(args, lane), isAllowlistedLitterPath: () => false });
    expect(clean()).toBe(true);
    nestThenEdit(lane, 'inner');
    expect(quiet(['status', '--porcelain'], lane)).toBe('');
    expect(clean()).toBe(false);
  });

  it('keeps a linked worktree counted as holding work', () => {
    const tree = init(join(base, 'tree'));
    const holds = loaded('scripts/lane-pool.mjs', 'worktreeHoldsWork', {
      existsSync, nestedRepositoryState, LANE_GIT_ENV: process.env, laneMayHideWork: () => false, operationStopped: () => false,
      contentNotOnDisk: () => [], releaseEvidenceGit: (args, cwd) => quiet(args, cwd),
      planLitterCleanup: (status) => ({ leaveDirty: status.split('\n').filter(Boolean) }),
    });
    expect(holds(tree)).toBe(false);
    nestThenEdit(tree, 'inner');
    expect(holds(tree)).toBe(true);
  });

  it('gives no changed list and no tree hash when the checkout cannot be named', () => {
    const lane = init(join(base, 'lane-1'));
    git(['update-ref', 'refs/remotes/origin/main', 'HEAD'], lane);
    nestThenEdit(lane, 'inner');
    const runGit = (args) => {
      if (args.includes('--show-toplevel')) throw new Error('one read that fails');
      return quiet(args, lane);
    };
    expect(localChangedSet({ runGit })).toBe(null);
    expect(computeWorkingTreeHash({ runGit, fileMode: () => 0o100644 })).toBe(null);
  });

  it('keeps a lane whose status cannot be read from reading as one with no files', () => {
    const origin = join(base, 'origin.git');
    const reference = join(base, 'reference');
    git(['init', '--quiet', '--bare', '--initial-branch=main', origin]);
    init(reference);
    git(['remote', 'add', 'origin', origin], reference);
    git(['push', '--quiet', 'origin', 'main'], reference);
    const env = withGhStub({ ...process.env, LANE_POOL_ROOT: join(base, 'pool'), LANE_SESSION: 'nested-callers' });
    const run = (script, args, extra = {}) => {
      const r = spawnSync(process.execPath, [resolve(script), ...args, '--name=nested-callers'], { cwd: reference, env: { ...env, ...extra }, encoding: 'utf8', timeout: 60_000 });
      expect(r.status, r.stderr).toBe(0);
      return r.stdout;
    };
    const pool = [`--origin=${origin}`, `--reference=${reference}`, '--branch=main', '--no-install'];
    run('scripts/lane-pool.mjs', ['provision', '--count=1', ...pool]);
    run('scripts/lane-pool.mjs', ['acquire', '--lane=1', ...pool]);
    expect(run('scripts/readiness/scope-lease-collect.mjs', ['--json'])).not.toContain('.git/index');
    // A git that fails the collector's own status read and passes every other call through.
    const bin = join(base, 'bin');
    mkdirSync(bin);
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    writeFileSync(join(bin, 'git'), `#!/bin/sh\ncase " $* " in *" status --porcelain --ignore-submodules=dirty "*) exit 1;; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
    expect(run('scripts/readiness/scope-lease-collect.mjs', ['--json'], { PATH: `${bin}:${env.PATH}` })).toContain('.git/index');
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
