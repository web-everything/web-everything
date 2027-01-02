/**
 * A launcher checks the lane before its first remote call, and its fetches stay in the lane's own repository.
 * Real git on made-up repositories. The made-up program only leaves a mark. A stand-in `git` on PATH records every
 * remote call and keeps all of them on this host.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { CONSTELLATION_REPOS } from '../lib/constellation-repos.mjs';
import { laneSettingsRefusal, launcherGitEnv } from '../lib/lane-git-hardening.mjs';
import { launcherPush } from '../lib/launcher-push-guard.mjs';

const HTTPS = `https://github.com/${CONSTELLATION_REPOS.we.slug}.git`;
const SSH = `git@github.com:${CONSTELLATION_REPOS.we.slug}.git`;
const BASE_REFSPEC = '+refs/heads/main:refs/remotes/origin/main';
const OWN = '--no-recurse-submodules';
const realGit = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();

let root;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'first-remote-call-')); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

const git = (dir, ...args) => execFileSync(realGit, ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args],
  { stdio: 'pipe', encoding: 'utf8' }).trim();
const bare = (name) => {
  const dir = join(root, name);
  execFileSync(realGit, ['init', '-q', '--bare', '-b', 'main', dir]);
  return dir;
};

/** A repository on a branch of its own; `inPool` puts it where a lane of the web-everything pool is. */
function checkout(address, { inPool = true, dir = inPool ? join(root, '.lanes', CONSTELLATION_REPOS.we.dirs[0], 'lane-1') : join(root, 'plain') } = {}) {
  mkdirSync(dir, { recursive: true });
  execFileSync(realGit, ['init', '-q', '-b', 'main', dir]);
  writeFileSync(join(dir, 'a.txt'), 'one\n');
  git(dir, 'add', 'a.txt');
  git(dir, 'commit', '-qm', 'one');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(dir, 'checkout', '-qb', 'lane/x');
  writeFileSync(join(dir, 'a.txt'), 'two\n');
  git(dir, 'add', 'a.txt');
  git(dir, 'commit', '-qm', 'two');
  git(dir, 'remote', 'add', 'origin', address);
  return dir;
}

/** A program that only leaves a mark. With `serves` it then answers as that git command does. */
function program(serves = '') {
  const mark = join(root, 'program-ran');
  const file = join(root, 'program.sh');
  writeFileSync(file, `#!/bin/sh\n: > '${mark}'\n${serves ? `exec ${serves} "$@"` : 'exit 1'}\n`, { mode: 0o755 });
  return { file, mark };
}

/**
 * The stand-in `git`. Every remote call is written down with whether the hooks were off; `all` gives the local calls too. `fake` calls answer with
 * nothing; `reroute` sends the made-up hosted address to a repository on this host; `plant` changes the folder's
 * settings the first time a command holding `when` is run.
 */
function standIn({ fake = [], reroute = null, plant = null } = {}) {
  const bin = join(root, 'bin');
  const log = join(root, 'remote-calls.jsonl');
  const every = join(root, 'all-calls.jsonl');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'git'), `#!${process.execPath}
const { spawnSync, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const cfg = ${JSON.stringify({ fake, reroute, plant, log, every, real: realGit, done: join(root, 'planted'), hosted: HTTPS })};
let args = process.argv.slice(2);
const env = { ...process.env };
const verb = args.find((a) => ['fetch', 'push', 'ls-remote'].includes(a));
const hooksOff = Object.keys(env).some((k) => /^GIT_CONFIG_VALUE_/.test(k) && env[k] === '/dev/null');
const sshPinned = Object.keys(env).some((k) => /^GIT_CONFIG_KEY_/.test(k) && env[k].toLowerCase() === 'core.sshcommand'
  && env[k.replace('_KEY_', '_VALUE_')] === 'ssh');
fs.appendFileSync(cfg.every, JSON.stringify({ args, hooksOff, sshPinned, home: env.HOME, cwd: process.cwd(), commonDir: env.GIT_COMMON_DIR }) + '\\n');
if (verb) fs.appendFileSync(cfg.log, JSON.stringify({ verb, args, hooksOff }) + '\\n');
if (cfg.plant && !fs.existsSync(cfg.done) && args.join(' ').includes(cfg.plant.when)) {
  fs.writeFileSync(cfg.done, '');
  for (const cmd of cfg.plant.git) execFileSync(cfg.real, ['-C', cfg.plant.dir, ...cmd]);
} else if (cfg.plant?.back && fs.existsSync(cfg.done) && args.includes('--show-origin')) {
  // Every look at the lane's settings reads them twice: the third read is the next look, which finds them in order.
  fs.appendFileSync(cfg.done, '.');
  if (fs.readFileSync(cfg.done, 'utf8').length === 3) for (const cmd of cfg.plant.back) execFileSync(cfg.real, ['-C', cfg.plant.dir, ...cmd]);
}
if (verb && cfg.fake.includes(verb)) process.exit(0);
if (verb && cfg.reroute) {
  delete env.GIT_ALLOW_PROTOCOL;
  args = ['-c', 'url.' + cfg.reroute + '.insteadOf=' + cfg.hosted, '-c', 'protocol.file.allow=always', ...args];
}
const r = spawnSync(cfg.real, args, { stdio: 'inherit', env });
process.exit(r.status === null ? 1 : r.status);
`, { mode: 0o755 });
  const rows = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
  return { bin, calls: () => rows(log), all: () => rows(every) };
}

/** The pr-land command. The audit gate is the real one unless `gate` is false. */
function land(dir, { bin, args, gate = true, realSizeAdmission = false, recordBatch = false, env = {}, body = 'Update a leaf card.', pr = 'listOpenByHead: () => [], viewPr: () => ({ labels: [], comments: [], body: "" })' }) {
  const forge = join(root, 'forge');
  mkdirSync(forge, { recursive: true });
  writeFileSync(join(forge, 'gh'), '#!/bin/sh\necho \'[]\'\n', { mode: 0o755 });
  const scripts = pathToFileURL(resolve('scripts') + '/').href;
  const stubs = {
    ...(gate ? {} : { './operations/canonical-audit-gate.mjs': 'export const checkCanonicalAuditForOpen = () => ({ ok: true });' }),
    './lib/lane-verify.mjs': 'export const readVerifyMarker = () => null; export const verifyGateDecision = () => ({ ok: true });',
    './conveyor/fix-procedure.mjs': 'export const pushRefusal = () => null; export const repoKeyForCheckout = () => "we";',
    ...(realSizeAdmission ? {} : { './lib/pr-size-admission.mjs': 'export const createSizeAdmissionRunner = () => async request => ({ body: request.body, status: "small" });' }),
    './lib/forge-land-provider.mjs': `export const createGhLandProvider = (options) => (globalThis.forgeOptions = options, { ensureLabel: () => {}, addLabel: () => {}, removeLabel: () => {}, editBody: () => {}, guardBodyWrites: () => {}, ${pr} });`,
  };
  const loader = join(root, 'loader.mjs');
  const preload = join(root, 'preload.mjs');
  writeFileSync(loader, `const stubs = ${JSON.stringify(stubs)};
    export async function resolve(specifier, context, next) {
      if (${recordBatch} && context.parentURL === ${JSON.stringify(`${scripts}lib/pr-size-admission.mjs`)} && specifier === '../operations/card-batch-file.mjs') {
        const original = new URL(specifier, context.parentURL).href;
        const source = 'export * from ' + JSON.stringify(original) + '; import { fileIntoBatch as real } from ' + JSON.stringify(original)
          + '; export const fileIntoBatch = (input, options) => real(input, { ...options, stateDir: ' + ${JSON.stringify(JSON.stringify(root))}
          + ', log: () => {}, admit: async () => ({ action: "append", batchRef: "lane/card-batch-filing-test" }), launch: () => {} });';
        return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
      }
      if (context.parentURL === ${JSON.stringify(`${scripts}pr-land.mjs`)} && stubs[specifier]) {
        const original = new URL(specifier, context.parentURL).href;
        return { url: 'data:text/javascript,' + encodeURIComponent('export * from ' + JSON.stringify(original) + ';' + stubs[specifier]), shortCircuit: true };
      }
      return next(specifier, context);
    }`);
  writeFileSync(preload, `import { register } from 'node:module';
    register(${JSON.stringify(pathToFileURL(loader).href)});`);
  const child = spawnSync(process.execPath, ['--import', preload, resolve('scripts/pr-land.mjs'), `--repo=${dir}`,
    '--ref=lane/x', ...args, '--json', `--body=${body}`], {
    cwd: dir, encoding: 'utf8', timeout: 90_000, maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, HOME: join(root, 'home'), TMPDIR: root, WE_COORDINATION_ROOT: root, WE_POLICY_CASCADE_LOG: '0', WE_REVIEW_LEDGER_MODE: 'off', ...env, PATH: `${forge}:${bin}:${process.env.PATH}` },
  });
  const line = child.stdout.split('\n').filter((l) => l.startsWith('{')).at(-1);
  return { status: child.status, out: child.stdout + child.stderr, result: line ? JSON.parse(line) : null };
}

describe('pr-land checks the lane before its first remote call', () => {
  it.each([
    ['--check', ['--check']],
    ['a dry run', ['--dry-run']],
    ['a draft check', ['--park=review:human', '--draft', '--check']],
    ['an open', ['--no-wait']],
  ])('asks a refused lane for nothing remote: %s', (_mode, args) => {
    const dir = checkout(SSH);
    const { file, mark } = program();
    git(dir, 'config', 'core.sshCommand', file);
    // The check refuses this one; the one above is what a call with no check would start.
    git(dir, 'config', 'remote.origin.uploadpack', file);
    const { bin, calls } = standIn();
    const ran = land(dir, { bin, args });
    expect(existsSync(mark), ran.out).toBe(false);
    expect(calls()).toEqual([]);
    expect(ran.status, ran.out).toBe(3);
    expect(ran.result.reason).toBe('push-failed');
    expect(ran.result.detail).toMatch(/git settings/);
  }, 120_000);

  it('hands the audit gate the checked way to read main, and leaves its other answers as they were', () => {
    const dir = checkout(HTTPS);
    const { bin, calls } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    // The audit record is read from the caller's home: a made-up one with a broken line says that it still is.
    const home = join(root, 'caller-home');
    mkdirSync(join(home, 'workspace', '.operations', 'coordination'), { recursive: true });
    writeFileSync(join(home, 'workspace', '.operations', 'coordination', 'audits.jsonl'), 'not a record\n');
    const ran = land(dir, { bin, args: ['--check'], env: { HOME: home } });
    expect(ran.out).toMatch(/unreadable\/truncated line/);
    const fetches = calls().filter((c) => c.verb === 'fetch');
    expect(fetches.some((c) => c.args.join(' ') === `fetch ${OWN} origin main`), ran.out).toBe(true);
    expect(calls().filter((c) => !c.hooksOff || !c.args.includes(OWN))).toEqual([]);
  }, 120_000);

  it('runs every git call of the audit gate under the checked settings, its helper\'s calls too', () => {
    const dir = checkout(HTTPS);
    const { bin, all } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const home = join(root, 'caller-home');
    mkdirSync(join(home, 'workspace', '.operations', 'coordination'), { recursive: true });
    const hex = (n) => randomBytes(n).toString('hex');
    // A record of another head with a fingerprint makes the gate work out the live one.
    writeFileSync(join(home, 'workspace', '.operations', 'coordination', 'audits.jsonl'), `${JSON.stringify({ head: hex(20), base: hex(20),
      questionHash: hex(32), at: new Date().toISOString(), fingerprint: hex(32), verdict: 'NOT WEAKENED', findings: [] })}\n`);
    const ran = land(dir, { bin, args: ['--check'], env: { HOME: home } });
    const gate = all().filter((c) => c.args[0] === '-C' && c.args[1] === dir);
    const diffs = gate.filter((c) => c.args.includes('--ignore-submodules=none'));
    expect(diffs.length > 1, ran.out).toBe(true);
    expect(gate.filter((c) => !c.hooksOff || c.home === home)).toEqual([]);
  }, 120_000);

  it.each([
    ['--check', ['--check']],
    ['a draft check', ['--park=review:human', '--draft', '--check']],
  ])('goes on working in an ordinary lane: %s', (_mode, args) => {
    const dir = checkout(HTTPS);
    const { bin, calls } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const ran = land(dir, { bin, args, gate: false });
    expect(ran.result?.reason, ran.out).toBe('check-ok');
    expect(calls().filter((c) => c.verb !== 'fetch' || !c.args.includes(OWN))).toEqual([]);
  }, 120_000);

  it('gives local git calls and the locus-lint child the checked environment', () => {
    const dir = checkout(HTTPS);
    git(dir, 'config', 'extensions.partialClone', 'origin');
    git(dir, 'config', 'remote.origin.promisor', 'true');
    git(dir, 'config', 'core.sshCommand', 'false');
    const { bin, all } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const ran = land(dir, { bin, args: ['--check'], gate: false });
    expect(ran.result?.reason, ran.out).toBe('check-ok');
    const localReads = all().filter((c) => c.args.includes('diff') || c.args.includes('log'));
    expect(localReads.some((c) => c.args.includes('--name-only')), ran.out).toBe(true);
    expect(localReads.some((c) => c.args.includes('--diff-filter=ACMR')), ran.out).toBe(true);
    expect(localReads.filter((c) => !c.sshPinned)).toEqual([]);
  }, 120_000);

  it('uses the pinned transport for a local diff that needs a missing promisor tree', () => {
    const dir = checkout(SSH);
    const tree = git(dir, 'rev-parse', 'origin/main^{tree}');
    git(dir, 'config', 'extensions.partialClone', 'origin');
    git(dir, 'config', 'remote.origin.promisor', 'true');
    git(dir, 'config', 'core.sshCommand', 'false');
    renameSync(join(dir, '.git', 'objects', tree.slice(0, 2), tree.slice(2)), join(root, 'missing-tree'));
    const { bin, all } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const transport = join(root, 'trusted-transport');
    // A trusted ssh stand-in records lazy fetches and returns failure without opening a connection.
    writeFileSync(join(bin, 'ssh'), `#!/bin/sh\n: > '${transport}'\nexit 1\n`, { mode: 0o755 });
    const ran = land(dir, { bin, args: ['--check'], gate: false, env: { GIT_NO_LAZY_FETCH: undefined } });
    expect(all().some((c) => c.args.includes('diff'))).toBe(true);
    expect(existsSync(transport), ran.out).toBe(true);
    expect(existsSync(join(dir, '.git', 'objects', tree.slice(0, 2), tree.slice(2)))).toBe(false);
  }, 120_000);

  it.each(['text', 'binary'])('runs the real size-admission reader under the checked environment (%s)', (kind) => {
    const dir = checkout(HTTPS);
    if (kind === 'binary') {
      writeFileSync(join(dir, '.gitattributes'), 'a.txt -diff\n');
      git(dir, 'add', '.gitattributes');
      git(dir, 'commit', '-qm', 'binary attributes');
    }
    const sha = git(dir, 'rev-parse', 'HEAD');
    const { bin, all } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const ran = land(dir, { bin, args: ['--no-wait'], gate: false, realSizeAdmission: true,
      pr: `listOpenByHead: () => [{ number: 7 }], viewPr: () => ({ headRefOid: ${JSON.stringify(sha)}, labels: [], comments: [], body: "Update a leaf card." })` });
    expect(ran.result?.reason, ran.out).toBe('opened');
    // Unlike review scoring, the production size reader uses --no-relative and --text.
    const sizeDiffs = all().filter((c) => c.args.includes('--numstat') && c.args.includes('--no-relative'));
    expect(sizeDiffs, ran.out).toHaveLength(1);
    expect(sizeDiffs[0].args).toContain('--text');
    expect(sizeDiffs[0]).toMatchObject({ sshPinned: true, hooksOff: true });
    const sizeAt = all().findIndex((c) => c.args.includes('--numstat') && c.args.includes('--no-relative'));
    const sizeReads = all().slice(sizeAt - 3, sizeAt + 1);
    expect(sizeReads.slice(0, 3).every((c) => c.args.includes('rev-parse'))).toBe(true);
    expect(sizeReads.every((c) => c.sshPinned && c.hooksOff)).toBe(true);
    if (kind === 'binary') {
      const blobReads = all().filter((c) => c.args.includes('--literal-pathspecs'));
      expect(blobReads.some((c) => c.args.includes('ls-tree'))).toBe(true);
      expect(blobReads.some((c) => c.args.includes('cat-file'))).toBe(true);
      expect(blobReads.every((c) => c.sshPinned && c.hooksOff)).toBe(true);
    }
  }, 120_000);

  it('keeps split-card publication reads and its base fetch under the checked environment', () => {
    const dir = checkout(HTTPS);
    writeFileSync(join(dir, 'a.txt'), 'changed\n'.repeat(301));
    git(dir, 'add', 'a.txt');
    git(dir, 'commit', '-qm', 'oversized change');
    const sha = git(dir, 'rev-parse', 'HEAD');
    const key = createHash('sha256').update(JSON.stringify([CONSTELLATION_REPOS.we.slug, sha])).digest('hex');
    mkdirSync(join(dir, 'backlog'));
    writeFileSync(join(dir, 'backlog/xsplit-test.md'), `size-split-key:${key}. Pending split card.\n`);
    const { bin, all } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const ran = land(dir, { bin, args: ['--no-wait'], gate: false, realSizeAdmission: true, recordBatch: true,
      pr: `listOpenByHead: () => [{ number: 7 }], viewPr: () => ({ headRefOid: ${JSON.stringify(sha)}, labels: [], comments: [], body: "Update a leaf card." })` });
    expect(ran.result?.reason, ran.out).toBe('opened');
    const sizeAt = all().findIndex((c) => c.args.includes('--numstat') && c.args.includes('--no-relative'));
    expect(sizeAt, ran.out).toBeGreaterThan(-1);
    const publication = all().slice(sizeAt + 1);
    const fetches = publication.filter((c) => c.args.includes('fetch'));
    // Distinguish the publisher's base fetch from later review-scoring fetches.
    expect(fetches.filter((c) => c.args.includes('--no-tags')), ran.out).toHaveLength(1);
    expect(fetches.every((c) => c.sshPinned && c.hooksOff), JSON.stringify(fetches)).toBe(true);
    expect(fetches.every((c) => c.args.includes(OWN))).toBe(true);
    const cardReads = publication.filter((c) => c.args.includes('backlog/xsplit-test.md'));
    expect(cardReads.length, ran.out).toBeGreaterThan(0);
    expect(cardReads.every((c) => c.sshPinned && c.hooksOff)).toBe(true);
  }, 120_000);

  it('pushes from an ordinary lane to a made-up origin, and every fetch stays in its own repository', () => {
    const dir = checkout(HTTPS);
    const origin = bare('origin.git');
    git(dir, 'push', '-q', origin, 'main');
    const sha = git(dir, 'rev-parse', 'HEAD');
    const { bin, calls, all } = standIn({ reroute: origin });
    const ran = land(dir, { bin, args: ['--no-wait'], gate: false,
      pr: `listOpenByHead: () => [{ number: 7 }], viewPr: () => ({ headRefOid: ${JSON.stringify(sha)}, labels: [], comments: [], body: "Update a leaf card." })` });
    expect(ran.result?.reason, ran.out).toBe('opened');
    expect(git(origin, 'rev-parse', 'refs/heads/lane/x')).toBe(sha);
    const fetches = calls().filter((c) => c.verb === 'fetch');
    // The read of the base, and the one the review score makes.
    expect(fetches.length > 1, ran.out).toBe(true);
    expect(calls().filter((c) => !c.hooksOff || (c.verb === 'fetch' && !c.args.includes(OWN)))).toEqual([]);
    const scoring = all().filter((c) => c.args.includes('--numstat'));
    expect(scoring.length, ran.out).toBeGreaterThan(0);
    expect(scoring.filter((c) => !c.sshPinned || c.commonDir !== c.cwd)).toEqual([]);
  }, 120_000);

  it('works as before in a checkout that is not a lane', () => {
    const origin = bare('origin.git');
    const dir = checkout(origin, { inPool: false });
    git(dir, 'push', '-q', 'origin', 'main');
    const sha = git(dir, 'rev-parse', 'HEAD');
    const { bin } = standIn();
    const pr = `listOpenByHead: () => [{ number: 7 }], viewPr: () => ({ headRefOid: ${JSON.stringify(sha)}, labels: [], comments: [], body: "Update a leaf card." })`;
    expect(land(dir, { bin, args: ['--check'], gate: false, pr }).result?.reason).toBe('check-ok');
    const ran = land(dir, { bin, args: ['--no-wait'], gate: false, pr });
    expect(ran.result?.reason, ran.out).toBe('opened');
    expect(git(origin, 'rev-parse', 'refs/heads/lane/x')).toBe(sha);
  }, 120_000);
});

describe('pr-land after the check has refused', () => {
  /** The lane passes the first check; its settings change the first time a command holding `when` runs. */
  function changing(when) {
    const dir = checkout(HTTPS);
    const elsewhere = bare('elsewhere.git');
    const { file, mark } = program('git-upload-pack');
    const plant = { when, dir, git: [['config', 'remote.origin.url', elsewhere], ['config', 'remote.origin.uploadpack', file]] };
    const { bin, calls } = standIn({ fake: ['fetch', 'push'], plant });
    const ran = land(dir, { bin, args: ['--no-wait'], gate: false });
    return { ran, mark, calls: calls() };
  }

  it('does not ask the remote what it holds after a push that the check refused', () => {
    const { ran, mark, calls } = changing(BASE_REFSPEC);
    expect(existsSync(mark), ran.out).toBe(false);
    expect(calls.map((c) => c.verb)).toEqual(['fetch']);
    expect(ran.status, ran.out).toBe(3);
    expect(ran.result.reason).toBe('push-failed');
    expect(ran.result.detail).toMatch(/git settings name .*remote\.origin\.uploadpack/);
  }, 120_000);

  it('ends at a refused read of the base, with no remote call after it', () => {
    const { ran, mark, calls } = changing('log -1 --format=%s');
    expect(existsSync(mark), ran.out).toBe(false);
    expect(calls).toEqual([]);
    expect(ran.status, ran.out).toBe(3);
    expect(ran.result.detail).toMatch(/git settings name .*remote\.origin\.uploadpack/);
  }, 120_000);

  it('ends as refused, and runs nothing more in the lane, when the check refuses while the open request is scored', () => {
    const dir = checkout(HTTPS);
    const { file, mark } = program('git-upload-pack');
    const plant = { when: '.lane-manifest.json', dir, git: [['config', 'remote.origin.uploadpack', file]] };
    const { bin, all } = standIn({ fake: ['fetch', 'push', 'ls-remote'], plant });
    const sha = git(dir, 'rev-parse', 'HEAD');
    const ran = land(dir, { bin, args: ['--no-wait'], gate: false,
      pr: `listOpenByHead: () => [{ number: 7 }], viewPr: () => ({ headRefOid: ${JSON.stringify(sha)}, labels: [], comments: [], body: "Update a leaf card." })` });
    expect(existsSync(join(root, 'planted')), ran.out).toBe(true);
    expect(existsSync(mark), ran.out).toBe(false);
    expect(ran.status, ran.out).toBe(3);
    expect(ran.result).toMatchObject({ merged: false, reason: 'push-failed', pr: 7 });
    expect(ran.result.detail).toMatch(/git settings/);
    // The last call is the listing that the check refused on.
    expect(all().at(-1).args).toEqual(['config', '--show-scope', '--list', '--includes', '-z']);
  }, 120_000);

  /** The made-up forge writes every label down; a green request number 7 is open unless `open` is false. */
  const green = (sha, { open = true } = {}) => `listOpenByHead: () => ${open ? '[{ number: 7 }]' : '[]'},
    viewPr: () => ({ headRefOid: ${JSON.stringify(sha)}, labels: [], comments: [], body: "Update a leaf card.", mergeStateStatus: "CLEAN", mergeable: "MERGEABLE" }),
    requiredChecks: () => [{ name: "test", bucket: "pass", state: "SUCCESS" }],
    create: () => { process.stderr.write("CREATED\\n"); return "https://github.com/o/r/pull/7"; },
    addLabel: (number, label) => { process.stderr.write("LABEL " + label + "\\n"); }`;

  it.each(['--label-on-green', '--no-label-on-green'])('never gives the go-ahead before the request was scored: %s', (mode) => {
    const dir = checkout(HTTPS);
    const { file } = program('git-upload-pack');
    const plant = { when: '.lane-manifest.json', dir, git: [['config', 'remote.origin.uploadpack', file]] };
    const { bin } = standIn({ fake: ['fetch', 'push', 'ls-remote'], plant });
    const ran = land(dir, { bin, args: mode === '--label-on-green' ? [mode] : [], gate: false, pr: green(git(dir, 'rev-parse', 'HEAD')) });
    expect(existsSync(join(root, 'planted')), ran.out).toBe(true);
    expect(ran.status, ran.out).toBe(3);
    expect(ran.out).not.toContain('LABEL ready-to-merge');
  }, 120_000);

  /** Made-up forge code that changes the lane's settings at the moment the forge is asked. */
  const changeSettings = (dir, file) => `process.getBuiltinModule("node:child_process").execFileSync(${JSON.stringify(realGit)}, ${JSON.stringify(['-C', dir, 'config', 'remote.origin.uploadpack', file])});`;

  it('never leaves a request it opened to be parked without its hold', () => {
    const dir = checkout(HTTPS);
    const { file } = program('git-upload-pack');
    const { bin } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const pr = `${green(git(dir, 'rev-parse', 'HEAD'), { open: false })},
      create: () => { ${changeSettings(dir, file)} process.stderr.write("CREATED\\n"); return "https://github.com/o/r/pull/7"; }`;
    const ran = land(dir, { bin, args: ['--park=review:human'], gate: false, pr });
    expect(ran.out).toContain('CREATED');
    expect(ran.out).toContain('LABEL review:human');
  }, 120_000);

  it('holds a request that was already open when the lane changes just before the park label', () => {
    const dir = checkout(HTTPS);
    const { file } = program('git-upload-pack');
    const { bin } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    // The label is made ready right before it is recorded and set: no lane check may newly be needed from here on.
    const pr = `${green(git(dir, 'rev-parse', 'HEAD'))},
      ensureLabel: (label) => { if (label === "review:human") { ${changeSettings(dir, file)} process.stderr.write("CHANGED\\n"); } }`;
    const ran = land(dir, { bin, args: ['--park=review:human'], gate: false, pr });
    expect(ran.out).toContain('CHANGED');
    expect(ran.out).toContain('LABEL review:human');
  }, 120_000);

  /** A lane over the size limit, its split card already written, so the real size reader asks for a review label. */
  function oversized() {
    const dir = checkout(HTTPS);
    writeFileSync(join(dir, 'a.txt'), 'changed\n'.repeat(301));
    git(dir, 'add', 'a.txt');
    git(dir, 'commit', '-qm', 'oversized change');
    const sha = git(dir, 'rev-parse', 'HEAD');
    const key = createHash('sha256').update(JSON.stringify([CONSTELLATION_REPOS.we.slug, sha])).digest('hex');
    mkdirSync(join(dir, 'backlog'));
    writeFileSync(join(dir, 'backlog/xsplit-test.md'), `size-split-key:${key}. Pending split card.\n`);
    return { dir, sha };
  }

  it('holds an oversized parked request before its size is scored, where the check can refuse', () => {
    const { dir, sha } = oversized();
    const { file } = program('git-upload-pack');
    const plant = { when: '.lane-manifest.json', dir, git: [['config', 'remote.origin.uploadpack', file]] };
    const { bin } = standIn({ fake: ['fetch', 'push', 'ls-remote'], plant });
    const ran = land(dir, { bin, args: ['--park=review:human'], gate: false, realSizeAdmission: true, recordBatch: true, pr: green(sha, { open: false }) });
    expect(existsSync(join(root, 'planted')), ran.out).toBe(true);
    expect(ran.status, ran.out).toBe(3);
    expect(ran.out).toContain('CREATED');
    expect(ran.out.match(/LABEL review:human/g), ran.out).toHaveLength(1);
  }, 120_000);

  // A disclosed rule deviation is one the score gives to a person.
  it.each([
    ['review:human', 'Update a leaf card.'],
    ['review:pending', 'Update a leaf card.'],
    ['review:human', 'Deviation: a made-up one'],
  ])('sets the park label of an oversized request once and takes nothing off: %s, opened with "%s"', (label, body) => {
    const { dir, sha } = oversized();
    const { bin } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    // This made-up forge remembers the labels it was given, as the real one does.
    const pr = `${green(sha, { open: false })},
      viewPr: () => ({ headRefOid: ${JSON.stringify(sha)}, labels: [...(globalThis.held ?? [])].map((name) => ({ name })), comments: [], body: "Update a leaf card." }),
      addLabel: (number, label) => { (globalThis.held ??= new Set()).add(label); process.stderr.write("LABEL " + label + "\\n"); },
      removeLabel: (number, label) => { process.stderr.write("REMOVED " + label + "\\n"); }`;
    const ran = land(dir, { bin, args: [`--park=${label}`], gate: false, realSizeAdmission: true, recordBatch: true, pr, body });
    expect(ran.result, ran.out).toMatchObject({ reason: 'parked', reviewLabel: label, reviewLabelApplied: true });
    expect(ran.out.match(new RegExp(`LABEL ${label}\\b`, 'g')), ran.out).toHaveLength(1);
    expect(ran.out).not.toContain('REMOVED');
    // A request parked for a person still says that the advisory review has not posted.
    if (body.startsWith('Deviation:')) expect(ran.out.match(/LABEL review:\S+/g), ran.out).toContain('LABEL review:awaiting-advisory');
  }, 120_000);

  /** A lane ready for the emergency merge, whose commits are made by `name` and `email`. */
  function emergency({ name = 't', email = 't@t', files = {} } = {}) {
    const dir = checkout(HTTPS);
    for (const [key, value] of [['user.name', name], ['user.email', email], ['commit.gpgsign', 'false']]) git(dir, 'config', key, value);
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
      git(dir, 'add', path);
    }
    if (Object.keys(files).length) {
      git(dir, 'commit', '-qm', 'files');
      git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    }
    git(dir, 'update-ref', 'refs/remotes/origin/lane/x', 'HEAD');
    return dir;
  }
  const emergencyMerge = (dir, bin) => land(dir, { bin, args: ['--fallback-git'], gate: false, env: { WE_MERGE_BREAK_GLASS: '1', npm_config_update_notifier: 'false' },
    pr: 'listOpenByHead: () => { throw new Error("forge is down"); }' });

  it('gives the numbering lock back before it ends on a refusal', () => {
    const dir = emergency({ files: { 'backlog/100-a.md': '---\nstatus: open\n---\n' } });
    const { file } = program('git-upload-pack');
    const plant = { when: 'ls-files backlog/*.md', dir, git: [['config', 'remote.origin.uploadpack', file]] };
    const { bin } = standIn({ fake: ['fetch', 'push', 'ls-remote'], plant });
    const ran = emergencyMerge(dir, bin);
    expect(existsSync(join(root, 'planted')), ran.out).toBe(true);
    expect(ran.status, ran.out).toBe(3);
    expect(ran.result, ran.out).toMatchObject({ merged: false, reason: 'fallback-failed', detail: expect.stringMatching(/git settings/) });
    const locks = join(root, 'home', '.claude', 'drain-locks');
    expect(existsSync(locks), ran.out).toBe(true);
    expect(readdirSync(locks, { recursive: true }).filter((name) => name.endsWith('lock.json')), ran.out).toEqual([]);
  }, 120_000);

  it.each([
    ['a placeholder identity', { name: 'test', email: 'test@test.com' }, 'out.txt', 'new', /git identity of this lane was refused/],
    ['a locus-lint failure', {}, 'backlog/200-c.md', 'See scripts/pr-land.mjs.', /lint-locus-prefix/],
  ])('makes no derived-files commit in a lane with %s', (_what, who, made, text, said) => {
    const gen = `require('node:fs').writeFileSync(${JSON.stringify(made)}, ${JSON.stringify(`${text}\n`)});\n`;
    const dir = emergency({ ...who, files: {
      'package.json': JSON.stringify({ scripts: { 'gen:inventory': 'node gen.cjs', 'gen:reference-index': 'node -v' } }),
      'gen.cjs': gen,
      [made]: '---\nstatus: open\n---\n',
    } });
    const { bin, calls } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const ran = emergencyMerge(dir, bin);
    expect(ran.result, ran.out).toMatchObject({ merged: true, regenWarning: expect.stringMatching(said) });
    // The one push to main is the merge itself.
    expect(calls().filter((c) => c.verb === 'push' && c.args.some((a) => a.endsWith(':main'))), ran.out).toHaveLength(1);
    expect(git(dir, 'log', '-1', '--format=%s'), ran.out).not.toMatch(/regen derived artifacts/);
  }, 120_000);

  it('does not pass off a refusal at the read of the derived files as nothing to do', () => {
    const { file, mark } = program('git-upload-pack');
    // The last generator changes the lane's settings, so the read of what changed is the first call refused.
    const gen = `require('node:child_process').execFileSync('git', ['config', 'remote.origin.uploadpack', ${JSON.stringify(file)}]);\n`;
    const dir = emergency({ files: {
      'package.json': JSON.stringify({ scripts: { 'gen:inventory': 'node -v', 'gen:reference-index': 'node gen.cjs' } }),
      'gen.cjs': gen,
    } });
    const { bin } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const ran = emergencyMerge(dir, bin);
    expect(existsSync(mark), ran.out).toBe(false);
    expect(ran.status, ran.out).toBe(3);
    expect(ran.result, ran.out).toMatchObject({ merged: true, regenFailed: [], refusedAfterMerge: expect.stringMatching(/git settings/) });
    expect(ran.out).toMatch(/REFUSED after the merge/);
  }, 120_000);

  it('after the emergency merge reached main, ends on a refusal with exit 3, names it and still looks for duplicate ids', () => {
    const dir = checkout(HTTPS);
    for (const [key, value] of [['user.name', 't'], ['user.email', 't@t'], ['commit.gpgsign', 'false']]) git(dir, 'config', key, value);
    mkdirSync(join(dir, 'backlog'));
    for (const name of ['100-a.md', '100-b.md']) writeFileSync(join(dir, 'backlog', name), '---\nstatus: open\n---\n');
    git(dir, 'add', 'backlog');
    git(dir, 'commit', '-qm', 'cards');
    git(dir, 'update-ref', 'refs/remotes/origin/lane/x', 'HEAD');
    const { file, mark } = program('git-upload-pack');
    const plant = { when: 'origin main:main', dir, git: [['config', 'remote.origin.uploadpack', file]] };
    const { bin, calls } = standIn({ fake: ['fetch', 'push', 'ls-remote'], plant });
    const ran = land(dir, { bin, args: ['--fallback-git'], gate: false, env: { WE_MERGE_BREAK_GLASS: '1' },
      pr: 'listOpenByHead: () => { throw new Error("forge is down"); }' });
    expect(existsSync(join(root, 'planted')), ran.out).toBe(true);
    expect(existsSync(mark), ran.out).toBe(false);
    expect(calls().at(-1).args, ran.out).toContain('main:main');
    expect(ran.status, ran.out).toBe(3);
    expect(ran.result, ran.out).toMatchObject({ merged: true, reason: 'merged-git-fallback', healWarning: expect.stringMatching(/git settings/),
      refusedAfterMerge: expect.stringMatching(/git settings/) });
    expect(ran.out).toMatch(/TRIPWIRE .*100/);
  }, 120_000);

  it('after a refusal behind the emergency merge nothing more runs in the lane, also when its settings are in order again', () => {
    const dir = emergency({ files: { 'backlog/100-a.md': '---\nstatus: open\n---\n' } });
    const { file } = program('git-upload-pack');
    const plant = { when: 'origin main:main', dir, git: [['config', 'remote.origin.uploadpack', file]], back: [['config', '--unset', 'remote.origin.uploadpack']] };
    const { bin, calls } = standIn({ fake: ['fetch', 'push', 'ls-remote'], plant });
    const ran = emergencyMerge(dir, bin);
    expect(existsSync(join(root, 'planted')), ran.out).toBe(true);
    // The merge itself is the last call to the remote: no heal and no regen after it.
    expect(calls().at(-1).args, ran.out).toContain('main:main');
    expect(ran.status, ran.out).toBe(3);
    expect(ran.result, ran.out).toMatchObject({ merged: true, refusedAfterMerge: expect.stringMatching(/git settings/) });
  }, 120_000);

  it('leaves a green request made from a lane to the standalone drain', () => {
    const dir = checkout(HTTPS);
    const { bin } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const ran = land(dir, { bin, args: [], gate: false, pr: green(git(dir, 'rev-parse', 'HEAD')) });
    expect(ran.status, ran.out).toBe(0);
    expect(ran.result, ran.out).toMatchObject({ labelApplied: true, drainTriggered: false });
    expect(ran.out.match(/LABEL ready-to-merge/g), ran.out).toHaveLength(1);
  }, 120_000);

  /** A forge that keeps the labels it was given. `arrives` adds a hold at the moment the forge is asked for `at`. */
  const keeping = (sha, { at = null, arrives = 'review:human', initial = [], fails = null } = {}) => `${green(sha)},
    viewPr: (number, fields, options) => { globalThis.held ??= new Set(${JSON.stringify(initial)});
      if (fields === "labels") {
        if (${JSON.stringify(fails)} === "before" || (${JSON.stringify(fails)} === "after" && globalThis.goAheadAdded)) throw Error("labels unreadable");
        if (!options?.fresh) return { labels: ${JSON.stringify(initial)}.map(name => ({ name })) };
      }
      if (fields === ${JSON.stringify(at)}) globalThis.held.add(${JSON.stringify(arrives)});
      return { headRefOid: ${JSON.stringify(sha)}, labels: [...(globalThis.held ?? [])].map((name) => ({ name })), comments: [], body: "Update a leaf card.", mergeStateStatus: "CLEAN", mergeable: "MERGEABLE" }; },
    addLabel: (number, label) => { (globalThis.held ??= new Set()).add(label); process.stderr.write("LABEL " + label + "\\n");
      if (label === "ready-to-merge") globalThis.goAheadAdded = true;
      if (label === ${JSON.stringify(at)}) { globalThis.held.add(${JSON.stringify(arrives)}); process.stderr.write("ARRIVED\\n"); } },
    removeLabel: (number, label) => { globalThis.held?.delete(label); process.stderr.write("REMOVED " + label + "\\n"); }`;

  it('gives no go-ahead to a request that was held after it was scored', () => {
    const dir = checkout(HTTPS);
    const { bin } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    // The comments are the last thing the score reads.
    const ran = land(dir, { bin, args: ['--label-on-green'], gate: false, pr: keeping(git(dir, 'rev-parse', 'HEAD'), { at: 'comments' }) });
    expect(ran.out).not.toContain('LABEL ready-to-merge');
    expect(ran.result, ran.out).toMatchObject({ held: true, labelApplied: false });
  }, 120_000);

  it('takes the go-ahead off again when a hold arrives while it is set', () => {
    const dir = checkout(HTTPS);
    const { bin } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const ran = land(dir, { bin, args: ['--label-on-green'], gate: false, pr: keeping(git(dir, 'rev-parse', 'HEAD'), { at: 'ready-to-merge' }) });
    expect(ran.out).toContain('ARRIVED');
    expect(ran.out, ran.out).toContain('REMOVED ready-to-merge');
    expect(ran.result, ran.out).toMatchObject({ held: true, labelApplied: false });
  }, 120_000);

  it.each([[[]], [['ready-to-merge']]])('removes any existing go-ahead when the pre-label read fails (%j)', (initial) => {
    const dir = checkout(HTTPS);
    const { bin } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const ran = land(dir, { bin, args: ['--label-on-green'], gate: false,
      pr: keeping(git(dir, 'rev-parse', 'HEAD'), { initial, fails: 'before' }) });
    expect(ran.status, ran.out).toBe(0);
    expect(ran.out).not.toContain('LABEL ready-to-merge');
    expect(ran.out, ran.out).toContain('REMOVED ready-to-merge');
    expect(ran.result, ran.out).toMatchObject({ labelApplied: false });
  }, 120_000);

  it('removes the go-ahead when the post-label read fails', () => {
    const dir = checkout(HTTPS);
    const { bin } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const ran = land(dir, { bin, args: ['--label-on-green'], gate: false,
      pr: keeping(git(dir, 'rev-parse', 'HEAD'), { fails: 'after' }) });
    expect(ran.status, ran.out).toBe(0);
    expect(ran.out).toContain('LABEL ready-to-merge');
    expect(ran.out, ran.out).toContain('REMOVED ready-to-merge');
    expect(ran.result, ran.out).toMatchObject({ labelApplied: false });
  }, 120_000);

  it('sets a park label again when it is gone after the size score', () => {
    const { dir, sha } = oversized();
    const { bin } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const pr = `${keeping(sha)},
      viewPr: (number, fields) => { if (fields === "comments") globalThis.held?.delete("review:human");
        return { headRefOid: ${JSON.stringify(sha)}, labels: [...(globalThis.held ?? [])].map((name) => ({ name })), comments: [], body: "Update a leaf card." }; }`;
    const ran = land(dir, { bin, args: ['--park=review:human'], gate: false, realSizeAdmission: true, recordBatch: true, pr });
    expect(ran.result, ran.out).toMatchObject({ reason: 'parked', reviewLabelApplied: true });
    expect(ran.out.match(/LABEL review:human/g), ran.out).toHaveLength(2);
  }, 120_000);

  it('preserves the human park ledger entry after a weaker score', () => {
    const { dir, sha } = oversized();
    const { bin } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const ledger = join(root, 'verdicts');
    const ran = land(dir, { bin, args: ['--park=review:human'], gate: false, realSizeAdmission: true, recordBatch: true,
      pr: keeping(sha), env: { WE_VERDICT_LEDGER_DIR: ledger, WE_VERDICT_LEDGER_STORE: 'home' } });
    expect(ran.status, ran.out).toBe(0);
    // The score really requested a weaker hold, independently of the explicit human park.
    expect(ran.out, ran.out).toContain('LABEL review:pending');
    const rows = readFileSync(join(ledger, 'web-everything-web-everything.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    expect(rows.at(-1)).toMatchObject({ pr: 7, verdict: 'human', reason: 'producer --park review:human', coverage: { headSha: sha } });
    expect(rows.some(row => row.verdict === 'pending')).toBe(false);
  }, 120_000);

  it('keeps telling the forge the checked repository after the lane names another', () => {
    const dir = checkout(HTTPS);
    const { bin } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const pr = `${green(git(dir, 'rev-parse', 'HEAD'), { open: false })},
      create: () => { process.getBuiltinModule("node:child_process").execFileSync(${JSON.stringify(realGit)}, ${JSON.stringify(['-C', dir, 'config', 'remote.origin.url', 'https://github.com/o/other.git'])}); return "https://github.com/o/r/pull/7"; },
      addLabel: (number, label) => { process.stderr.write("REPO " + globalThis.forgeOptions.repo?.() + "\\n"); }`;
    const ran = land(dir, { bin, args: ['--park=review:human'], gate: false, pr });
    expect(ran.out, ran.out).toContain(`REPO ${CONSTELLATION_REPOS.we.slug}\n`);
    expect(ran.out).not.toContain('REPO o/other');
  }, 120_000);

  it.each(['review:human', ' Review:Human ', 'REVIEW:PENDING', 'review:accepted',
    'ready-to-merge,review:accepted', 'go,review:human', '"review:accepted"', "'review:accepted'",
    'go\nreview:accepted', 'go\rreview:human', 'go\u2028review:human', 'go\u2029review:human', 'go,other',
    '\ngo', 'go\n', 'go\r', 'go\u2028', 'go\u2029'])('refuses --label=%j before the forge is asked anything', (label) => {
    const dir = checkout(HTTPS);
    const { bin, calls } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    // Every forge method writes its name down.
    const pr = ['listOpenByHead', 'viewPr', 'requiredChecks', 'create', 'ensureLabel', 'addLabel', 'removeLabel', 'editBody']
      .map((name) => `${name}: () => { process.stderr.write("FORGE ${name}\\n"); return []; }`).join(', ');
    const ran = land(dir, { bin, args: ['--label-on-green', `--label=${label}`], gate: false, pr });
    expect(ran.status, ran.out).toBe(3);
    expect(ran.result, ran.out).toMatchObject({ merged: false, reason: 'bad-label', detail: expect.stringContaining(label.trim().toLowerCase()) });
    expect(ran.out).not.toContain('FORGE ');
    expect(calls()).toEqual([]);
  }, 120_000);

  /** A checkout of its own on main, beside the pool's `.lanes` folder, which the lane borrows objects from. */
  const lender = (dir, name) => {
    const at = join(root, name);
    execFileSync(realGit, ['clone', '-q', '--no-local', dir, at]);
    git(at, 'checkout', '-qB', 'main');
    writeFileSync(join(dir, '.git', 'objects', 'info', 'alternates'), `${join(at, '.git', 'objects')}\n`);
    return at;
  };
  const pulls = (all) => all().filter((c) => c.args.includes('pull'));
  const landed = (dir, bin, pr) => land(dir, { bin, args: [], gate: false, pr });

  it('fast-forwards the primary checkout that the lane borrows from', () => {
    const dir = checkout(HTTPS);
    const primary = lender(dir, CONSTELLATION_REPOS.we.dirs[0]);
    const { bin, all } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const ran = landed(dir, bin, green(git(dir, 'rev-parse', 'HEAD')));
    expect(pulls(all).map((c) => c.args.slice(0, 2)), ran.out).toEqual([['-C', realpathSync(primary)]]);
  }, 120_000);

  it('pulls nothing in another folder that the lane says it borrows from', () => {
    const dir = checkout(HTTPS);
    lender(dir, 'foreign');
    const { bin, all } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const ran = landed(dir, bin, green(git(dir, 'rev-parse', 'HEAD')));
    expect(ran.result, ran.out).toMatchObject({ labelApplied: true, primarySynced: false });
    expect(pulls(all), ran.out).toEqual([]);
  }, 120_000);

  it('pulls nothing when the lane check refuses the lane by then', () => {
    const dir = checkout(HTTPS);
    lender(dir, CONSTELLATION_REPOS.we.dirs[0]);
    const { file } = program('git-upload-pack');
    const { bin, all } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const ran = landed(dir, bin, `${green(git(dir, 'rev-parse', 'HEAD'))},
      addLabel: () => { ${changeSettings(dir, file)} }`);
    expect(ran.result, ran.out).toMatchObject({ primarySynced: false });
    expect(pulls(all), ran.out).toEqual([]);
  }, 120_000);

  it('says in the dry run that a lane gets no fast drain, and scores before the go-ahead', () => {
    const dir = checkout(HTTPS);
    const { bin } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const { result, out } = land(dir, { bin, args: ['--dry-run'], gate: false });
    const steps = result.plan.join('\n');
    expect(steps, out).not.toContain('merge-ai-prs.mjs --only');
    expect(result.detail).not.toContain('single-couple drain');
    expect(steps.indexOf('scoreEscalation')).toBeLessThan(steps.indexOf('--add-label ready-to-merge'));
  }, 120_000);

  it.each([
    ['a quoted value with blanks', (s) => `"${s} ${s}"`],
    ['a lowercase name', (s) => `password=${s}`],
    ['a value over lines', (s) => `${s}\n${s}`],
    ['a value cut short', (s) => `${s}${'x'.repeat(900)}`],
  ])('keeps a credential in a refused setting out of what it prints: %s', (_shape, value) => {
    const dir = checkout(HTTPS);
    const secret = randomBytes(9).toString('hex');
    git(dir, 'config', `remote.origin.url`, `https://u:${value(secret)}@github.com/${CONSTELLATION_REPOS.we.slug}.invalid`);
    git(dir, 'config', 'core.sshCommand', 'false');
    const { bin } = standIn({ fake: ['fetch', 'push', 'ls-remote'] });
    const ran = land(dir, { bin, args: ['--check'] });
    expect(ran.status, ran.out).toBe(3);
    expect(ran.out.includes(secret)).toBe(false);
  }, 120_000);
});

/**
 * A repository with an inner repository entry whose folder is empty, asked for by the entry file, and a store for it
 * under the git folder whose own settings name the program.
 */
function withStore(dir) {
  const inner = bare('inner.git');
  const { file, mark } = program('git-upload-pack');
  git(dir, 'push', '-q', inner, 'HEAD:refs/heads/main');
  const sha = git(dir, 'rev-parse', 'HEAD');
  mkdirSync(join(dir, 'sub'));
  writeFileSync(join(dir, '.gitmodules'), `[submodule "sub"]\n\tpath = sub\n\turl = ${inner}\n\tfetchRecurseSubmodules = true\n`);
  git(dir, 'add', '.gitmodules');
  git(dir, 'update-index', '--add', '--cacheinfo', `160000,${sha},sub`);
  git(dir, 'commit', '-qm', 'entry');
  const store = join(dir, '.git', 'modules', 'sub');
  mkdirSync(dirname(store), { recursive: true });
  execFileSync(realGit, ['clone', '-q', '--bare', inner, store]);
  execFileSync(realGit, ['--git-dir', store, 'config', 'core.bare', 'false']);
  execFileSync(realGit, ['--git-dir', store, 'config', 'core.worktree', '../../../sub']);
  execFileSync(realGit, ['--git-dir', store, 'config', 'remote.origin.uploadpack', file]);
  return mark;
}

describe('a launcher\'s fetches stay in the lane\'s own repository', () => {
  it('refuses a lane that holds an inner repository store, and takes an empty folder there', async () => {
    const { launcherLaneRefusal } = await import('../lib/launcher-lane-check.mjs');
    const dir = checkout(HTTPS);
    mkdirSync(join(dir, '.git', 'modules'));
    expect(launcherLaneRefusal(dir)).toBeNull();
    withStore(dir);
    expect(launcherLaneRefusal(dir)).toMatch(/inner repository store/);
  });

  it('refuses a lane whose own settings ask a fetch to go inside', () => {
    expect(laneSettingsRefusal('local\0fetch.recursesubmodules\ntrue\0')).toMatch(/git settings/);
  });

  it('pins the general setting off for a launcher\'s own git', () => {
    const origin = bare('origin.git');
    const dir = checkout(origin, { inPool: false });
    git(dir, 'push', '-q', 'origin', 'main');
    const mark = withStore(dir);
    execFileSync(realGit, ['-C', dir, 'fetch', '-q', 'origin'], { env: launcherGitEnv(process.env), stdio: 'pipe' });
    expect(existsSync(mark)).toBe(false);
    // The same repository, fetched with no pin, does start it.
    git(dir, 'fetch', '-q', 'origin');
    expect(existsSync(mark)).toBe(true);
  });

  it('passes the argument and starts nothing inside when the build runner fetches into a lane', async () => {
    const { realIo: buildIo } = await import('../operations/probation-build-run.mjs');
    const dir = checkout(bare('origin.git'), { inPool: false });
    const mark = withStore(dir);
    git(dir, 'config', 'user.name', 't');
    git(dir, 'config', 'user.email', 't@t');
    const other = join(root, 'other');
    execFileSync(realGit, ['clone', '-q', dir, other]);
    writeFileSync(join(other, 'b.txt'), 'three\n');
    git(other, 'add', 'b.txt');
    git(other, 'commit', '-qm', 'three');
    const { bin, calls } = standIn();
    const before = process.env.PATH;
    process.env.PATH = `${bin}:${before}`;
    try { buildIo({ session: 's' }).cherryPickPrepare(dir, { lanePath: other, sha: git(other, 'rev-parse', 'HEAD') }); }
    finally { process.env.PATH = before; }
    expect(existsSync(mark)).toBe(false);
    expect(calls().map((c) => [c.verb, c.args.includes(OWN)])).toEqual([['fetch', true]]);
  }, 60_000);

  it('passes the argument and starts nothing inside when the heal runner rebases a lane', async () => {
    const { realIo: healIo } = await import('../operations/probation-heal-run.mjs');
    const origin = bare('origin.git');
    const dir = checkout(origin, { inPool: false });
    git(dir, 'push', '-q', 'origin', 'main');
    const mark = withStore(dir);
    const { bin, calls } = standIn();
    const before = process.env.PATH;
    process.env.PATH = `${bin}:${before}`;
    process.env.WE_GIT_FETCH_STAMP_DIR = join(root, 'stamps');
    try { healIo({ session: 's' }).rebaseOntoMain(dir); }
    finally { process.env.PATH = before; delete process.env.WE_GIT_FETCH_STAMP_DIR; }
    expect(existsSync(mark)).toBe(false);
    expect(calls().map((c) => [c.verb, c.args.includes(OWN)])).toEqual([['fetch', true]]);
  }, 60_000);
});

describe('a launcher writes nothing outside the lane through its git folder', () => {
  it.each([
    ['a link at the message file', 'COMMIT_EDITMSG', symlinkSync],
    ['a second name of the message file', 'COMMIT_EDITMSG', linkSync],
    ['a second name of a lower-case commit message', 'commit_editmsg', linkSync],
    ['a second name of a lower-case merge message', 'merge_msg', linkSync],
    ['a second name of a lower-case fetch record', 'fetch_head', linkSync],
    ['a second name of merge mode', 'MERGE_MODE', linkSync],
    ['a second name of an upper-case log', 'LOGS/HEAD', linkSync],
    ['a second name of nested metadata', 'worktrees/other/MERGE_MODE', linkSync],
    ['a link at the record of the last fetch', 'FETCH_HEAD', symlinkSync],
    ['a link at the log of HEAD', 'logs/HEAD', symlinkSync],
    ['a second name of a branch\'s log', 'logs/refs/heads/lane/x', linkSync],
    ['a link at the settings', 'config', symlinkSync],
  ])('refuses a lane with %s', async (_label, name, link) => {
    const { launcherLaneRefusal } = await import('../lib/launcher-lane-check.mjs');
    const dir = checkout(HTTPS);
    expect(launcherLaneRefusal(dir)).toBeNull();
    if (name.startsWith('LOGS/')) renameSync(join(dir, '.git', 'logs'), join(dir, '.git', 'LOGS'));
    const file = join(dir, '.git', name);
    mkdirSync(dirname(file), { recursive: true });
    const outside = join(root, 'outside');
    if (existsSync(file)) renameSync(file, outside); else writeFileSync(outside, 'kept\n');
    link(outside, file);
    expect(launcherLaneRefusal(dir)).toMatch(/holds a link/);
  });

  it('refuses a lane with a link at a folder, at any depth', async () => {
    const { launcherLaneRefusal } = await import('../lib/launcher-lane-check.mjs');
    const dir = checkout(HTTPS);
    const elsewhere = join(root, 'elsewhere');
    for (const name of ['logs', 'refs', 'refs/remotes/origin', 'objects', 'objects/info', 'objects/pack', 'objects/ab']) {
      const folder = join(dir, '.git', name);
      mkdirSync(folder, { recursive: true });
      renameSync(folder, elsewhere);
      symlinkSync(elsewhere, folder);
      expect(launcherLaneRefusal(dir), name).not.toBeNull();
      if (name !== 'objects' && name !== 'refs') expect(launcherLaneRefusal(dir), name).toMatch(/holds a link/);
      rmSync(folder);
      renameSync(elsewhere, folder);
      expect(launcherLaneRefusal(dir)).toBeNull();
    }
  });

  it('takes a lane that borrows objects by an alternates file, and one with a second name of an object', async () => {
    const { launcherLaneRefusal } = await import('../lib/launcher-lane-check.mjs');
    const dir = checkout(HTTPS);
    const lender = bare('lender.git');
    mkdirSync(join(dir, '.git', 'objects', 'info'), { recursive: true });
    writeFileSync(join(dir, '.git', 'objects', 'info', 'alternates'), `${join(lender, 'objects')}\n`);
    const id = git(dir, 'rev-parse', 'HEAD');
    linkSync(join(dir, '.git', 'objects', id.slice(0, 2), id.slice(2)), join(root, 'second-name'));
    expect(launcherLaneRefusal(dir)).toBeNull();
  });

  it('takes a lane after a commit, a fetch and a merge message of its own', async () => {
    const { launcherLaneRefusal } = await import('../lib/launcher-lane-check.mjs');
    const dir = checkout(HTTPS);
    git(dir, 'fetch', '-q', dir, 'lane/x');
    for (const name of ['COMMIT_EDITMSG', 'MERGE_MSG']) writeFileSync(join(dir, '.git', name), 'one\n');
    expect(launcherLaneRefusal(dir)).toBeNull();
  });
});

describe('a file that the caller names below its home stays that file when the launcher has another home', () => {
  const KEYS = ['http.sslCRLFile', 'http.https://example.invalid/.sslCRLFile', 'gpg.ssh.revocationFile', 'http.pinnedPubkey'];
  /** The path real git reads for the setting under the environment of a push made for the account at `account`. */
  const readAs = (key, plant) => {
    const [caller, account] = ['caller', 'account'].map((name) => join(root, name));
    for (const home of [caller, account]) mkdirSync(home);
    const set = (file, name, value) => execFileSync(realGit, ['config', '--file', file, name, value]);
    const env = { ...process.env, HOME: caller, XDG_CONFIG_HOME: undefined, GIT_CONFIG_GLOBAL: undefined, ...plant({ caller, account, set }) };
    const pushed = launcherPush({ laneDir: checkout(HTTPS, { inPool: false }), branch: 'lane/x', env, home: account });
    expect(pushed.refusal ?? null).toBeNull();
    expect(pushed.env.HOME).toBe(account);
    return { caller, path: execFileSync(realGit, ['config', '--type=path', '--get', key], { cwd: '/', env: pushed.env, encoding: 'utf8' }).trim() };
  };

  it.each(KEYS.flatMap((key) => [
    [key, 'its own settings file', ({ caller, set }) => set(join(caller, '.gitconfig'), key, '~/kept') && {}],
    [key, 'a file that both homes include', ({ caller, account, set }) => {
      set(join(root, 'shared'), key, '~/kept');
      for (const home of [caller, account]) set(join(home, '.gitconfig'), 'include.path', join(root, 'shared'));
    }],
    [key, 'a named file', ({ set }) => { set(join(root, 'named'), key, '~/kept'); return { GIT_CONFIG_GLOBAL: join(root, 'named') }; }],
    [key, 'a numbered pair', () => ({ GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: key, GIT_CONFIG_VALUE_0: '~/kept' })],
    [key, 'a parameter', () => ({ GIT_CONFIG_PARAMETERS: `'${key}'='~/kept'` })],
  ]))('%s from %s', (key, _from, plant) => {
    const { caller, path } = readAs(key, plant);
    expect(path).toBe(join(caller, 'kept'));
  });

  it('leaves a path that names no home, and one of another account, as written', () => {
    const plain = readAs('http.sslCRLFile', () => ({ GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.sslCRLFile', GIT_CONFIG_VALUE_0: '/made-up/~/kept' }));
    expect(plain.path).toBe('/made-up/~/kept');
  });
});
