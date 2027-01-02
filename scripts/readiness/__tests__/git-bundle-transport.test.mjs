// @vitest-environment node
/** R593: remote.transport=git-bundle - verified bundle ships a real worktree to Forge; default stays rsync. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { routeNeedsGit } from '../needs-git-route.mjs';
import { detectTestNeedsGit, runRemote, safeFallbackDetail } from '../remote-exec.mjs';
import { materializeWorktree, mirrorReadOnlyForSlots, validBundleEvidence, readMainFetchAge, BUNDLE_MAIN_MAX_AGE_CEILING_MS } from '../forge-exec-bases.mjs';
import { manifestWire, digestManifest } from '../forge-exec-manifest.mjs';
import { planBundle, bundleEvidence, resolveTransport, runnerSupportsBundle, capabilityRecord, capabilityAdvertisesBundle, capabilityBundleVerdict, scanBundleRange, mainFreshness, MAIN_MAX_AGE_CEILING_MS } from '../remote-git-bundle.mjs';
import { runWithRemoteDecision, decideRemote, resolveAdmissionPolicy, readRunnerBundleCapability, writeRunnerCapabilities } from '../heavy-admission.mjs';

// These tests start git or node: on a busy machine one can take more than the default of 5 seconds.
vi.setConfig({ testTimeout: 20_000 });

const ident = ['-c', 'user.name=Fixture', '-c', 'user.email=f@example.invalid'];
const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
const exec = async ({ file, args, cwd, input }) => {
  const r = spawnSync(file, args, { cwd, input, timeout: 30_000, killSignal: 'SIGKILL' });
  return { code: r.status ?? 254, stdout: r.stdout ?? Buffer.alloc(0), stderr: r.stderr ?? Buffer.alloc(0) };
};
const hash = (text) => createHash('sha256').update(text).digest('hex');

let root, lane, runnerMain, tip, work, container, spy;
// Every test gets its OWN fresh mkdtemp. The hook builds with locals and publishes the shared names only when it is
// still the latest hook, so a hook that outlives its timeout under load can never touch the next test's directory
// (that overlap was the shared `<root>/snapshot` EEXIST seen in CI shard 7). afterEach removes every root made.
const made = []; let hookGen = 0;
beforeEach(async () => {
  const gen = ++hookGen;
  const r = mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'gbt-')); made.push(r);
  const source = join(r, 'public');
  await fs.mkdir(source);
  git(source, 'init', '-b', 'main');
  await fs.writeFile(join(source, 'tracked.txt'), 'base');
  git(source, 'add', '.'); git(source, ...ident, 'commit', '-m', 'public');
  const main = git(source, 'rev-parse', 'HEAD');
  git(r, 'clone', '--bare', source, join(r, 'repo.git'));
  git(join(r, 'repo.git'), 'update-ref', 'refs/remotes/origin/main', main);
  const laneDir = join(r, 'lane');
  git(r, 'clone', source, laneDir);
  await fs.writeFile(join(laneDir, 'tracked.txt'), 'changed');
  git(laneDir, 'add', '.'); git(laneDir, ...ident, 'commit', '-m', 'wip');
  const head = git(laneDir, 'rev-parse', 'HEAD');
  const snap = join(r, 'snapshot'), box = join(r, 'container');
  await fs.mkdir(snap); await fs.mkdir(join(box, 'bundle'), { recursive: true });
  await fs.writeFile(join(snap, 'tracked.txt'), 'changed');
  await fs.writeFile(join(r, 'main-fetched.json'), JSON.stringify({ sha: main, fetchedAtMs: Date.now() }));
  if (gen !== hookGen) return;
  root = r; lane = laneDir; runnerMain = main; tip = head; work = snap; container = box; spy = [];
});
afterEach(() => { for (const r of made.splice(0)) rmSync(r, { recursive: true, force: true }); });

const manifestFor = (head) => {
  const manifest = { ...manifestWire({ entries: [{ path: Buffer.from('tracked.txt'), sha256: hash('changed'), executable: false, tracked: true }], excluded: [] }), git: { head } };
  return { manifest, manifestDigest: digestManifest(manifest) };
};
const run = async ({ head = tip, bundle, runnerBase = runnerMain, sharedClone = true, mutate } = {}) => {
  const dir = join(root, 'out'); await fs.mkdir(dir, { recursive: true });
  const plan = await planBundle({ cwd: lane, head: tip, runnerBase, exec, directory: dir });
  if (plan.file) await fs.copyFile(plan.file, join(container, 'bundle', 'git.bundle'));
  if (mutate) await mutate(join(container, 'bundle', 'git.bundle'));
  const evidence = { maxMainAgeMs: 600000, ...(bundle ?? bundleEvidence(plan)) };
  const { manifest, manifestDigest } = manifestFor(head);
  const spied = async (call) => { spy.push(call.args); return exec(call); };
  await materializeWorktree({ work, root, head, manifest, manifestDigest, exec: spied, sharedClone,
    bundle: { ...evidence, file: join(container, 'bundle', 'git.bundle') } });
  return plan;
};

describe('R593 bundle ingest on the runner', () => {
  it.each(['matching', 'retargeted', 'missing-alias', 'extra-alias'])('stages only safe HEAD symlinks with matching projected aliases (%s)', async (projection) => {
    // Store arbitrary targets as Git blobs so even NUL/newline refusals are
    // tested without ever creating or following a filesystem symlink.
    const links = [
      ['.claude/agent-memory', '.././agent-memory-src/../agent-memory-src', false],
      // Each guard gets its own link whose target would match the projected
      // `agent-memory-src` directory if that guard were removed.
      ['absolute', '/agent-memory-src', false],
      ['escaping', '../agent-memory-src', false],
      ['nested/escaping', '../../agent-memory-src', false],
      ['newline', 'agent-memory-src\n/../agent-memory-src', false],
      ['nul', 'agent-memory-src\0/../agent-memory-src', false],
      ['carriage-return', 'agent-memory-src\r/../agent-memory-src', false],
      // No projected entry anywhere under or at the target: both alias checks pass vacuously.
      ['dangling', 'nowhere', null],
      // An empty target resolves to the link's parent, so it must sit inside the projected directory.
      ['agent-memory-src/empty', '', false],
      ['no-alias', 'agent-memory-src', null],
      ['prefix-only', 'agent-memory-src', null],
      ['tracked-alias', 'agent-memory-src', true],
    ];
    const entries = [{ path: Buffer.from('tracked.txt'), sha256: hash('changed'), executable: false, tracked: true }];
    const oids = new Map();
    for (const [name, target, tracked] of links) {
      const oid = (await exec({ file: 'git', args: ['hash-object', '-w', '--stdin'], cwd: lane, input: target })).stdout.toString().trim();
      oids.set(name, oid);
      git(lane, 'update-index', '--add', '--cacheinfo', `120000,${oid},${name}`);
      if (tracked === null) continue;
      const alias = `${name}/file.md`;
      await fs.mkdir(join(work, name), { recursive: true });
      await fs.writeFile(join(work, alias), 'projected');
      entries.push({ path: Buffer.from(alias), sha256: hash('projected'), executable: false, tracked });
    }
    const addFile = async (path, content, tracked) => {
      await fs.mkdir(join(work, path, '..'), { recursive: true });
      await fs.writeFile(join(work, path), content);
      entries.push({ path: Buffer.from(path), sha256: hash(content), executable: false, tracked });
    };
    // `agent-memory-src/empty` is a nested HEAD link inside the bridge target. The client
    // projects links transitively, so its content also appears under the bridge alias.
    await addFile('.claude/agent-memory/empty/file.md', 'projected', false);
    await addFile('agent-memory-src/file.md', projection === 'retargeted' ? 'old target' : 'projected', true);
    if (projection === 'retargeted') await addFile('different-src/file.md', 'projected', true);
    if (projection === 'missing-alias') await addFile('agent-memory-src/extra.md', 'extra', true);
    if (projection === 'extra-alias') await addFile('.claude/agent-memory/extra.md', 'extra', false);
    await fs.writeFile(join(work, 'prefix-only-extra'), 'projected');
    entries.push({ path: Buffer.from('prefix-only-extra'), sha256: hash('projected'), executable: false, tracked: false });
    git(lane, ...ident, 'commit', '-qm', 'HEAD links');
    if (projection === 'retargeted') {
      await fs.mkdir(join(lane, '.claude'), { recursive: true });
      await fs.symlink('../different-src', join(lane, '.claude/agent-memory'));
      git(lane, 'add', '--', '.claude/agent-memory');
    }
    const head = git(lane, 'rev-parse', 'HEAD');
    // Seed a local mirror with this verified HEAD; mode=none avoids widening
    // the bundle-range policy, which continues to refuse new symlinks.
    await fs.rm(join(root, 'repo.git'), { recursive: true, force: true });
    git(root, 'clone', '--bare', lane, join(root, 'repo.git'));
    git(join(root, 'repo.git'), 'update-ref', 'refs/remotes/origin/main', runnerMain);
    entries.sort((a, b) => Buffer.compare(a.path, b.path));
    const manifest = { ...manifestWire({ entries, excluded: [] }), git: { head } };
    await materializeWorktree({ work, root, head, manifest, manifestDigest: digestManifest(manifest),
      bundle: { mode: 'none', maxMainAgeMs: 600000 } });
    const stagedLink = git(work, 'ls-files', '--stage', '--', '.claude/agent-memory');
    if (projection === 'matching') expect(stagedLink).toBe(`120000 ${oids.get('.claude/agent-memory')} 0\t.claude/agent-memory`);
    else expect(stagedLink).toBe('');
    for (const [name] of links.slice(1)) {
      const staged = git(work, 'ls-files', '--stage', '--', name);
      expect(staged, name).not.toMatch(/^120000 /m);
    }
    expect((await fs.lstat(join(work, '.claude/agent-memory'))).isDirectory()).toBe(true);
    expect(await fs.readFile(join(work, '.claude/agent-memory/file.md'), 'utf8')).toBe('projected');
  });
  it('does not restore a HEAD symlink the client replaced with a real directory holding tracked files', async () => {
    // HEAD: `alias -> src` plus tracked `src/copied.md`. The client removed the
    // link and added a real, tracked `alias/new.md`; the untracked projection
    // `alias/copied.md` still mirrors `src/copied.md`, so alias matching alone passes.
    const oid = (await exec({ file: 'git', args: ['hash-object', '-w', '--stdin'], cwd: lane, input: 'src' })).stdout.toString().trim();
    git(lane, 'update-index', '--add', '--cacheinfo', `120000,${oid},alias`);
    const entries = [{ path: Buffer.from('tracked.txt'), sha256: hash('changed'), executable: false, tracked: true }];
    for (const [path, content, tracked] of [['src/copied.md', 'copied', true], ['alias/copied.md', 'copied', false], ['alias/new.md', 'new', true]]) {
      await fs.mkdir(join(work, path, '..'), { recursive: true });
      await fs.writeFile(join(work, path), content);
      entries.push({ path: Buffer.from(path), sha256: hash(content), executable: false, tracked });
    }
    await fs.mkdir(join(lane, 'src'), { recursive: true });
    await fs.writeFile(join(lane, 'src/copied.md'), 'copied');
    git(lane, 'add', '--', 'src/copied.md');
    git(lane, ...ident, 'commit', '-qm', 'HEAD alias');
    const head = git(lane, 'rev-parse', 'HEAD');
    await fs.rm(join(root, 'repo.git'), { recursive: true, force: true });
    git(root, 'clone', '--bare', lane, join(root, 'repo.git'));
    git(join(root, 'repo.git'), 'update-ref', 'refs/remotes/origin/main', runnerMain);
    entries.sort((a, b) => Buffer.compare(a.path, b.path));
    const manifest = { ...manifestWire({ entries, excluded: [] }), git: { head } };
    await materializeWorktree({ work, root, head, manifest, manifestDigest: digestManifest(manifest),
      bundle: { mode: 'none', maxMainAgeMs: 600000 } });
    const staged = git(work, 'ls-files', '--stage');
    expect(staged).toMatch(/^100644 [0-9a-f]+ 0\talias\/new\.md$/m);
    expect(staged).not.toMatch(/^120000 [0-9a-f]+ 0\talias$/m);
  });
  it.each([['transitive', true, false], ['missing-nested-alias', false, false], ['executable-bit-mismatch', true, true]])('compares projections of nested HEAD links and modes in the alias checks (%s)', async (_name, complete, modeDiffers) => {
    // HEAD: `alias -> src`, `src/nested -> ../inner`, tracked src/keep.md, inner/extra.md.
    // The client retargeted `alias` (to new-src, same keep.md bytes) without committing.
    // Its manifest then lacks `alias/nested/extra.md`, so alias is unproven; a client
    // that really kept alias -> src projects it transitively and alias is restored.
    const blob = async (text) => (await exec({ file: 'git', args: ['hash-object', '-w', '--stdin'], cwd: lane, input: text })).stdout.toString().trim();
    const aliasOid = await blob('src'), nestedOid = await blob('../inner');
    git(lane, 'update-index', '--add', '--cacheinfo', `120000,${aliasOid},alias`);
    git(lane, 'update-index', '--add', '--cacheinfo', `120000,${nestedOid},src/nested`);
    const files = [['src/keep.md', 'keep', true], ['inner/extra.md', 'extra', true], ['new-src/keep.md', 'keep', true],
      ['alias/keep.md', 'keep', false], ['src/nested/extra.md', 'extra', false]];
    if (complete) files.push(['alias/nested/extra.md', 'extra', false]);
    const entries = [{ path: Buffer.from('tracked.txt'), sha256: hash('changed'), executable: false, tracked: true }];
    for (const [path, content, tracked] of files) {
      await fs.mkdir(join(work, path, '..'), { recursive: true });
      await fs.writeFile(join(work, path), content);
      // Same bytes, but the projected alias claims the executable bit its source lacks.
      entries.push({ path: Buffer.from(path), sha256: hash(content), executable: modeDiffers && path === 'alias/keep.md', tracked });
      if (tracked) { await fs.mkdir(join(lane, path, '..'), { recursive: true }); await fs.writeFile(join(lane, path), content); git(lane, 'add', '--', path); }
    }
    git(lane, ...ident, 'commit', '-qm', 'HEAD nested links');
    const head = git(lane, 'rev-parse', 'HEAD');
    await fs.rm(join(root, 'repo.git'), { recursive: true, force: true });
    git(root, 'clone', '--bare', lane, join(root, 'repo.git'));
    git(join(root, 'repo.git'), 'update-ref', 'refs/remotes/origin/main', runnerMain);
    entries.sort((a, b) => Buffer.compare(a.path, b.path));
    const manifest = { ...manifestWire({ entries, excluded: [] }), git: { head } };
    await materializeWorktree({ work, root, head, manifest, manifestDigest: digestManifest(manifest),
      bundle: { mode: 'none', maxMainAgeMs: 600000 } });
    const staged = git(work, 'ls-files', '--stage');
    expect(staged).toMatch(new RegExp(`^120000 ${nestedOid} 0\\tsrc/nested$`, 'm'));
    if (complete && !modeDiffers) expect(staged).toMatch(new RegExp(`^120000 ${aliasOid} 0\\talias$`, 'm'));
    else expect(staged).not.toMatch(/^120000 [0-9a-f]+ 0\talias$/m);
  });
  it('fetches a verified incremental bundle into a per-run clone and checks out the exact tip', async () => {
    const plan = await run();
    expect(plan.mode).toBe('incremental');
    expect(git(work, 'rev-parse', 'HEAD')).toBe(tip);
    // No network fetch from the public origin in bundle mode.
    expect(spy.some(a => a.includes('fetch') && a.includes('origin'))).toBe(false);
  });
  it('a missing base falls back to a full bundle that still verifies', async () => {
    const plan = await run({ runnerBase: 'f'.repeat(40) });
    expect(plan.mode).toBe('full');
    expect(git(work, 'rev-parse', 'HEAD')).toBe(tip);
  });
  it('ships no bundle when Forge already has the tip', async () => {
    await fs.writeFile(join(work, 'tracked.txt'), 'changed');
    const dir = join(root, 'out2'); await fs.mkdir(dir);
    const plan = await planBundle({ cwd: lane, head: runnerMain, runnerBase: runnerMain, exec, directory: dir });
    expect(plan).toEqual({ mode: 'none', tip: runnerMain, warnings: [] });
  });
  it('refuses a bundle whose tip is not the manifest-bound head', async () => {
    await expect(run({ head: runnerMain })).rejects.toMatchObject({ code: 'git-head-unavailable' });
    expect(existsSync(join(work, '.git'))).toBe(false);
  });
  it('refuses when the mirror has no refreshed public main (no cached local main fallback)', async () => {
    git(join(root, 'repo.git'), 'update-ref', '-d', 'refs/remotes/origin/main');
    await expect(run()).rejects.toMatchObject({ code: 'git-head-unavailable' });
  });
  it('refuses a corrupt bundle (digest mismatch)', async () => {
    await expect(run({ mutate: async file => { const b = await fs.readFile(file); b[b.length - 5] ^= 0xff; await fs.writeFile(file, b); } }))
      .rejects.toMatchObject({ code: 'git-head-unavailable' });
    expect(existsSync(join(work, '.git'))).toBe(false);
  });
  it('refuses a corrupt bundle even when the attacker also fixes the digest (git bundle verify)', async () => {
    const garbage = Buffer.from('# v2 git bundle\n' + `${tip} HEAD\n\nPACK-not-a-pack`);
    await expect(run({ mutate: file => fs.writeFile(file, garbage), bundle: { mode: 'incremental', sha256: createHash('sha256').update(garbage).digest('hex'), bytes: garbage.length } }))
      .rejects.toMatchObject({ code: 'git-head-unavailable' });
  });
  it('refuses a size mismatch and invalid evidence', async () => {
    await expect(run({ bundle: { mode: 'incremental', sha256: 'a'.repeat(64), bytes: 1 } })).rejects.toMatchObject({ code: 'git-head-unavailable' });
    expect(validBundleEvidence({ mode: 'weird' })).toBe(false);
    expect(validBundleEvidence({ mode: 'full', sha256: 'zz', bytes: 5 })).toBe(false);
    expect(validBundleEvidence({ mode: 'none' })).toBe(true);
  });
  it('uses --shared only while repo.git is not writable by slot users, else --no-local copies', async () => {
    const mirror = join(root, 'repo.git');
    await fs.chmod(mirror, 0o755);
    expect(await mirrorReadOnlyForSlots(mirror)).toBe(true);
    await run();
    expect(spy.find(a => a.includes('clone'))).toContain('--shared');
    spy = []; await fs.rm(join(work, '.git'), { recursive: true, force: true });
    await fs.chmod(join(mirror, 'objects'), 0o777);
    expect(await mirrorReadOnlyForSlots(mirror)).toBe(false);
    await run();
    const clone = spy.find(a => a.includes('clone'));
    expect(clone).toContain('--no-local'); expect(clone).not.toContain('--shared');
  });
});

describe('R593 client and routing', () => {
  it('defaults to rsync and only an exact git-bundle selects the bundle', () => {
    expect(resolveTransport(undefined)).toBe('rsync'); expect(resolveTransport('bundle')).toBe('rsync');
    expect(resolveTransport('git-bundle')).toBe('git-bundle');
    expect(resolveAdmissionPolicy({ platform: {} }).settings.remote.transport).toBe('rsync');
  });
  it('an old runner (no gitBundle) is not fed a bundle', () => {
    expect(runnerSupportsBundle({ gitWorktree: 2 })).toBe(false);
    expect(runnerSupportsBundle({ gitBundle: 1 })).toBe(true);
    const old = capabilityRecord({ host: 'forge', capabilities: { gitWorktree: 2 }, nowMs: 1000 });
    expect(capabilityAdvertisesBundle(old, { host: 'forge', nowMs: 1001 })).toBe(false);
  });
  it('capability cache expires and is host-bound', () => {
    const rec = capabilityRecord({ host: 'forge', capabilities: { gitBundle: 1 }, nowMs: 1000 });
    expect(capabilityAdvertisesBundle(rec, { host: 'forge', nowMs: 2000 })).toBe(true);
    expect(capabilityAdvertisesBundle(rec, { host: 'other', nowMs: 2000 })).toBe(false);
    expect(capabilityAdvertisesBundle(rec, { host: 'forge', nowMs: 1000 + 61 * 60_000 })).toBe(false);
  });
  describe('needs-git tests route remote only with the capability', () => {
    let cwd;
    const mk = (transport) => resolveAdmissionPolicy({ platform: { remote: { enabled: true, mode: 'always', loadPerCoreThreshold: 3, clientPath: null,
      maxConcurrent: 8, backoffMs: 120000, backoffFailures: 3, maxLoadPerCore: 0.8, minFreeRamPct: 15, transport } } });
    beforeEach(async () => {
      cwd = join(root, 'repo'); await fs.mkdir(cwd);
      await fs.writeFile(join(cwd, 'git.test.mjs'), "import { execFileSync } from 'node:child_process';\nexecFileSync('git', ['ls-files']);\n");
    });
    const decide = (policy, runnerBundleOk) => decideRemote({ policy, loadPerCore: 4, cwd, argv: ['npx', 'vitest', 'run', 'git.test.mjs'], runnerBundleOk, env: {} });
    it('git-bundle + capability keeps remote', () => expect(decide(mk('git-bundle'), true)).toMatchObject({ remote: true }));
    it('git-bundle without capability stays local', () => expect(decide(mk('git-bundle'), false)).toMatchObject({ remote: false, needsGit: true }));
    it('rsync stays local even with the capability', () => expect(decide(mk('rsync'), true)).toMatchObject({ remote: false, needsGit: true }));
    it('capability cache round-trips; missing/unreadable/expired means unknown (go remote, prepare re-checks)', () => {
      const dir = join(root, 'remote'); let now = 5000; const clock = () => now;
      expect(readRunnerBundleCapability({ root: dir, host: 'forge', clock })).toBe(true);
      writeRunnerCapabilities({ root: dir, host: 'forge', capabilities: { gitBundle: 1 }, clock });
      expect(readRunnerBundleCapability({ root: dir, host: 'forge', clock })).toBe(true);
      now = 5000 + 61 * 60_000; // expired
      expect(readRunnerBundleCapability({ root: dir, host: 'forge', clock })).toBe(true);
    });
    it('a fresh record saying no bundle stays local; another host record is unknown', () => {
      const dir = join(root, 'remote2'); const clock = () => 5000;
      writeRunnerCapabilities({ root: dir, host: 'forge', capabilities: {}, clock });
      expect(readRunnerBundleCapability({ root: dir, host: 'forge', clock })).toBe(false);
      expect(readRunnerBundleCapability({ root: dir, host: 'other', clock })).toBe(true);
    });
    it('R807: unknown capability stays local when an external client override is configured (no affirmation possible)', async () => {
      const lockRoot = join(root, 'locks'); await fs.mkdir(lockRoot, { recursive: true });
      const policyFor = (clientPath) => resolveAdmissionPolicy({ platform: { remote: { enabled: true, mode: 'always', loadPerCoreThreshold: 3, clientPath,
        maxConcurrent: 8, backoffMs: 120000, backoffFailures: 3, maxLoadPerCore: 0.8, minFreeRamPct: 15, transport: 'git-bundle' } } });
      const run = async (clientPath) => {
        const decisions = []; const calls = [];
        await runWithRemoteDecision({targetExec:async()=>({code:0}), argv: ['npx', 'vitest', 'run', 'git.test.mjs'], policy: policyFor(clientPath), cwd, env: {}, lockRoot, loadPerCore: () => 4,
          hostOverloaded: () => false, log: () => {}, onDecision: d => decisions.push(d),
          // hermetic: never read real Forge telemetry over ssh (a configured ssh alias made this wait out the 5 s test timeout)
          readTelemetry: async () => { throw new Error('hermetic: no telemetry'); },
          remoteExec: async (o) => { calls.push(o); return { mode: 'not-started', terminated: true, reason: 'forge-runner-too-old' }; } });
        return { decisions, calls };
      };
      const external = await run('/opt/ext/remote-exec.mjs');
      expect(external.decisions[0]).toMatchObject({ remote: false, needsGit: true });
      expect(external.calls).toHaveLength(0);
      const builtin = await run(null);
      expect(builtin.decisions[0]).toMatchObject({ remote: true });
    });
    it('R807: git-need detection fails closed when the source scan throws', async () => {
      await fs.writeFile(join(cwd, 'pure2.test.mjs'), 'export {};\n');
      const boom = () => { throw new Error('scan failed'); };
      expect(detectTestNeedsGit({ argv: ['npx', 'vitest', 'run', 'x.test.mjs'], cwd, route: boom })).toBe(true);
      expect(detectTestNeedsGit({ argv: ['npx', 'vitest', 'run', 'git.test.mjs'], cwd })).toBe(true);
      expect(detectTestNeedsGit({ argv: ['npx', 'vitest', 'run', 'pure2.test.mjs'], cwd })).toBe(false);
      // an absent name is a vitest substring filter that may select a git-using test: unproven, so it ships the bundle
      expect(detectTestNeedsGit({ argv: ['npx', 'vitest', 'run', 'absent-name.test.mjs'], cwd })).toBe(true);
      // a readable git-free filter that is also a substring of a git-using test's path selects that test too
      await fs.mkdir(join(cwd, 'nested'), { recursive: true });
      await fs.writeFile(join(cwd, 'nested', 'prefix-pure2.test.mjs'), "import { execFileSync } from 'node:child_process';\nexecFileSync('git', ['rev-parse', 'HEAD']);\n");
      expect(detectTestNeedsGit({ argv: ['npx', 'vitest', 'run', 'pure2.test.mjs'], cwd })).toBe(true);
      // a test-name option value is not a file filter, even when it names a readable git-free file
      expect(detectTestNeedsGit({ argv: ['npx', 'vitest', 'run', '-t', 'pure2.test.mjs'], cwd })).toBe(true);
    });
    it('R807: routeNeedsGit fails closed on unreadable files and directory/glob selections', async () => {
      await fs.mkdir(join(cwd, 'sub'), { recursive: true });
      const route = (arg) => routeNeedsGit({ argv: ['npx', 'vitest', 'run', arg], cwd });
      expect(route('missing.test.mjs')).toEqual({ local: false });
      await fs.writeFile(join(root, 'outside.test.mjs'), 'export {};\n');
      expect(route('../outside.test.mjs')).toMatchObject({ local: true, reason: 'needs-git' });
      expect(route('sub')).toMatchObject({ local: true, reason: 'needs-git' });
      expect(route('sub/**/*.test.mjs')).toMatchObject({ local: true, reason: 'needs-git' });
      expect(routeNeedsGit({ argv: ['npx', 'vitest', 'run'], cwd })).toEqual({ local: false });
      await fs.writeFile(join(cwd, 'pure.test.mjs'), 'export {};\n');
      expect(route('pure.test.mjs')).toEqual({ local: false });
    });
    it('verdict is yes/no/unknown', () => {
      const rec = capabilityRecord({ host: 'forge', capabilities: { gitBundle: 1 }, nowMs: 1000 });
      expect(capabilityBundleVerdict(rec, { host: 'forge', nowMs: 2000 })).toBe('yes');
      expect(capabilityBundleVerdict({ ...rec, gitBundle: 0 }, { host: 'forge', nowMs: 2000 })).toBe('no');
      expect(capabilityBundleVerdict(rec, { host: 'forge', nowMs: 1000 + 61 * 60_000 })).toBe('unknown');
      expect(capabilityBundleVerdict(null, { host: 'forge', nowMs: 2000 })).toBe('unknown');
      expect(capabilityBundleVerdict({ ...rec, gitBundle: 0, atMs: 5000 }, { host: 'forge', nowMs: 2000 })).toBe('unknown');
    });
  });
});

const commit = async (repo, files, message) => {
  for (const [name, text] of Object.entries(files)) {
    if (text === null) git(repo, 'rm', '-q', '--', name);
    else { await fs.writeFile(join(repo, name), text); git(repo, 'add', '--', name); }
  }
  git(repo, ...ident, 'commit', '-q', '-m', message);
  return git(repo, 'rev-parse', 'HEAD');
};

describe('R593 credential scan over the whole bundled range (R559)', () => {
  it('passes a clean range', async () => {
    expect(await scanBundleRange({ cwd: lane, head: tip, prerequisite: runnerMain, exec })).toBeNull();
  });
  it('flags a committed .env that a later commit deleted (every commit, not the final tree)', async () => {
    await commit(lane, { '.env': 'A=1\n' }, 'add env');
    const head = await commit(lane, { '.env': null }, 'drop env');
    expect(await scanBundleRange({ cwd: lane, head, prerequisite: runnerMain, exec })).toMatchObject({ path: '.env' });
  });
  it('flags a token-shaped blob that a later commit scrubbed', async () => {
    await commit(lane, { 'notes.md': 'key ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8' + '\n' }, 'oops');
    const head = await commit(lane, { 'notes.md': 'clean\n' }, 'scrub');
    expect(await scanBundleRange({ cwd: lane, head, prerequisite: runnerMain, exec })).toMatchObject({ path: 'notes.md', finding: 'github-token' });
  });
  it('blocks a credential-named path', async () => {
    const head = await commit(lane, { 'credentials.txt': 'x\n' }, 'cred');
    const warnings=[];
    expect(await scanBundleRange({ cwd: lane, head, prerequisite: runnerMain, exec, warnings })).toEqual({path:'credentials.txt',finding:'excluded-path'});
    expect(warnings).toEqual([]);
  });
  const tokenName = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
  it('flags a token in a FILE NAME (tree entry) even when the content is clean', async () => {
    const head = await commit(lane, { [`${tokenName}.txt`]: 'clean\n' }, 'token-named file');
    expect(await scanBundleRange({ cwd: lane, head, prerequisite: runnerMain, exec })).toMatchObject({ finding: 'github-token' });
  });
  it('flags a token in a DIRECTORY name component', async () => {
    await fs.mkdir(join(lane, tokenName));
    const head = await commit(lane, { [`${tokenName}/a.txt`]: 'clean\n' }, 'token-named dir');
    expect(await scanBundleRange({ cwd: lane, head, prerequisite: runnerMain, exec })).toMatchObject({ finding: 'github-token' });
  });
  it('flags a token-named file that a later commit deleted (historical tree entry still travels)', async () => {
    await commit(lane, { [`${tokenName}.txt`]: 'clean\n' }, 'token-named file');
    const head = await commit(lane, { [`${tokenName}.txt`]: null }, 'drop it');
    expect(await scanBundleRange({ cwd: lane, head, prerequisite: runnerMain, exec })).toMatchObject({ finding: 'github-token' });
  });
  it('ignores secrets that only live in the base history before the prerequisite', async () => {
    expect(await scanBundleRange({ cwd: lane, head: tip, prerequisite: tip, exec })).toBeNull();
  });
  it('planBundle fails closed with bundle-credential-hit and builds no bundle (incremental)', async () => {
    await commit(lane, { 'aws.md': 'AKIA' + 'ABCDEFGHIJKLMNOP' + '\n' }, 'aws');
    const head = await commit(lane, { 'aws.md': 'x\n' }, 'scrub');
    const dir = join(root, 'scan-out'); await fs.mkdir(dir);
    await expect(planBundle({ cwd: lane, head, runnerBase: runnerMain, exec, directory: dir })).rejects.toMatchObject({ code: 'bundle-credential-hit' });
    expect(existsSync(join(dir, 'git.bundle'))).toBe(false);
  });
  it('the full-bundle path scans the whole bundled history, root commit included', async () => {
    const solo = join(root, 'solo'); await fs.mkdir(solo); git(solo, 'init', '-b', 'main');
    await commit(solo, { 'id_rsa': 'k\n' }, 'root');
    const head = await commit(solo, { 'id_rsa': null, 'a.txt': 'a\n' }, 'next');
    const dir = join(root, 'scan-full'); await fs.mkdir(dir);
    await expect(planBundle({ cwd: solo, head, runnerBase: 'f'.repeat(40), exec, directory: dir })).rejects.toMatchObject({ code: 'bundle-credential-hit' });
  });
  it('refuses (does not skip) a range too large to scan', async () => {
    await expect(scanBundleRange({ cwd: lane, head: tip, prerequisite: runnerMain, exec, maxBlobs: 0 })).rejects.toMatchObject({ code: 'bundle-credential-scan-too-large' });
  });
});

describe('R909 runner base newer than the Mac clone (fetch it, keep the range small)', () => {
  it('fetches an unknown runner base so the merge-base keeps an incremental range', async () => {
    const source = join(root, 'public');
    await fs.writeFile(join(source, 'other.txt'), 'newer main');
    git(source, 'add', '.'); git(source, ...ident, 'commit', '-m', 'newer main');
    const newerBase = git(source, 'rev-parse', 'HEAD');
    expect(spawnSync('git', ['cat-file', '-e', `${newerBase}^{commit}`], { cwd: lane }).status).not.toBe(0);
    const dir = join(root, 'r909'); await fs.mkdir(dir);
    const plan = await planBundle({ cwd: lane, head: tip, runnerBase: newerBase, exec, directory: dir });
    expect(plan.mode).toBe('incremental');
    expect(plan.base).toBe(runnerMain);
  });
  it('keeps the full-bundle path when the unknown base cannot be fetched', async () => {
    const dir = join(root, 'r909b'); await fs.mkdir(dir);
    const plan = await planBundle({ cwd: lane, head: tip, runnerBase: 'e'.repeat(40), exec, directory: dir });
    expect(plan.mode).toBe('full');
  });
});

describe('R593 mirror main freshness bound (R559)', () => {
  it('fresh within the bound, stale beyond it, unknown when unreadable', () => {
    expect(mainFreshness({ gitBundleMainAgeMs: 5 * 60_000 }, 10 * 60_000)).toBe('fresh');
    expect(mainFreshness({ gitBundleMainAgeMs: 11 * 60_000 }, 10 * 60_000)).toBe('stale');
    expect(mainFreshness({}, 10 * 60_000)).toBe('unknown');
    expect(mainFreshness({ gitBundleMainAgeMs: -1 }, 10 * 60_000)).toBe('unknown');
    expect(mainFreshness({ gitBundleMainAgeMs: 1 }, Number.NaN)).toBe('unknown');
  });
  it('the runner reads the warmer fetch stamp and refuses a stale or missing one at ingest', async () => {
    const stamp = join(root, 'main-fetched.json');
    expect(await readMainFetchAge(root, { clock: () => 1000 })).toBeUndefined();
    await fs.writeFile(stamp, JSON.stringify({ sha: runnerMain, fetchedAtMs: 400 }));
    expect(await readMainFetchAge(root, { clock: () => 1000 })).toBe(600);
    const dir = join(root, 'fresh-out'); await fs.mkdir(dir);
    const plan = await planBundle({ cwd: lane, head: tip, runnerBase: runnerMain, exec, directory: dir });
    await fs.copyFile(plan.file, join(container, 'bundle', 'git.bundle'));
    const { manifest, manifestDigest } = manifestFor(tip);
    const call = (maxMainAgeMs) => materializeWorktree({ work, root, head: tip, manifest, manifestDigest, exec, clock: () => 1000,
      bundle: { ...bundleEvidence(plan), file: join(container, 'bundle', 'git.bundle'), maxMainAgeMs } });
    await expect(call(500)).rejects.toMatchObject({ code: 'git-head-unavailable' });
    await fs.rm(stamp);
    await expect(call(5000)).rejects.toMatchObject({ code: 'git-head-unavailable' });
    await fs.writeFile(stamp, JSON.stringify({ sha: runnerMain, fetchedAtMs: 400 }));
    await call(5000);
    expect(git(work, 'rev-parse', 'HEAD')).toBe(tip);
  }, 60_000); // three git-spawning materializations + a bundle plan: generous timeout for a loaded CI shard, not a perf assertion
  it('remote.bundle.mainMaxAgeMin defaults to 10 and resolves through the policy cascade', () => {
    expect(resolveAdmissionPolicy({ platform: {} }).settings.remote.bundle.mainMaxAgeMin).toBe(10);
    const set = resolveAdmissionPolicy({ platform: { remote: { bundle: { mainMaxAgeMin: 3 } } } });
    expect(set.settings.remote.bundle.mainMaxAgeMin).toBe(3);
    expect(set.sources['remote.bundle.mainMaxAgeMin']).toBe('platform');
    const bad = resolveAdmissionPolicy({ platform: { remote: { bundle: { mainMaxAgeMin: 0 } } } });
    expect(bad.settings.remote.bundle.mainMaxAgeMin).toBe(10);
    expect(bad.invalid.join(' ')).toContain('mainMaxAgeMin');
  });
});

describe('R593 audit round 3 fixes (R559)', () => {
  it('bundles the pinned sha through a temporary ref, not the live HEAD, and leaves no ref behind', async () => {
    const pinned = tip;
    await commit(lane, { 'later.txt': 'later\n' }, 'HEAD moves after the scan');
    const dir = join(root, 'pin-out'); await fs.mkdir(dir);
    const plan = await planBundle({ cwd: lane, head: pinned, runnerBase: runnerMain, exec, directory: dir });
    const heads = git(lane, 'bundle', 'list-heads', plan.file).split('\n');
    expect(heads).toHaveLength(1);
    expect(heads[0].startsWith(pinned + ' refs/we/bundle-')).toBe(true);
    expect(git(lane, 'for-each-ref', 'refs/we')).toBe('');
  });
  it('flags a token in a commit message', async () => {
    await commit(lane, { 'ok.txt': 'ok\n' }, 'deploy with ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8');
    const head = git(lane, 'rev-parse', 'HEAD');
    expect(await scanBundleRange({ cwd: lane, head, prerequisite: runnerMain, exec })).toMatchObject({ path: 'commit-message', finding: 'github-token' });
  });
  it('the runner refuses a client-supplied main age above the ceiling', async () => {
    expect(BUNDLE_MAIN_MAX_AGE_CEILING_MS).toBe(1440 * 60_000);
    await expect(run({ bundle: { mode: 'incremental', sha256: 'a'.repeat(64), bytes: 1, maxMainAgeMs: BUNDLE_MAIN_MAX_AGE_CEILING_MS + 1 } })).rejects.toMatchObject({ code: 'git-head-unavailable' });
    expect(MAIN_MAX_AGE_CEILING_MS).toBe(BUNDLE_MAIN_MAX_AGE_CEILING_MS);
  });
  it('refuses a stamp whose fetched sha is not the mirror ref', async () => {
    await fs.writeFile(join(root, 'main-fetched.json'), JSON.stringify({ sha: tip, fetchedAtMs: Date.now() }));
    await expect(run()).rejects.toMatchObject({ code: 'git-head-unavailable' });
    expect(existsSync(join(work, '.git'))).toBe(false);
  });
});

describe('R593 content scanner parity with the rsync path (R559)', () => {
  it('warns on a generic assignment in a historical blob', async () => {
    await commit(lane, { 'config.ini': 'password=actual-private-value\n' }, 'cfg');
    const head = await commit(lane, { 'config.ini': 'ok=1\n' }, 'scrub');
    const warnings=[];
    expect(await scanBundleRange({ cwd: lane, head, prerequisite: runnerMain, exec, warnings })).toBeNull();
    expect(warnings).toContainEqual({path:'config.ini',finding:'secret-assignment-password'});
  });
  it('blocks a binary historical blob', async () => {
    await fs.writeFile(join(lane, 'blob.bin'), Buffer.from([0xff, 0xfe, 0x00, 0x80]));
    git(lane, 'add', '--', 'blob.bin'); git(lane, ...ident, 'commit', '-q', '-m', 'bin');
    const warnings=[];
    expect(await scanBundleRange({ cwd: lane, head: git(lane, 'rev-parse', 'HEAD'), prerequisite: runnerMain, exec, warnings })).toEqual({path:'blob.bin',finding:'unsupported-text-encoding'});
    expect(warnings).toEqual([]);
  });
});

describe('R593 identical blob under several paths (path-dependent scanner)', () => {
  it('scans a deduplicated blob under every path that adds it, not only the first', async () => {
    // Same bytes: clean as plain text at a-notes.txt (sorts first), a secret under the structural JSON scanner at z-settings.json.
    const body = '{"password":"actual-private-value-1234567890"}\n';
    const head = await commit(lane, { 'a-notes.txt': body, 'z-settings.json': body }, 'same blob twice');
    const warnings=[];
    expect(await scanBundleRange({ cwd: lane, head, prerequisite: runnerMain, exec, warnings })).toBeNull();
    expect(warnings).toContainEqual({path:'z-settings.json',finding:'high-entropy-password'});
  });
  it('flags it when the benign path is the newest commit that adds the blob', async () => {
    const body = '{"password":"actual-private-value-1234567890"}\n';
    await commit(lane, { 'z-settings.json': body }, 'json path');
    const head = await commit(lane, { 'a-notes.txt': body }, 'newer plain path');
    const warnings=[];
    expect(await scanBundleRange({ cwd: lane, head, prerequisite: runnerMain, exec, warnings })).toBeNull();
    expect(warnings).toContainEqual({path:'z-settings.json',finding:'high-entropy-password'});
  });
  it('refuses (does not skip) when the path fan-out of one blob exceeds the bound', async () => {
    const head = await commit(lane, { 'a1.txt': 'same\n', 'a2.txt': 'same\n', 'a3.txt': 'same\n' }, 'fan-out');
    await expect(scanBundleRange({ cwd: lane, head, prerequisite: runnerMain, exec, maxBlobs: 2 })).rejects.toMatchObject({ code: 'bundle-credential-scan-too-large' });
  });
});

describe('R593 commit-message scanner parity (R559)', () => {
  it('warns on a generic assignment in a commit message', async () => {
    await commit(lane, { 'ok.txt': 'ok\n' }, 'notes\npassword=actual-private-value');
    const warnings=[];
    expect(await scanBundleRange({ cwd: lane, head: git(lane, 'rev-parse', 'HEAD'), prerequisite: runnerMain, exec, warnings })).toBeNull();
    expect(warnings).toContainEqual({path:'commit-message',finding:'secret-assignment-password'});
    expect(warnings).toContainEqual({path:'commit-object',finding:'secret-assignment-password'});
  });
});

describe('R593 raw commit object scan (R559)', () => {
  const rawCommit = (extraHeader) => {
    const tree = git(lane, 'rev-parse', 'HEAD^{tree}');
    const body = `tree ${tree}\nparent ${tip}\nauthor F <f@example.invalid> 1700000000 +0000\ncommitter F <f@example.invalid> 1700000000 +0000\n${extraHeader}\nempty child\n`;
    const r = spawnSync('git', ['hash-object', '-t', 'commit', '-w', '--stdin'], { cwd: lane, input: body, encoding: 'utf8', timeout: 30_000, killSignal: 'SIGKILL' });
    if (r.status !== 0) throw new Error(r.stderr);
    return r.stdout.trim();
  };
  const sig = (comment) => `gpgsig ${'-----' + 'BEGIN'} PGP SIGNATURE-----\n Comment: ${comment}\n \n iQEzBAABCAAdFiEE\n -----END PGP SIGNATURE-----\n`;
  it('flags a token hidden in a multiline gpgsig header (empty child commit)', async () => {
    const head = rawCommit(sig('ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'));
    expect(await scanBundleRange({ cwd: lane, head, prerequisite: runnerMain, exec })).toMatchObject({ path: 'commit-object', finding: 'github-token' });
  });
  it('passes the same extended header without a credential', async () => {
    const head = rawCommit(sig('GnuPG v2'));
    expect(await scanBundleRange({ cwd: lane, head, prerequisite: runnerMain, exec })).toBeNull();
  });
  it('refuses (does not skip) a single commit object over the per-batch bound', async () => {
    const head = rawCommit(`x-pad ${'x'.repeat(3 * 1024 * 1024 + 1)}\n`);
    await expect(scanBundleRange({ cwd: lane, head, prerequisite: runnerMain, exec })).rejects.toMatchObject({ code: 'bundle-credential-scan-too-large' });
  });
  it('refuses (does not skip) a commit range too large to scan', async () => {
    await expect(scanBundleRange({ cwd: lane, head: tip, prerequisite: runnerMain, exec, maxTotalBytes: 1 })).rejects.toMatchObject({ code: 'bundle-credential-scan-too-large' });
  });
});

describe('R593 degraded coverage (R559)', () => {
  it('refuses a symlink (120000) in the bundled range', async () => {
    await fs.symlink('tracked.txt', join(lane, 'link'));
    git(lane, 'add', '--', 'link'); git(lane, ...ident, 'commit', '-q', '-m', 'symlink');
    expect(await scanBundleRange({ cwd: lane, head: git(lane, 'rev-parse', 'HEAD'), prerequisite: runnerMain, exec })).toMatchObject({ path: 'link', finding: 'symlink' });
  });
  it('refuses a gitlink (160000) in the bundled range', async () => {
    git(lane, 'update-index', '--add', '--cacheinfo', `160000,${tip},sub`);
    git(lane, ...ident, 'commit', '-q', '-m', 'gitlink');
    expect(await scanBundleRange({ cwd: lane, head: git(lane, 'rev-parse', 'HEAD'), prerequisite: runnerMain, exec })).toMatchObject({ path: 'sub', finding: 'gitlink' });
  });
  it('the main-age ceiling is the only thing refused when the bundle evidence is otherwise valid', async () => {
    const dir = join(root, 'ceil-out'); await fs.mkdir(dir);
    const plan = await planBundle({ cwd: lane, head: tip, runnerBase: runnerMain, exec, directory: dir });
    await fs.copyFile(plan.file, join(container, 'bundle', 'git.bundle'));
    const { manifest, manifestDigest } = manifestFor(tip);
    const call = (maxMainAgeMs) => materializeWorktree({ work, root, head: tip, manifest, manifestDigest, exec,
      bundle: { ...bundleEvidence(plan), file: join(container, 'bundle', 'git.bundle'), maxMainAgeMs } });
    await expect(call(BUNDLE_MAIN_MAX_AGE_CEILING_MS + 1)).rejects.toMatchObject({ code: 'git-head-unavailable' });
    expect(existsSync(join(work, '.git'))).toBe(false);
    await call(BUNDLE_MAIN_MAX_AGE_CEILING_MS);
    expect(git(work, 'rev-parse', 'HEAD')).toBe(tip);
  });
});

describe('R593 empty directory tree entries (R559)', () => {
  const tokenDir = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
  const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
  /** A commit whose root tree carries `<name>` as an EMPTY subtree entry (git add can never produce this; mktree can). */
  const emptyDirCommit = (name, repo = lane, parent = tip) => {
    const base = git(repo, 'rev-parse', `${parent}^{tree}`);
    const entries = git(repo, 'ls-tree', base).split('\n').filter(Boolean);
    const mk = spawnSync('git', ['mktree'], { cwd: repo, input: `${entries.join('\n')}\n040000 tree ${EMPTY_TREE}\t${name}\n`, encoding: 'utf8', timeout: 30_000, killSignal: 'SIGKILL' });
    if (mk.status !== 0) throw new Error(mk.stderr);
    const out = spawnSync('git', [...ident, 'commit-tree', mk.stdout.trim(), '-p', parent, '-m', 'empty dir'], { cwd: repo, encoding: 'utf8' });
    if (out.status !== 0) throw new Error(out.stderr);
    return out.stdout.trim();
  };
  it('flags a token in an empty directory entry name (no blob below it)', async () => {
    const head = emptyDirCommit(tokenDir);
    expect(await scanBundleRange({ cwd: lane, head, prerequisite: runnerMain, exec })).toMatchObject({ path: 'tree-entry-name', finding: 'github-token' });
  });
  it('flags a token in an empty directory nested under a real directory', async () => {
    await fs.mkdir(join(lane, 'pkg'));
    const parentSha = await commit(lane, { 'pkg/a.txt': 'a\n' }, 'pkg');
    const pkgTree = git(lane, 'rev-parse', `${parentSha}:pkg`);
    const inner = spawnSync('git', ['mktree'], { cwd: lane, input: `100644 blob ${git(lane, 'rev-parse', `${parentSha}:pkg/a.txt`)}\ta.txt\n040000 tree ${EMPTY_TREE}\t${tokenDir}\n`, encoding: 'utf8', timeout: 30_000, killSignal: 'SIGKILL' }).stdout.trim();
    expect(inner).not.toBe(pkgTree);
    const root2 = spawnSync('git', ['mktree'], { cwd: lane, input: `${git(lane, 'ls-tree', `${parentSha}^{tree}`).split('\n').filter(l => !l.endsWith('\tpkg')).join('\n')}\n040000 tree ${inner}\tpkg\n`, encoding: 'utf8', timeout: 30_000, killSignal: 'SIGKILL' }).stdout.trim();
    const head = spawnSync('git', [...ident, 'commit-tree', root2, '-p', parentSha, '-m', 'nested empty dir'], { cwd: lane, encoding: 'utf8' }).stdout.trim();
    expect(await scanBundleRange({ cwd: lane, head, prerequisite: runnerMain, exec })).toMatchObject({ path: 'tree-entry-name', finding: 'github-token' });
  });
  it('flags it when a later commit removed the empty directory (historical tree entry still travels)', async () => {
    const bad = emptyDirCommit(tokenDir);
    const clean = spawnSync('git', [...ident, 'commit-tree', git(lane, 'rev-parse', `${tip}^{tree}`), '-p', bad, '-m', 'drop'], { cwd: lane, encoding: 'utf8' }).stdout.trim();
    expect(await scanBundleRange({ cwd: lane, head: clean, prerequisite: runnerMain, exec })).toMatchObject({ path: 'tree-entry-name', finding: 'github-token' });
  });
  it('passes an empty directory entry with a clean name', async () => {
    expect(await scanBundleRange({ cwd: lane, head: emptyDirCommit('vendor-empty'), prerequisite: runnerMain, exec })).toBeNull();
  });
  it('applies the excluded-path policy to an empty directory entry', async () => {
    expect(await scanBundleRange({ cwd: lane, head: emptyDirCommit('.env'), prerequisite: runnerMain, exec })).toMatchObject({ finding: 'excluded-path' });
  });
  it('still flags the dirty empty directory when refs/replace/* substitutes a clean tree', async () => {
    const head = emptyDirCommit(tokenDir);
    const dirtyTree = git(lane, 'rev-parse', `${head}^{tree}`);
    const cleanTree = git(lane, 'rev-parse', `${tip}^{tree}`);
    git(lane, 'replace', '-f', dirtyTree, cleanTree);
    expect(await scanBundleRange({ cwd: lane, head, prerequisite: runnerMain, exec })).toMatchObject({ path: 'tree-entry-name', finding: 'github-token' });
  });
  it('still lists a gitlink when diff.ignoreSubmodules=all would hide it', async () => {
    const base = git(lane, 'ls-tree', `${tip}^{tree}`).split('\n').filter(Boolean);
    const tree = spawnSync('git', ['mktree'], { cwd: lane, input: `${base.join('\n')}\n160000 commit ${tip}\tvendored\n`, encoding: 'utf8', timeout: 30_000, killSignal: 'SIGKILL' }).stdout.trim();
    const head = spawnSync('git', [...ident, 'commit-tree', tree, '-p', tip, '-m', 'gitlink'], { cwd: lane, encoding: 'utf8' }).stdout.trim();
    git(lane, 'config', 'diff.ignoreSubmodules', 'all');
    expect(await scanBundleRange({ cwd: lane, head, prerequisite: runnerMain, exec })).toMatchObject({ finding: 'gitlink' });
  });
});

describe('R593 merge-resolution blobs are scanned whatever the user diff config says (R559)', () => {
  const secret = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
  /** Divergent parents; the merge resolution (only) introduces c.txt with a token; a later commit scrubs it. */
  const mergeWithResolutionSecret = async () => {
    git(lane, 'checkout', '-q', '-b', 'side', tip);
    await commit(lane, { 'b.txt': 'b\n' }, 'side');
    git(lane, 'checkout', '-q', '-');
    await commit(lane, { 'a.txt': 'a\n' }, 'main side');
    git(lane, ...ident, 'merge', '--no-commit', '--no-ff', 'side');
    await fs.writeFile(join(lane, 'c.txt'), `key ${secret}\n`); git(lane, 'add', '--', 'c.txt');
    git(lane, ...ident, 'commit', '-q', '-m', 'merge');
    return commit(lane, { 'c.txt': 'clean\n' }, 'scrub');
  };
  for (const mode of ['combined', 'dense-combined', 'first-parent', 'remerge']) {
    it(`flags the resolution-only token with log.diffMerges=${mode}`, async () => {
      git(lane, 'config', 'log.diffMerges', mode);
      const head = await mergeWithResolutionSecret();
      expect(await scanBundleRange({ cwd: lane, head, prerequisite: runnerMain, exec })).toMatchObject({ path: 'c.txt', finding: 'github-token' });
    });
  }
  const sha = (c) => c.repeat(40);
  const rawHeaders = {
    'combined (::, two old modes)': `::100644 100644 100644 ${sha('a')} ${sha('b')} ${sha('c')} MM`,
    'six fields without ::': `:100644 100644 ${sha('a')} ${sha('b')} M extra`,
    'non-octal new mode': `:100644 10x644 ${sha('a')} ${sha('b')} M`,
    'non-header token (would be silently skipped)': 'unexpected-token',
    'non-hex new sha': `:100644 100644 ${sha('a')} ${'z'.repeat(40)} M`,
    'unknown status letter': `:100644 100644 ${sha('a')} ${sha('b')} X`,
  };
  for (const [name, header] of Object.entries(rawHeaders)) {
    it(`refuses (does not parse) a raw header: ${name}`, async () => {
      const stub = async (call) => call.args.includes('--raw') ? { code: 0, stdout: Buffer.from(`${header}\0c.txt\0`), stderr: Buffer.alloc(0) } : exec(call);
      await expect(scanBundleRange({ cwd: lane, head: tip, prerequisite: runnerMain, exec: stub })).rejects.toMatchObject({ code: 'bundle-credential-scan-failed' });
    });
  }
  it('flags a token outside the cwd subdirectory with diff.relative=true', async () => {
    await fs.mkdir(join(lane, 'sub'), { recursive: true });
    git(lane, 'config', 'diff.relative', 'true');
    const head = await commit(lane, { 'sub/ok.txt': 'ok\n', 'outside.txt': `key ${secret}\n` }, 'relative');
    expect(await scanBundleRange({ cwd: join(lane, 'sub'), head, prerequisite: runnerMain, exec })).toMatchObject({ path: 'outside.txt', finding: 'github-token' });
  });
  it('pins --diff-merges=separate on the raw log call (no reliance on user config)', async () => {
    const seen = [];
    const spy = async (call) => { if (call.args.includes('--raw')) seen.push(call.args); return exec(call); };
    await scanBundleRange({ cwd: lane, head: tip, prerequisite: runnerMain, exec: spy });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toEqual(expect.arrayContaining(['--diff-merges=separate', '--no-ext-diff', '--no-textconv']));
    expect(seen[0]).not.toContain('-m');
  });
  it('refuses a repository whose history is cut by .git/info/grafts (bundle would still pack the cut-off objects)', async () => {
    await fs.writeFile(join(lane, '.git', 'info', 'grafts'), `${tip}\n`);
    await expect(scanBundleRange({ cwd: lane, head: tip, prerequisite: runnerMain, exec })).rejects.toMatchObject({ code: 'bundle-credential-scan-failed', detail: 'grafts-file' });
  });
  it('refuses a shallow repository', async () => {
    await fs.writeFile(join(lane, '.git', 'shallow'), `${tip}\n`);
    await expect(scanBundleRange({ cwd: lane, head: tip, prerequisite: runnerMain, exec })).rejects.toMatchObject({ code: 'bundle-credential-scan-failed', detail: 'shallow-repository' });
  });
});


describe('MESA-RUN-ENDINGS: a failed bundle names its cause',()=>{
  it('git-bundle-failed carries fixed parts only, never a token',async()=>{
    await commit(lane,{'package-lock.json':'{"lockfileVersion":3,"packages":{}}\n',
      'a.test.mjs':"import {execFileSync} from 'node:child_process';\nexecFileSync('git',['status']);\n"},'git spawning test');
    const secret='ghp_'+'a'.repeat(36);
    const transport=async call=>{
      if(call.file==='git')return call.args.includes('bundle')&&call.args.includes('create')
        ?{code:128,stdout:Buffer.alloc(0),stderr:Buffer.from(`fatal: cannot write pack ${secret}\n`)}:exec(call);
      if(call.file==='rsync')return {code:0,stdout:''};
      const action=call.args.at(-1).split(' ').at(-1);
      if(action==='true')return {code:0,stdout:''};
      if(action==='bases')return {code:254,stdout:''};
      if(action==='prepare')return {code:0,stdout:JSON.stringify({run:'r-'+JSON.parse(call.input).nonce,
        capabilities:{commandClasses:1,gitWorktree:2,gitBundle:1,gitBundleBase:runnerMain,gitBundleMainAgeMs:0}})};
      return {code:255,stdout:''};
    };
    const logged=[];
    const result=await runRemote({cwd:lane,argv:['npm','run','test:unit','--','a.test.mjs'],env:{},transport:'git-bundle',exec:transport,log:text=>logged.push(text)});
    expect(logged.join('')).toContain('bundle: refused (git-bundle-failed');
    expect(logged.join('')).not.toContain(secret);
    expect(result).toMatchObject({mode:'not-started',reason:'git-bundle-failed'});
    expect(result.detail).toBe('bundle-create-failed: git bundle exit 128 unknown');
    expect(logged.join('')).not.toContain('cannot write pack');
    expect(result.detail).not.toContain(secret);
  });

  const failed=code=>({code,stdout:Buffer.alloc(0),stderr:Buffer.from('fatal: not available\n')});
  const bundleRefusal=async gitAnswer=>{
    await commit(lane,{'package-lock.json':'{"lockfileVersion":3,"packages":{}}\n',
      'a.test.mjs':"import {execFileSync} from 'node:child_process';\nexecFileSync('git',['status']);\n"},'git spawning test');
    const transport=async call=>{
      if(call.file==='git')return await gitAnswer(call)??exec(call);
      if(call.file==='rsync')return {code:0,stdout:''};
      const action=call.args.at(-1).split(' ').at(-1);
      if(action==='true')return {code:0,stdout:''};
      if(action==='prepare')return {code:0,stdout:JSON.stringify({run:'r-'+JSON.parse(call.input).nonce,
        capabilities:{commandClasses:1,gitWorktree:2,gitBundle:1,gitBundleBase:runnerMain,gitBundleMainAgeMs:0}})};
      return {code:254,stdout:''};
    };
    return runRemote({cwd:lane,argv:['npm','run','test:unit','--','a.test.mjs'],env:{},transport:'git-bundle',exec:transport,log:()=>{}});
  };

  it('a later git call that succeeds clears an earlier failed one',async()=>{
    const seen=[];
    const result=await bundleRefusal(async call=>{
      if(call.args.includes('show')){seen.push('show');return failed(128);}
      if(call.args.includes('bundle')&&call.args.includes('create')){
        await fs.writeFile(call.args[call.args.indexOf('create')+1],'');
        return {code:0,stdout:Buffer.alloc(0)};
      }
    });
    expect(seen).toEqual(['show']);
    expect(result.detail).toBe('bundle-size-unsupported: unknown');
  });

  it('a failing cleanup call does not take the place of the failed step',async()=>{
    const result=await bundleRefusal(call=>{
      if(call.args.includes('bundle')&&call.args.includes('create'))return failed(128);
      if(call.args.includes('update-ref')&&call.args.includes('-d'))return failed(1);
    });
    expect(result.detail).toBe('bundle-create-failed: git bundle exit 128 unknown');
  });
});

describe('R857 advisory bundle credential policy',()=>{
  it.each([
    ['cloneKey.json',JSON.stringify({cloneKey:'q8Zr2LmX9vT4pW7kJ1nB5cY3'}),'high-entropy-cloneKey'],
    ['config.txt','GIT_CONFIG_KEY_0=q8Zr2LmX9vT4pW7kJ1nB5cY3','high-entropy-GIT_CONFIG_KEY_0'],
    ['notes.md','key: q8Zr2LmX9vT4pW7kJ1nB5cY3','high-entropy-key'],
    ['.claude/notes.md','ordinary documentation','excluded-path'],
    ['.other/notes.md','ordinary notes','excluded-path'],
  ])('plans a Forge bundle for %s with a warning',async(path,content,finding)=>{
    await fs.mkdir(join(lane,path,'..'),{recursive:true});
    const head=await commit(lane,{[path]:content},'generic example');
    const warnings=[];
    expect(await scanBundleRange({cwd:lane,head,prerequisite:runnerMain,exec,warnings})).toBeNull();
    expect(warnings).toContainEqual({path,finding});
    const directory=join(root,'advisory');await fs.mkdir(directory);
    const plan=await planBundle({cwd:lane,head,runnerBase:runnerMain,exec,directory});
    expect(plan.mode).toBe('incremental');
    expect(plan.warnings).toContainEqual({path,finding});
    expect(existsSync(plan.file)).toBe(true);
  });
  it('still blocks a real format inside an excluded .claude directory',async()=>{
    await fs.mkdir(join(lane,'.claude'));
    const head=await commit(lane,{'.claude/note.md':'ghp_'+'a'.repeat(36)},'format in excluded directory');
    expect(await scanBundleRange({cwd:lane,head,prerequisite:runnerMain,exec})).toEqual({path:'.claude/note.md',finding:'github-token'});
  });
  it.each(['.env','x.pem','.ＥＮＶ.local. ','X.PEM ','.env/note.md'])(
    'still blocks secret-file component %s',async path=>{
      await fs.mkdir(join(lane,path,'..'),{recursive:true});
      const head=await commit(lane,{[path]:'harmless'},'secret-file name');
      expect(await scanBundleRange({cwd:lane,head,prerequisite:runnerMain,exec})).toMatchObject({finding:'excluded-path'});
    });
  it.each(['normal','throwing callback','no callback','over 20 warnings','rsync flagged file','admission log'])(
    'runRemote dispatches warning-only history and bounds advisory callbacks: %s',async kind=>{
      const count=kind==='over 20 warnings'?25:1,files={'package-lock.json':'{"lockfileVersion":3,"packages":{}}\n'};
      const rsync=kind==='rsync flagged file';
      for(let i=0;i<count;i++)files[rsync?'token-notes.md':`note-${String(i).padStart(2,'0')}.md`]='key: q8Zr2LmX9vT4pW7kJ1nB5cY3';
      const head=await commit(lane,files,'generic history');
      if(rsync)git(lane,'update-ref','refs/remotes/origin/main',head);
      let request;const actions=[];
      const transport=async call=>{
        if(call.file==='git')return exec(call);
        if(call.file==='rsync')return {code:0,stdout:''};
        if(call.file==='ssh') {
          const action=call.args.at(-1).split(' ').at(-1);actions.push(action);
          if(action==='true')return {code:0,stdout:''};
          if(action==='bases')return {code:254,stdout:''};
          if(action==='prepare')return {code:0,stdout:JSON.stringify({run:'r-'+JSON.parse(call.input).nonce,
            capabilities:{commandClasses:1,gitWorktree:2,gitBundle:1,gitBundleBase:runnerMain,gitBundleMainAgeMs:0}})};
          if(action==='run'){request=JSON.parse(call.input);return {code:0,stdout:''};}
          if(action==='finish') {
            const {v,nonce,run,inputDigest,argvDigest,lock,manifestDigest}=request;
            return {code:0,stdout:JSON.stringify({v,nonce,run,inputDigest,argvDigest,lock,manifestDigest,phase:'test',code:0})};
          }
        }
        throw new Error('Unexpected transport call');
      };
      const onWarning=vi.fn(()=>{if(kind==='throwing callback')throw new Error('advisory sink failed');});
      const warningSink=vi.fn();
      const options={cwd:lane,argv:['npm','run','check:standards'],env:{},transport:rsync?'rsync':'git-bundle',
        exec:transport,...(kind==='no callback'?{}:{onWarning}),warningSink,log:()=>{}};
      if(kind==='admission log') {
        const lockRoot=join(root,'heavy');
        const policy=resolveAdmissionPolicy({platform:{remote:{enabled:true,mode:'always',transport:'git-bundle'}}});
        const readTelemetry=async()=>({sampledAtET:(await import('../forge-exec-run.mjs')).easternTimestamp(Date.now()),
          cores:8,loadPerCore:0.1,memFreePct:90,activeRuns:0,recent:[]});
        expect(await runWithRemoteDecision({targetExec:async()=>({code:0}),argv:options.argv,cwd:lane,env:{},policy,lockRoot,readTelemetry,log:()=>{},
          remoteExec:request=>runRemote({...options,...request})})).toEqual({handled:true,exitCode:0,remoteResult:expect.objectContaining({mode:"remote",code:0})});
        const rows=(await fs.readFile(join(lockRoot,'remote-fallbacks.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);
        expect(rows).toEqual([expect.objectContaining({reason:'credential-warn',detail:'note-00.md'})]);
      } else expect(await runRemote(options)).toMatchObject({mode:'remote',code:0});
      expect(request.manifest.git.head).toBe(head);
      if(rsync)expect(request.bundle).toBeUndefined();
      else expect(request.bundle.mode).toBe('incremental');
      expect(actions).toContain('run');
      if(kind==='no callback'||kind==='throwing callback') {
        // Never dropped silently: the default sink receives the warning.
        expect(warningSink).toHaveBeenCalledWith('credential-warn','note-00.md: high-entropy-key');
      } else expect(warningSink).not.toHaveBeenCalled();
      if(kind==='no callback')expect(onWarning).not.toHaveBeenCalled();
      else if(kind!=='admission log') {
        expect(onWarning).toHaveBeenCalledTimes(Math.min(count,20));
        expect(onWarning).toHaveBeenCalledWith('credential-warn',`${rsync?'token-notes.md':'note-00.md'}: high-entropy-key`);
      }
      expect(JSON.stringify(onWarning.mock.calls)).not.toContain('q8Zr2LmX9vT4pW7kJ1nB5cY3');
    });
});

describe('what the client prints and saves about a refusal or a warning', () => {
  // All values are made at run time.
  const made = () => `ZqMark${randomBytes(4).toString('hex')}`;
  // Each piece alternates letters and digits, made at run time.
  const mixed = n => Array.from(randomBytes(n), (b, i) => i % 2 ? String(b % 10) : 'abcdefghijklmnopqrstuvwxyz'[b % 26]).join('');
  const answering = async call => {
    if (call.file === 'git') return exec(call);
    if (call.file === 'rsync') return { code: 0, stdout: '' };
    const action = call.args.at(-1).split(' ').at(-1);
    if (action === 'true') return { code: 0, stdout: '' };
    if (action === 'bases') return { code: 254, stdout: '' };
    if (action === 'prepare') return { code: 0, stdout: JSON.stringify({ run: 'r-' + JSON.parse(call.input).nonce,
      capabilities: { commandClasses: 1, gitWorktree: 2, gitBundle: 1, gitBundleBase: runnerMain, gitBundleMainAgeMs: 0 } }) };
    return { code: 255, stdout: '' };
  };

  it('the refusal line names the file only', async () => {
    const token = 'ghp_' + randomBytes(18).toString('hex');
    await commit(lane, { 'package-lock.json': '{"lockfileVersion":3,"packages":{}}\n', 'notes.txt': `key ${token}\n`,
      'a.test.mjs': "import {execFileSync} from 'node:child_process';\nexecFileSync('git',['status']);\n" }, 'history');
    const logged = [];
    const result = await runRemote({ cwd: lane, argv: ['npm', 'run', 'test:unit', '--', 'a.test.mjs'], env: {},
      transport: 'git-bundle', exec: answering, log: text => logged.push(text) });
    expect(logged.join('')).toContain('bundle: refused (bundle-credential-hit: notes.txt); falling back\n');
    expect(logged.join('')).not.toContain('github-token');
    expect(logged.join('')).not.toContain(token);
    expect(result).toMatchObject({ reason: 'bundle-credential-hit', detail: 'notes.txt: github-token' });
  });

  const warned = async (name, options) => {
    const content = `key: ${randomBytes(24).toString('base64url')}`;
    await commit(lane, { 'package-lock.json': '{"lockfileVersion":3,"packages":{}}\n', [name]: content }, 'history');
    const logged = [], pool = join(root, 'pool');
    await runRemote({ cwd: lane, argv: ['npm', 'run', 'check:standards'], env: { LANE_POOL_ROOT: pool }, transport: 'git-bundle',
      exec: answering, log: text => logged.push(text), ...options });
    return { logged, rows: async () => (await fs.readFile(join(pool, '.admission', 'heavy', 'remote-fallbacks.jsonl'), 'utf8'))
      .trim().split('\n').map(JSON.parse) };
  };

  it.each([['a short name stays', () => 'note.md', name => `${name}: high-entropy-key`],
    ['a name in the form of a key is left out', () => `${randomBytes(20).toString('hex')}.md`, () => 'unavailable'],
    ['another form of name is left out', () => `${mixed(8)}_${mixed(8)}_${mixed(8)}.md`, () => 'unavailable'],
    ['a second other form of name is left out', () => `plan: ${mixed(8)}.md`, () => 'unavailable']])(
    'the client\'s own warning row: %s', async (_case, file, kept) => {
      const name = file(), sent = await warned(name, {});
      await vi.waitFor(async () => expect(await sent.rows()).toEqual(
        [expect.objectContaining({ reason: 'credential-warn', detail: kept(name) })]));
    });

  it('the admission row for a name outside the form holds the fixed word', async () => {
    const content = `key: ${randomBytes(24).toString('base64url')}`;
    await commit(lane, { 'package-lock.json': '{"lockfileVersion":3,"packages":{}}\n', 'plan: draft.md': content }, 'history');
    const lockRoot = join(root, 'heavy');
    const policy = resolveAdmissionPolicy({ platform: { remote: { enabled: true, mode: 'always', transport: 'git-bundle' } } });
    const { easternTimestamp } = await import('../forge-exec-run.mjs');
    await runWithRemoteDecision({ argv: ['npm', 'run', 'check:standards'], cwd: lane, env: { WE_HEAVY_CONFIRM_WAIT_MS: '0' }, policy, lockRoot,
      targetExec: async () => ({ code: 0 }), log: () => {},
      readTelemetry: async () => ({ sampledAtET: easternTimestamp(Date.now()), cores: 8, loadPerCore: 0.1, memFreePct: 90, activeRuns: 0, recent: [] }),
      remoteExec: request => runRemote({ ...request, env: {}, exec: answering, log: () => {} }) });
    const rows = (await fs.readFile(join(lockRoot, 'remote-fallbacks.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
    expect(rows.filter(row => row.reason === 'credential-warn').map(row => row.detail)).toEqual(['withheld']);
  });

  // What a callback may return, each failing with a text made at run time.
  const returned = [
    ['a promise', text => () => Promise.reject(new Error(text))],
    ['an object with an asynchronous then', text => () => ({ then: async () => { throw new Error(text); } })],
    ['an object whose then returns a promise', text => () => ({ then: () => Promise.reject(new Error(text)) })],
    ['an object whose then throws', text => () => ({ then: () => { throw new Error(text); } })],
    ['an object that answers twice', text => () => ({ then: (_done, fail) => { fail(new Error(text)); return Promise.reject(new Error(text)); } })],
    ['a thenable resolving to a rejected promise', text => () => ({ then(resolve) { resolve(Promise.reject(new Error(text))); } })],
    ['a thenable resolving asynchronously to a rejected promise', text => () => ({ then(resolve) {
      queueMicrotask(() => resolve(Promise.reject(new Error(text))));
    } })],
    ['a thenable resolving to another rejecting thenable', text => () => ({ then(resolve) {
      resolve({ then(nestedResolve) { nestedResolve(Promise.reject(new Error(text))); } });
    } })],
    ['a thenable resolving to a value whose then getter throws', text => () => ({ then(resolve) {
      resolve({ get then() { throw new Error(text); } });
    } })],
  ];
  it.each(returned)('a warning callback may return %s', async (_form, make) => {
    const mark = made(), warningSink = vi.fn(), onWarning = vi.fn(make(`db_password=${mark}`));
    const sent = await warned('note.md', { warningSink, onWarning });
    await vi.waitFor(() => expect(warningSink).toHaveBeenCalledWith('credential-warn', 'note.md: high-entropy-key'));
    await new Promise(resolve => setImmediate(resolve));
    expect(warningSink.mock.calls.length).toBe(onWarning.mock.calls.length);
    expect(sent.logged.join('')).toContain('remote-exec: onWarning callback failed (error); recording the warning');
    expect(sent.logged.join('')).not.toContain(mark);
  });

  it.each(['synchronous', 'microtask'])('a %s resolving thenable is not followed, and the client saves the warning', async timing => {
    const resolved = vi.fn(), warningSink = vi.fn(), transport = vi.fn(answering);
    const onWarning = vi.fn(() => ({ then(resolve) {
      const finish = () => { resolve(); resolved(); };
      if (timing === 'microtask') queueMicrotask(finish);
      else finish();
    } }));
    const sent = await warned('note.md', { warningSink, onWarning, exec: transport });
    await new Promise(resolve => setImmediate(resolve));
    expect(onWarning).toHaveBeenCalledWith('credential-warn', 'note.md: high-entropy-key');
    expect(resolved).not.toHaveBeenCalled();
    expect(warningSink.mock.calls.length).toBe(onWarning.mock.calls.length);
    expect(sent.logged.join('')).toContain('remote-exec: onWarning callback failed (error); recording the warning');
    expect(transport.mock.calls.some(([call]) => call.file === 'ssh' && call.args.at(-1).split(' ').at(-1) === 'run')).toBe(true);
  });

  // The promise is the callback's own: after the call it is as it was before.
  it.each([
    ['no constructor of its own', () => {}],
    ['a constructor of its own', promise => Object.defineProperty(promise, 'constructor', { configurable: true, enumerable: true, value: promise.constructor })],
  ])('a promise of a subclass with %s is left unchanged', async (_form, prepare) => {
    class Own extends Promise {}
    const answers = [], before = [];
    const onWarning = () => {
      const promise = Own.resolve();
      prepare(promise);
      answers.push(promise);
      before.push(Object.getOwnPropertyDescriptor(promise, 'constructor'));
      return promise;
    };
    await warned('note.md', { warningSink: vi.fn(), onWarning });
    expect(answers.length).toBeGreaterThan(0);
    expect(answers.map(promise => Object.getOwnPropertyDescriptor(promise, 'constructor'))).toEqual(before);
    for (const promise of answers) expect(promise.then(() => {})).toBeInstanceOf(Own);
  });

  it('a warning callback may return a value that is no promise', async () => {
    const warningSink = vi.fn(), onWarning = vi.fn(() => ({ then: 1 }));
    await warned('note.md', { warningSink, onWarning });
    expect(onWarning).toHaveBeenCalled();
    expect(warningSink).not.toHaveBeenCalled();
  });

  // In a child process, so that how the process ends is part of the result.
  it.each([
    ['an object whose then hands over a second object', 'nested'],
    ['an object with an asynchronous then', 'one'],
    ['an object whose then cannot be read', 'getter'],
    ['a rejecting async function', 'async'],
    ['a native promise that will not say what made it', 'maker'],
    ['a native promise with a non-configurable, writable constructor', 'fixed'],
    ['an object whose then hands over a second object, from the sink', 'sink-nested'],
    ['an object with an asynchronous then, from the sink', 'sink-one'],
    ['a rejecting async function, from the sink', 'sink-async'],
    ['a native promise that will not say what made it, from the sink', 'sink-maker'],
  ])('the process ends well and the warning is handled once when the answer is %s', async (_form, kind) => {
    await commit(lane, { 'package-lock.json': '{"lockfileVersion":3,"packages":{}}\n',
      'note.md': `key: ${randomBytes(24).toString('base64url')}` }, 'history');
    const pool = join(root, 'pool');
    const child = `
      const [module, cwd, pool, main, kind] = process.argv.slice(1);
      const { runRemote, defaultExec } = await import(module);
      const exec = async call => {
        if (call.file === 'git') return defaultExec(call);
        if (call.file === 'rsync') return { code: 0, stdout: '' };
        const action = call.args.at(-1).split(' ').at(-1);
        if (action === 'true') return { code: 0, stdout: '' };
        if (action === 'bases') return { code: 254, stdout: '' };
        if (action === 'prepare') return { code: 0, stdout: JSON.stringify({ run: 'r-' + JSON.parse(call.input).nonce,
          capabilities: { commandClasses: 1, gitWorktree: 2, gitBundle: 1, gitBundleBase: main, gitBundleMainAgeMs: 0 } }) };
        return { code: 255, stdout: '' };
      };
      const bad = async () => { throw new Error('made to fail'); };
      const answers = {
        nested: () => ({ then: () => ({ then: bad }) }),
        one: () => ({ then: bad }),
        getter: () => ({ get then() { throw new Error('made to fail'); } }),
        async: bad,
        maker: () => Object.defineProperty(bad(), 'constructor', { configurable: true, get() { throw new Error('made to fail'); } }),
        fixed: () => Object.defineProperty(bad(), 'constructor', { writable: true, value: 0 }),
      };
      let calls = 0, unsaved = 0;
      const sink = kind.startsWith('sink-');
      const answer = () => { calls += 1; return answers[kind.replace('sink-', '')](); };
      await runRemote({ cwd, argv: ['npm', 'run', 'check:standards'], env: { LANE_POOL_ROOT: pool }, transport: 'git-bundle',
        exec, log: text => { if (text.includes('could not record')) unsaved += 1; },
        ...(sink ? { warningSink: answer } : { onWarning: answer }) });
      process.on('exit', () => process.stdout.write(calls + ' ' + unsaved));
    `;
    const module = new URL('../remote-exec.mjs', import.meta.url).href;
    const ended = spawnSync(process.execPath, ['--input-type=module', '-e', child, module, lane, pool, runnerMain, kind],
      { encoding: 'utf8', timeout: 60_000 });
    // A sink that did not save is reported in one line; the client's own row is saved otherwise.
    const sink = kind.startsWith('sink-');
    expect({ status: ended.status, counts: ended.stdout }).toEqual({ status: 0, counts: sink ? '1 1' : '1 0' });
    if (sink) return;
    const rows = (await fs.readFile(join(pool, '.admission', 'heavy', 'remote-fallbacks.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
    expect(rows.map(row => [row.reason, row.detail])).toEqual([['credential-warn', 'note.md: high-entropy-key']]);
  });

  it('the client\'s own warning row holds the fixed word for a field of another form', async () => {
    const field = `key_${mixed(8)}_${mixed(8)}_${mixed(8)}`;
    await commit(lane, { 'package-lock.json': '{"lockfileVersion":3,"packages":{}}\n',
      'note.md': `${field}: ${randomBytes(24).toString('base64url')}` }, 'history');
    const pool = join(root, 'pool');
    await runRemote({ cwd: lane, argv: ['npm', 'run', 'check:standards'], env: { LANE_POOL_ROOT: pool }, transport: 'git-bundle',
      exec: answering, log: () => {} });
    await vi.waitFor(async () => expect((await fs.readFile(join(pool, '.admission', 'heavy', 'remote-fallbacks.jsonl'), 'utf8'))
      .trim().split('\n').map(line => JSON.parse(line).detail)).toEqual(['unavailable']));
  });

  it.each(['excluded-source-file', 'bundle-credential-hit', 'sibling-inventory-failed'])('the returned detail of %s judges the name', kind => {
    const detail = name => kind === 'sibling-inventory-failed' ? name : `${name}: high-entropy-key`;
    expect(safeFallbackDetail(kind, detail(`${mixed(8)}_${mixed(8)}_${mixed(8)}.md`))).toBe('unavailable');
    expect(safeFallbackDetail(kind, detail('note.md'))).toBe(detail('note.md'));
  });

  it.each(['excluded-source-file', 'bundle-credential-hit'])('the returned detail of %s judges the rule too', kind => {
    expect(safeFallbackDetail(kind, `note.md: key_${mixed(8)}_${mixed(8)}_${mixed(8)}`)).toBe('unavailable');
    expect(safeFallbackDetail(kind, 'note.md: high-entropy-field-sha256-0123456789ab')).toBe('note.md: high-entropy-field-sha256-0123456789ab');
  });

  // An error's own text in the forms a masker can miss: quoted with blanks, a lowercase name, several lines, cut short.
  const forms = [
    ['quoted with blanks', mark => `password = "${mark} two words"`],
    ['a lowercase name', mark => `db_password=${mark}`],
    ['several lines', mark => `token: |\n  ${mark}\n  second line`],
    ['cut short', mark => `${'x'.repeat(190)} ghp_${mark}`],
  ];
  it.each(forms)('a failing warning callback prints a code, never its text: %s', async (_form, text) => {
    const mark = made(), warningSink = vi.fn();
    const sent = await warned('note.md', { warningSink, onWarning: () => { throw new Error(text(mark)); } });
    expect(sent.logged.join('')).toContain('remote-exec: onWarning callback failed (error); recording the warning');
    expect(sent.logged.join('')).not.toContain(mark.slice(0, 6));
  });

  it.each([['throws', text => () => { throw new Error(text); }], ['rejects', text => async () => { throw new Error(text); }]])(
    'a warning sink that %s prints a code, never its text', async (_form, sink) => {
      const mark = made();
      const sent = await warned('note.md', { warningSink: sink(`password = "${mark}"`) });
      await vi.waitFor(() => expect(sent.logged.join('')).toContain('remote-exec: could not record credential-warn: error\n'));
      expect(sent.logged.join('')).not.toContain(mark);
    });
});

describe('R830/R823 reviewed allow-list for tracked key-handling code', () => {
  // A key LABEL in code (finding private-key), not a PEM header or a token.
  const keyish = '// handles keys\nconst label = "PRIVATE ' + 'KEY";\n';
  const tokenish = 'const t = "ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8";\n';
  // `publicText` is the version that is ALREADY in the public base history (then replaced there), so re-adding it in
  // the range is flagged by the scan but is exactly-public content.
  const mk = async (allowText, publicText = null) => {
    const repo = mkdtempSync(join(process.env.TMPDIR ?? '/tmp', 'gbt-allow-')); made.push(repo);
    git(repo, 'init', '-q', '-b', 'main');
    await fs.mkdir(join(repo, 'scripts/readiness'), { recursive: true }); await fs.mkdir(join(repo, 'lib'), { recursive: true });
    if (publicText !== null) await commit(repo, { 'lib/shim.mjs': publicText }, 'public history');
    const files = { 'a.txt': 'base\n', ...(publicText !== null ? { 'lib/shim.mjs': 'clean\n' } : {}) };
    if (allowText) files['scripts/readiness/bundle-scan-allowlist.json'] = allowText;
    return { repo, base: await commit(repo, files, 'public base') };
  };
  const put = async (repo, files, msg) => { for (const n of Object.keys(files)) await fs.mkdir(join(repo, n, '..'), { recursive: true }); return commit(repo, files, msg); };
  const doc = (path, text, findings) => JSON.stringify({ entries: [{ path, sha256: hash(text), findings }] });
  const scan = (repo, base, head) => scanBundleRange({ cwd: repo, head, prerequisite: base, exec });

  it('lets a listed path with the matching hash through when the blob is already public', async () => {
    const { repo, base } = await mk(doc('lib/shim.mjs', keyish, ['private-key']), keyish);
    expect(await scan(repo, base, await put(repo, { 'lib/shim.mjs': keyish }, 'shim'))).toBeNull();
  });
  it('refuses a listed hash whose blob was never public', async () => {
    const { repo, base } = await mk(doc('lib/shim.mjs', keyish, ['private-key']));
    expect(await scan(repo, base, await put(repo, { 'lib/shim.mjs': keyish }, 'shim'))).toMatchObject({ path: 'lib/shim.mjs', finding: 'private-key' });
  });
  it('re-triggers the scan when the content changes (hash differs)', async () => {
    const { repo, base } = await mk(doc('lib/shim.mjs', keyish, ['private-key']), keyish);
    expect(await scan(repo, base, await put(repo, { 'lib/shim.mjs': keyish + '// edited\n' }, 'edit'))).toMatchObject({ path: 'lib/shim.mjs', finding: 'private-key' });
  });
  it('still refuses a real-looking key in an unlisted file', async () => {
    const { repo, base } = await mk(doc('lib/shim.mjs', keyish, ['private-key']), keyish);
    expect(await scan(repo, base, await put(repo, { 'notes/untracked-key.txt': keyish }, 'leak'))).toMatchObject({ path: 'notes/untracked-key.txt', finding: 'private-key' });
  });
  it('never lets a real token format be listed away', async () => {
    const { repo, base } = await mk(doc('lib/shim.mjs', tokenish, ['github-token']), tokenish);
    expect(await scan(repo, base, await put(repo, { 'lib/shim.mjs': tokenish }, 'tok'))).toMatchObject({ path: 'lib/shim.mjs', finding: 'github-token' });
  });
  it('refuses a listed file that also hides another finding', async () => {
    const hidden = keyish + tokenish;
    const { repo, base } = await mk(doc('lib/shim.mjs', hidden, ['private-key']), hidden);
    expect(await scan(repo, base, await put(repo, { 'lib/shim.mjs': hidden }, 'shim'))).toMatchObject({ path: 'lib/shim.mjs' });
  });
  it('refuses a listed file that carries a key body (long base64 lines)', async () => {
    const body = keyish + 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7VJTUt9Us8cKj\nMzEfYyjiWA4R4/M2bS1GB4t7NXp98C3SC6dVMvDuictGeurT8jNbvJZHtCSuYEvu\n';
    const { repo, base } = await mk(doc('lib/shim.mjs', body, ['private-key']), body);
    expect(await scan(repo, base, await put(repo, { 'lib/shim.mjs': body }, 'shim'))).toMatchObject({ path: 'lib/shim.mjs' });
  });
  it('refuses a UTF-16 token hidden next to a listed encoding finding', async () => {
    const bytesOf = Buffer.concat([Buffer.from(keyish + '\0'), Buffer.from('ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8', 'utf16le')]);
    const { repo, base } = await mk(JSON.stringify({ entries: [{ path: 'lib/shim.mjs', sha256: createHash('sha256').update(bytesOf).digest('hex'), findings: ['private-key', 'unsupported-text-encoding'] }] }));
    await fs.writeFile(join(repo, 'lib/shim.mjs'), bytesOf); git(repo, 'add', '--', 'lib/shim.mjs'); git(repo, ...ident, 'commit', '-q', '-m', 'utf16');
    expect(await scan(repo, base, git(repo, 'rev-parse', 'HEAD'))).toMatchObject({ path: 'lib/shim.mjs' });
  });
  it('ignores an allow-list the range itself adds (only the public base counts)', async () => {
    const { repo, base } = await mk(null, keyish);
    await put(repo, { 'scripts/readiness/bundle-scan-allowlist.json': doc('lib/shim.mjs', keyish, ['private-key']) }, 'self-allow');
    expect(await scan(repo, base, await put(repo, { 'lib/shim.mjs': keyish }, 'shim'))).toMatchObject({ path: 'lib/shim.mjs', finding: 'private-key' });
  });
});
