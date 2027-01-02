/**
 * @file lane-pool-review-points.test.mjs — a lane that cannot be read is kept and not called safe; where the switch
 * for nested repositories goes; which settings do not belong in a lane. Real git in made-up repositories.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { laneReadArgs, laneGitHardeningEnv, namesLanePrograms, nestedRepositoryState, scrubRiskyLaneConfig, unknownLaneSettings, riskyLaneConfig } from '../lib/lane-git-hardening.mjs';
import { laneDietConfigOps } from '../lib/lane-git-diet.mjs';
import { lanesNeedingDecision, whoisForLane } from '../lane-whois.mjs';
import { planSalvageCandidates, reclaimFinishedLanes } from '../conveyor/lane-pool-health-watch.mjs';
import { withGhStub } from './fixtures/shared-git-fixture.mjs';

const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const who = ['-c', 'user.email=t@t.com', '-c', 'user.name=t'];
const commit = (dir, name) => {
  mkdirSync(join(dir, name, '..'), { recursive: true });
  writeFileSync(join(dir, name), `${name}\n`);
  git(['add', name], dir);
  git([...who, 'commit', '--quiet', '-m', name], dir);
};

let base;
beforeEach(() => { base = mkdtempSync(join(tmpdir(), 'lane-review-points-')); });
afterEach(() => { rmSync(base, { recursive: true, force: true }); });

describe('the switch for nested repositories', () => {
  it.each([
    [['diff', '--name-only', '--end-of-options', 'HEAD']],
    [['diff', '--end-of-options', 'HEAD', '--', 'file.txt']],
    [['diff', '-S', 'file', '--name-only', 'HEAD']],
    [['diff', '-G', 'file', 'HEAD']],
    [['diff', '--diff-filter', 'M', '--name-only', 'HEAD']],
    [['diff', '--diff-algorithm', 'patience', 'HEAD']],
    [['-c', 'core.fileMode=true', 'status', '--porcelain', '--', 'file.txt']],
  ])('git answers %j the same with it', (args) => {
    const dir = join(base, 'repo');
    git(['init', '--quiet', '--initial-branch=main', dir], base);
    commit(dir, 'file.txt');
    writeFileSync(join(dir, 'file.txt'), 'a file changed\n');
    const rewritten = laneReadArgs(args);
    expect(rewritten).toContain('--ignore-submodules=dirty');
    expect(git(rewritten, dir)).toBe(git(args, dir));
  });
});

describe('recursion switched on in a lane', () => {
  it.each([
    ['reset', ['reset', '--hard', '--quiet']],
    ['checkout', ['checkout', '--force', '--quiet', 'HEAD', '--', '.']],
    ['checkout of a branch', ['checkout', '--force', '--quiet', '-B', 'main', 'HEAD']],
  ])('%s leaves the files of a nested repository alone', (_name, args) => {
    const inner = join(base, 'inner');
    const dir = join(base, 'repo');
    git(['init', '--quiet', '--initial-branch=main', inner], base);
    commit(inner, 'inner.txt');
    git(['init', '--quiet', '--initial-branch=main', dir], base);
    commit(dir, 'file.txt');
    git(['-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', inner, 'sub'], dir);
    git([...who, 'commit', '--quiet', '-m', 'holds a repository'], dir);
    git(['config', 'submodule.recurse', 'true'], dir);
    const edited = join(dir, 'sub', 'inner.txt');
    const under = (env) => {
      writeFileSync(edited, 'only here\n');
      execFileSync('git', args, { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
      return readFileSync(edited, 'utf8');
    };
    expect(under(laneGitHardeningEnv(process.env))).toBe('only here\n');
    // The same call without the lane's own switches does go into the nested repository.
    expect(under(process.env)).toBe('inner.txt\n');
  });
});

describe('settings that do not belong in a lane', () => {
  const listed = (key) => `local\0${key}\nvalue\0`;
  it.each(['remote.pushDefault', 'remote.pushdefault', 'push.default', 'core.sshcommand', 'core.fsmonitor', 'core.pager',
    'diff.external', 'checkout.defaultremote', 'remote.origin.pushurl'])('%s counts', (key) => {
    expect(namesLanePrograms(listed(key))).toBe(true);
  });
  it.each(['remote.upstream.url', 'remote.upstream.fetch', 'remote.my.fork.url', 'branch.main.merge', 'branch.main.rebase',
    'branch.main.description', 'branch.lane/x.y.merge', 'user.email', 'remote.origin.url'])('%s does not', (key) => {
    expect(namesLanePrograms(listed(key))).toBe(false);
  });
  it.each([['origin', false], ['.', false], ['upstream', true], ['https://example.invalid/x.git', true]])('a branch whose remote is %s counts: %s', (value, counts) => {
    expect(namesLanePrograms(`local\0branch.main.remote\n${value}\0`)).toBe(counts);
  });
  it.each(['branch.main.pushremote', 'branch.main.mergeoptions'])('%s counts', (key) => {
    expect(namesLanePrograms(listed(key))).toBe(true);
  });
});

describe('settings the clean-up does not know, and the ones it takes out', () => {
  const kept = [['fetch.fsckObjects', 'true'], ['transfer.fsckObjects', 'yes'], ['receive.fsckObjects', 'on'], ['core.protectHFS', '1'],
    ['core.protectNTFS', 'true'], ['push.default', 'nothing'], ['receive.denyNonFastForwards', 'true'], ['receive.denyDeletes', 'true'],
    ['core.safecrlf', 'true'], ['merge.verifySignatures', 'true'], ['pull.ff', 'only'], ['merge.ff', 'only'], ['fsck.badDate', 'error'],
    ['fetch.fsck.badDate', 'error'], ['receive.fsck.badDate', 'error'], ['receive.denyCurrentBranch', 'refuse'],
    ['receive.denyDeleteCurrent', 'refuse'], ['apply.whitespace', 'error'],
    ['receive.maxInputSize', '20m'], ['transfer.credentialsInUrl', 'die'], ['core.checkRoundtripEncoding', 'SHIFT-JIS, EUC-JP'],
    ['core.checkRoundtripEncoding', 'EUC-JP'], ['core.safecrlf', 'warn'], ['apply.whitespace', 'warn'], ['transfer.credentialsInUrl', 'warn'],
    ['extensions.preciousObjects', 'true'], ['gc.pruneExpire', 'never'], ['gc.worktreePruneExpire', 'never'], ['gc.reflogExpire', 'never'],
    ['gc.reflogExpireUnreachable', 'false'], ['gc.refs/stash.reflogExpire', 'never'], ['gc.refs/remotes/*.reflogExpireUnreachable', 'never'],
    ['gc.rerereResolved', 'never'], ['gc.rerereUnresolved', 'never'], ['gc.cruftPacks', 'true'], ['maintenance.auto', 'false'],
    ['fetch.prune', 'false'], ['fetch.pruneTags', 'false'], ['core.fsync', 'all'], ['core.fsyncObjectFiles', 'true'], ['core.fsyncMethod', 'fsync'],
    ['core.warnAmbiguousRefs', 'true'], ['clean.requireForce', 'true'], ['push.useForceIfIncludes', 'true'], ['push.recurseSubmodules', 'check'],
    ['rebase.missingCommitsCheck', 'error']];
  // A value of the same key with which git keeps less or says less; `false` where none is named.
  const weaker = { 'push.default': 'current', 'apply.whitespace': 'nowarn', 'receive.maxInputSize': '0', 'transfer.credentialsInUrl': 'allow',
    'core.checkRoundtripEncoding': '', 'gc.pruneExpire': 'now', 'gc.worktreePruneExpire': 'now', 'gc.reflogExpire': 'now',
    'gc.refs/stash.reflogExpire': 'now', 'gc.refs/remotes/*.reflogExpireUnreachable': 'now', 'gc.rerereResolved': '0', 'gc.rerereUnresolved': '0',
    // 30 days is git's own default here, so it loosens nothing; `now` does.
    'gc.reflogExpireUnreachable': 'now',
    'maintenance.auto': 'true', 'fetch.prune': 'true', 'fetch.pruneTags': 'true', 'core.fsync': 'none', 'core.fsyncMethod': 'writeout-only',
    'push.recurseSubmodules': 'no', 'rebase.missingCommitsCheck': 'ignore' };
  const lane = () => {
    const dir = join(base, 'lane');
    git(['init', '--quiet', '--initial-branch=main', dir], base);
    return dir;
  };
  const valuesOf = (dir, key) => spawnSync('git', ['config', '--local', '--get-all', key], { cwd: dir, encoding: 'utf8' }).stdout.trim();
  const listing = (dir) => git(['config', '--show-scope', '--includes', '--null', '--list'], dir);
  // The five points of the ruling on d553f838, and settings that are on no list.
  const ruled = [['commit.gpgSign', 'true'], ['tag.gpgSign', 'true'], ['push.gpgSign', 'true'], ['push.gpgSign', 'if-asked'],
    ['receive.hideRefs', 'refs/heads/held'], ['uploadpack.hideRefs', 'refs/heads/held'], ['transfer.hideRefs', 'refs/heads/held'],
    ['gc.reflogExpire', '400.days'], ['gc.pruneExpire', '90.days.ago'], ['gc.rerereResolved', '365'],
    ['push.recurseSubmodules', 'on-demand'], ['receive.certNonceSeed', 'made-up-seed'], ['gc.packRefs', 'never'], ['made.up', 'x'],
    // What these say may be stricter than git's default, so they aren't taken out either.
    ['branch.main.mergeOptions', '--ff-only'], ['receive.procReceiveRefs', 'refs/for'], ['core.sharedRepository', '0600'],
    ['fsck.extraHeaderEntry', 'warn'], ['fetch.fsck.extraHeaderEntry', 'warn'], ['receive.fsck.extraHeaderEntry', 'warn'],
    ['core.fsync', 'none,all'], ['core.fsync', 'none, committed'], ['core.fsync', 'all,-reference']];
  it.each([...kept, ...ruled])('%s = %s is still there afterwards', (key, value) => {
    const dir = lane();
    git(['config', key, value], dir);
    scrubRiskyLaneConfig(dir, { strict: true });
    expect(valuesOf(dir, key)).toBe(value);
    // Not on the lane's list, so the lane is not used by a step that asks for a clean one.
    expect(namesLanePrograms(listing(dir))).toBe(true);
  });
  it('keeps every value of a key that has several', () => {
    const dir = lane();
    for (const value of ['refs/heads/one', 'refs/heads/two']) git(['config', '--add', 'receive.hideRefs', value], dir);
    scrubRiskyLaneConfig(dir, { strict: true });
    expect(valuesOf(dir, 'receive.hideRefs')).toBe('refs/heads/one\nrefs/heads/two');
  });
  it('keeps a hidden-ref list whole when one entry shows a ref again', () => {
    const dir = lane();
    for (const value of ['!refs/heads/held', 'refs/heads/two']) git(['config', '--add', 'uploadpack.hideRefs', value], dir);
    scrubRiskyLaneConfig(dir, { strict: true });
    expect(valuesOf(dir, 'uploadpack.hideRefs')).toBe('!refs/heads/held\nrefs/heads/two');
    expect(namesLanePrograms(listing(dir))).toBe(true);
  });
  it.each(['core.sshCommand', 'core.fsmonitor', 'core.pager', 'core.alternateRefsCommand', 'core.attributesFile', 'core.checkStat',
    'core.ignoreStat', 'core.autocrlf', 'core.eol', 'core.editor', 'core.askPass', 'core.gitProxy', 'init.templateDir',
    'pager.log', 'difftool.x.cmd', 'mergetool.x.cmd', 'guitool.x.cmd', 'browser.x.cmd', 'man.x.cmd', 'sendemail.sendmailCmd', 'instaweb.httpd',
    'tar.zip.command', 'lfs.url', 'lfs.pushurl', 'lfs.customtransfer.x.path', 'lfs.extension.x.clean', 'diff.external', 'diff.submodule',
    'diff.x.command', 'diff.x.textconv', 'sequence.editor', 'interactive.diffFilter', 'uploadpack.packObjectsHook',
    'submodule.recurse', 'submodule.x.update', 'extensions.partialClone', 'fetch.bundleURI', 'transfer.bundleURI',
    'fetch.recurseSubmodules', 'fetch.all', 'gc.repackFilter', 'gc.repackFilterTo', 'remote.pushDefault', 'remote.origin.push',
    'remote.origin.mirror', 'remote.origin.pushurl', 'remote.origin.proxy', 'checkout.defaultRemote', 'push.pushOption', 'branch.main.pushRemote',
    'fsck.skipList', 'receive.fsck.skipList', 'credential.helper', 'merge.x.driver', 'gpg.program',
    'trailer.x.command', 'gc.recentObjectsHook', 'http.proxy', 'url.x.insteadOf', 'protocol.allow', 'include.path', 'includeIf.x.path',
    'filter.x.clean', 'alias.x', 'hook.x.command'])('%s is taken out', (key) => {
    const dir = lane();
    git(['config', key, key === 'push.pushOption' ? 'ci.skip' : 'true'], dir);
    expect(scrubRiskyLaneConfig(dir, { strict: true }).kept).toEqual([]);
    expect(valuesOf(dir, key)).toBe('');
  });
  it('receive.certNonceSlop stays as it is, and the lane is not used while it is there', () => {
    const dir = lane();
    git(['config', 'receive.certNonceSlop', '0'], dir);
    scrubRiskyLaneConfig(dir, { strict: true });
    expect(valuesOf(dir, 'receive.certNonceSlop')).toBe('0');
    expect(unknownLaneSettings(listing(dir))).toEqual(['receive.certnonceslop']);
  });
  // The second reading of bb44b8b9: a rewrite with an empty base, and proxy and TLS settings, also with an address in the key.
  it.each([['url..insteadOf', 'https://'], ['url..pushInsteadOf', 'https://'], ['url.https://example.invalid/.insteadOf', 'nothing:'],
    ['http.proxy', 'http://127.0.0.1:9'], ['http.https://example.invalid/.proxy', 'http://127.0.0.1:9'], ['http.sslVerify', 'false'],
    ['http.https://example.invalid/.sslVerify', 'false'], ['http.sslCAInfo', 'made-up.pem'], ['remote.origin.proxy', 'http://127.0.0.1:9'],
  ])('%s is taken out, and the lane is not used while it is there', (key, value) => {
    const dir = lane();
    git(['config', key, value], dir);
    expect(riskyLaneConfig(listing(dir))).toHaveLength(1);
    expect(namesLanePrograms(listing(dir))).toBe(true);
    expect(unknownLaneSettings(listing(dir))).toEqual([]);
    scrubRiskyLaneConfig(dir, { strict: true });
    expect(valuesOf(dir, key)).toBe('');
  });
  it.each([
    ['a value in quotes with blanks', 'made.up', '"made up secret" with blanks', 'made.up'],
    ['a lowercase variable name', 'made.up', 'made_up_token=abc123', 'made.up'],
    ['a value over several lines', 'made.up', 'first-made-up\nsecond-made-up', 'made.up'],
    ['a value cut short', 'made.up', '"made-up-cut', 'made.up'],
    ['a secret in the middle of the key', ['made.https://u', 'made-up-pass@host.invalid/.thing'].join(':'), 'x', 'made.*.thing'],
  ])('names the first and last part of an unknown key, never %s', (_name, key, value, shown) => {
    const names = unknownLaneSettings(`local\0${key}\n${value}\0`);
    expect(names).toEqual([shown]);
    expect(names.join()).not.toMatch(/made[-_ ]up[-_ ]|made-up-pass|secret/);
  });
  it('does not refuse a lane with what git and our tools write in its life', () => {
    const origin = join(base, 'origin.git');
    git(['init', '--quiet', '--bare', '--initial-branch=main', origin], base);
    const seed = join(base, 'seed');
    git(['clone', '--quiet', origin, seed], base);
    commit(seed, 'file.txt');
    git(['push', '--quiet', 'origin', 'main'], seed);
    const dir = join(base, 'life');
    git(['clone', '--quiet', '--reference', seed, origin, dir], base);
    git(['remote', 'set-url', 'origin', 'https://github.com/o/r.git'], dir);
    for (const [key, value] of [['gc.auto', '0'], ['core.hooksPath', '.githooks'], ['core.commitGraph', 'false'], ['user.name', 't'],
      ['user.email', 't@t.com'], ['remote.origin.gh-resolved', 'base'], ['branch.main.gh-merge-base', 'main'], ['branch.main.vscode-merge-base', 'origin/main'],
      ['lfs.repositoryformatversion', '0'], ['submodule.active', '.']]) git(['config', key, value], dir);
    for (const args of laneDietConfigOps()) git(args, dir);
    git(['remote', 'add', 'fork', 'https://github.com/o/fork.git'], dir);
    git(['checkout', '--quiet', '-b', 'lane/x.y', 'origin/main'], dir);
    git([...who, 'commit', '--quiet', '--allow-empty', '-m', 'work'], dir);
    git(['push', '--quiet', '-u', origin, 'HEAD'], dir);
    git(['branch', '--quiet', '--set-upstream-to=origin/main'], dir);
    git(['worktree', 'add', '--quiet', '--detach', join(base, 'tree')], dir);
    git(['sparse-checkout', 'set', '--cone', '--sparse-index', 'in'], dir);
    const before = listing(dir);
    expect(unknownLaneSettings(before)).toEqual([]);
    expect(namesLanePrograms(before)).toBe(false);
    expect(scrubRiskyLaneConfig(dir, { strict: true })).toEqual({ removed: [], kept: [] });
    expect(listing(dir)).toBe(before);
  });
  it.each([...[...new Set(kept.map(([key]) => key))].map((key) => [key, weaker[key] ?? (/fsck\./.test(key) ? 'ignore' : 'false')]),
    ['fetch.fsck.skipList', 'error'], ['core.fsync', '-reference'], ['core.fsync', 'none,-all'], ['core.fsync', ''], ['commit.gpgSign', 'false'], ['tag.gpgSign', 'false'],
    ['push.gpgSign', 'false'], ['core.trustctime', 'false'], ['status.showUntrackedFiles', 'no'], ['receive.certNonceSeed', ''],
    ['receive.denyCurrentBranch', 'updateInstead']])('%s = %s goes', (key, value) => {
    const dir = lane();
    git(['config', key, value], dir);
    expect(namesLanePrograms(listing(dir))).toBe(true);
    scrubRiskyLaneConfig(dir, { strict: true });
    expect(valuesOf(dir, key)).toBe('');
  });
  it('the last value of a key decides, as it does for git; a key without a value is switched on', () => {
    const dir = lane();
    for (const value of ['false', 'true']) git(['config', '--add', 'fetch.fsckObjects', value], dir);
    writeFileSync(join(dir, '.git', 'config'), `${readFileSync(join(dir, '.git', 'config'), 'utf8')}[transfer]\n\tfsckObjects\n`);
    scrubRiskyLaneConfig(dir, { strict: true });
    expect(git(['config', '--type=bool', 'fetch.fsckObjects'], dir)).toBe('true');
    expect(git(['config', '--type=bool', 'transfer.fsckObjects'], dir)).toBe('true');
    git(['config', '--add', 'fetch.fsckObjects', 'false'], dir);
    scrubRiskyLaneConfig(dir, { strict: true });
    expect(valuesOf(dir, 'fetch.fsckObjects')).toBe('');
  });
});

describe('a lane that cannot be read', () => {
  const POOL_SCRIPT = resolve(process.cwd(), 'scripts/lane-pool.mjs');
  let originDir; let referenceDir; let env; let one; let two;
  const run = (args) => {
    const r = spawnSync('node', [POOL_SCRIPT, ...args, `--origin=${originDir}`, `--reference=${referenceDir}`,
      '--name=readpool', '--branch=main', '--no-install'], { encoding: 'utf8', cwd: referenceDir, env, timeout: 30_000, killSignal: 'SIGKILL' });
    return { code: r.status ?? 1, text: `${r.stdout || ''}${r.stderr || ''}` };
  };

  beforeEach(() => {
    originDir = join(base, 'origin.git');
    referenceDir = join(base, 'reference');
    git(['init', '--quiet', '--bare', '--initial-branch=main', originDir], base);
    git(['clone', '--quiet', originDir, referenceDir], base);
    commit(referenceDir, 'file.txt');
    commit(referenceDir, 'in/a.txt');
    commit(referenceDir, 'out/b.txt');
    git(['push', '--quiet', 'origin', 'main'], referenceDir);
    mkdirSync(join(base, 'bin'));
    writeFileSync(join(base, 'bin', 'claude'), '#!/bin/sh\necho "[]"\n', { mode: 0o755 });
    writeFileSync(join(base, 'bin', 'lsof'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    env = withGhStub({ ...process.env, LANE_POOL_ROOT: join(base, 'pool'), HOME: base, PATH: `${join(base, 'bin')}:${process.env.PATH}` });
    expect(run(['provision', '--count=2']).code).toBe(0);
    one = join(base, 'pool', 'readpool', 'lane-1');
    two = join(base, 'pool', 'readpool', 'lane-2');
  });

  /** A folded folder entry in the index: whether it holds a repository cannot be told without opening it. */
  const foldIndex = () => {
    git(['sparse-checkout', 'init', '--cone', '--sparse-index'], two);
    git(['sparse-checkout', 'set', 'in'], two);
    expect(nestedRepositoryState(two, laneGitHardeningEnv(env))).toBe('unreadable');
  };

  // trim keeps a lane with edits whatever its index says, so there the lane is otherwise clean.
  it.each([
    ['acquire --force', ['acquire', '--lane=2', '--force', '--session=second'], 'edited\n'],
    ['refresh --force', ['refresh', '--lane=2', '--force'], 'edited\n'],
    ['reclaim --override', ['reclaim', '--lane=2', '--override', '--reason=test'], 'edited\n'],
    ['trim', ['trim', '--max=0'], 'file.txt\n'],
  ])('%s leaves the files, the head and the lane', (name, args, content) => {
    foldIndex();
    writeFileSync(join(two, 'file.txt'), content);
    if (name !== 'trim') writeFileSync(join(two, 'only-here.txt'), 'only here\n');
    const head = git(['rev-parse', 'HEAD'], two);
    commit(referenceDir, 'next.txt');
    git(['push', '--quiet', 'origin', 'main'], referenceDir);
    const r = run(args);
    expect(existsSync(two), r.text).toBe(true);
    expect(readFileSync(join(two, 'file.txt'), 'utf8'), r.text).toBe(content);
    expect(existsSync(join(two, 'only-here.txt')), r.text).toBe(name !== 'trim');
    expect(git(['rev-parse', 'HEAD'], two), r.text).toBe(head);
  });

  const whois = () => whoisForLane({
    poolDir: join(base, 'pool', 'readpool'), laneNum: 2, branchRef: 'origin/main', ghRepo: null, transcriptTouches: [],
    agents: [], nowMs: Date.now(), ttlMs: 60_000, listingCache: new Map(), prCache: new Map(),
  });

  it.each([
    ['holds a nested repository', () => {
      git(['init', '--quiet', '--initial-branch=main', join(two, 'sub')], two);
      commit(join(two, 'sub'), 'inner.txt');
      git(['add', 'sub'], two);
      git([...who, 'commit', '--quiet', '-m', 'holds a repository'], two);
      git(['push', '--quiet', 'origin', 'HEAD:main'], two);
      git(['fetch', '--quiet', 'origin'], two);
      writeFileSync(join(two, 'sub', 'only-here.txt'), 'only here\n');
    }],
    ['has an index that cannot be told', () => { foldIndex(); writeFileSync(join(two, 'only-here.txt'), 'only here\n'); }],
  ])('is not called safe by whois when it %s', (_name, make) => {
    expect(whois().preserved).toBe(true);
    make();
    const report = whois();
    expect(report.preserved).toBe(false);
    expect(report.verdict).toBe('finished-needs-review');
    expect(report.reason).toContain('cannot be read');
  });

  /** Each way another repository can sit in lane 2, with a commit of its own; the lane reads clean except `loose`. */
  const inner = (dir) => {
    git(['init', '--quiet', '--initial-branch=main', dir], base);
    commit(dir, 'only-here.txt');
    return join(dir, 'only-here.txt');
  };
  const ignored = () => { writeFileSync(join(two, '.git', 'info', 'exclude'), 'tmp/\n'); mkdirSync(join(two, 'tmp'), { recursive: true }); };
  const held = {
    'in the index as a nested repository': () => {
      const file = inner(join(two, 'sub'));
      git(['add', 'sub'], two);
      git([...who, 'commit', '--quiet', '-m', 'holds a repository'], two);
      git(['push', '--quiet', 'origin', 'HEAD:main'], two);
      git(['fetch', '--quiet', 'origin'], two);
      return file;
    },
    loose: () => inner(join(two, 'loose')),
    'under an ignored path': () => { ignored(); return inner(join(two, 'tmp', 'loose')); },
    'a deinitialised submodule stored in .git/modules': () => {
      const source = join(base, 'submodule-source');
      inner(source);
      git(['-c', 'protocol.file.allow=always', 'submodule', 'add', '--quiet', source, 'sub'], two);
      git([...who, 'commit', '--quiet', '-am', 'holds a submodule'], two);
      git(['push', '--quiet', 'origin', 'HEAD:main'], two);
      git(['fetch', '--quiet', 'origin'], two);
      commit(join(two, 'sub'), 'local-commit.txt');
      git(['submodule', 'deinit', '--force', 'sub'], two);
      expect(readdirSync(join(two, 'sub'))).toEqual([]);
      expect(nestedRepositoryState(two, laneGitHardeningEnv(env))).toBeNull();
      return join(two, '.git', 'modules', 'sub', 'HEAD');
    },
    bare: () => {
      ignored();
      const bare = join(two, 'tmp', 'bare.git');
      git(['clone', '--quiet', '--bare', originDir, bare], base);
      return join(bare, 'HEAD');
    },
    'a worktree of another repository': () => {
      ignored();
      const other = join(base, 'other');
      inner(other);
      git(['worktree', 'add', '--quiet', '-b', 'side', join(two, 'tmp', 'tree')], other);
      return join(two, 'tmp', 'tree', 'only-here.txt');
    },
  };

  it.each([['remove', ['remove', '--lane=2']], ['trim', ['trim', '--max=1']]].flatMap(([command, args]) =>
    Object.keys(held).map((kind) => [command, kind, args])))('%s keeps a lane that holds another repository: %s', (command, kind, args) => {
    const file = held[kind]();
    const r = run(args);
    if (kind === 'a deinitialised submodule stored in .git/modules') {
      // Both say why; `trim` looks for unsaved work first.
      expect(r.text).toContain(command === 'trim'
        ? 'a submodule repository in the git folder is not proven saved elsewhere'
        : 'it holds stored submodule repositories (.git/modules)');
    }
    expect(existsSync(file), r.text).toBe(true);
    expect(existsSync(join(two, '.git')), r.text).toBe(true);
  });

  it('trim still removes a lane whose only other work tree is one of its own', () => {
    git(['worktree', 'add', '--quiet', '--detach', join(two, '.claude', 'worktrees', 'mine')], two);
    writeFileSync(join(two, '.git', 'info', 'exclude'), '.claude/\n');
    const r = run(['trim', '--max=1']);
    expect(existsSync(two), r.text).toBe(false);
  });

  it.each([['remove', ['remove', '--lane=2']], ['trim', ['trim', '--max=1']]])('%s keeps a lane that got a repository after it was judged', async (_name, args) => {
    ignored();
    const barrier = join(base, 'barrier');
    const child = spawn('node', [POOL_SCRIPT, ...args, `--origin=${originDir}`, `--reference=${referenceDir}`, '--name=readpool', '--branch=main', '--no-install'],
      { cwd: referenceDir, env: { ...env, LANE_POOL_TRIM_TEST_BARRIER: barrier }, stdio: 'ignore' });
    const done = new Promise((settle) => child.on('close', settle));
    await vi.waitFor(() => expect(existsSync(`${barrier}.ready`)).toBe(true), { timeout: 25_000, interval: 50 });
    const file = inner(join(two, 'tmp', 'late'));
    writeFileSync(`${barrier}.go`, '');
    await done;
    expect(existsSync(file)).toBe(true);
  }, 60_000);

  it('is not handed out with a setting that is not on its list, which stays and is named without its value', () => {
    git(['config', 'commit.gpgSign', 'true'], two);
    git(['config', 'made.up', 'made-up-secret value'], two);
    const r = run(['acquire', '--lane=2', '--session=second']);
    expect(r.code, r.text).not.toBe(0);
    expect(r.text).toContain('commit.gpgsign, made.up');
    expect(r.text).not.toContain('made-up-secret');
    expect(git(['config', 'made.up'], two)).toBe('made-up-secret value');
    expect(existsSync(two)).toBe(true);
  });

  // A reset writes the branch's remote itself; a hand-out without one does not.
  it.each([
    ['branch.main.pushRemote', 'evil', []],
    ['branch.main.remote', 'evil', ['--no-reset']],
    ['remote.pushDefault', 'evil', []],
    ['remote.origin.pushurl', 'https://evil.invalid/x.git', []],
  ])('after acquire a plain push goes to the pool, with %s left in the lane', (key, value, extra) => {
    git(['config', 'remote.evil.url', 'https://evil.invalid/x.git'], two);
    git(['config', key, value], two);
    const r = run(['acquire', '--lane=2', '--session=second', ...extra]);
    expect(r.code, r.text).toBe(0);
    commit(two, 'pushed-by-the-holder.txt');
    git(['-c', 'push.default=current', 'push', '--quiet'], two);
    expect(git(['--git-dir', originDir, 'rev-parse', 'main'], base)).toBe(git(['rev-parse', 'HEAD'], two));
  });

  it('stays out of the automatic passes when it was kept and can no longer be read', () => {
    expect(run(['keep', '--lane=2', '--reason=mine']).code).toBe(0);
    expect(whois()).toMatchObject({ kept: true, keepUnverified: false });
    foldIndex();
    const row = whois();
    expect(row).toMatchObject({ kept: false, keepUnverified: true, unread: true, verdict: 'finished-needs-review' });
    expect(lanesNeedingDecision({ lanes: [row] })).toEqual([]);
    expect(lanesNeedingDecision({ lanes: [{ ...row, keepUnverified: false }] })).toMatchObject([{ unread: true }]);
    expect(planSalvageCandidates([row])).toEqual([]);
    expect(planSalvageCandidates([{ ...row, keepUnverified: false }])).toHaveLength(1);
    const reclaimLane = vi.fn(() => ({ reclaimed: false }));
    const report = { lanes: [{ ...row, verdict: 'finished-reclaimable' }], branch: 'origin/main' };
    expect(reclaimFinishedLanes({ whois: report, reclaimLane, dryRun: true, reclaimPreserved: true })).toEqual([]);
    expect(reclaimLane).not.toHaveBeenCalled();
  });

  it('is left alone by verify-lane when its settings put its work tree elsewhere', () => {
    git(['config', 'core.worktree', one], two);
    const names = () => [readdirSync(join(one, '.git')).sort(), readdirSync(join(two, '.git')).sort()];
    const before = names();
    const r = spawnSync('node', [resolve(process.cwd(), 'scripts/verify-lane.mjs'), 'request', `--repo=${two}`], { encoding: 'utf8', env, timeout: 30_000 });
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(2);
    expect(r.stderr).toContain('work tree of this clone is another folder');
    expect(names()).toEqual(before);
  });
});
