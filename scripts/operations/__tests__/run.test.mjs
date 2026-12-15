/**
 * @file run.test.mjs — the REAL `run.mjs dispatch-lane` CLI refuses a stale checkout (#4329, the prevention
 * guard owed by web-everything/web-everything#2815's review).
 *
 * `dispatch-path-isolation-and-executor.test.mjs` proves `cliPreflight` with injected `arm`/`assertFresh`, so
 * deleting the `cliPreflight(name)` call from `run.mjs`'s CLI block broke no test. This runs the actual CLI as a
 * child process against a real stale checkout (real git, real origin), so that wiring is pinned.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeGitOverlay } from '../../lib/hermetic-git-overlay.mjs';
import { DEFAULT_REPO_ROOT } from '../../lib/hermetic-tests.mjs';
import { withBareOrigin, withNarrowClone } from './helpers/real-repo.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
// `schemas/worker-result.v1.json` is read by path when `scripts/operations/worker-result.mjs` is imported
// (via `completion-store.mjs`), so the fixture clone needs it beside `scripts/`.
const TOP_FILES = ['package.json', 'schemas/worker-result.v1.json'];
const TREES = ['scripts', 'skills-src'];

/**
 * The fixture's own `node_modules`: one link per real dependency, never the caches. Linking the whole
 * directory let a sibling vitest run's `.vite/vitest/results.json` show up inside the fixture mid-test.
 */
function linkDependencies(clone) {
  const modules = join(clone, 'node_modules');
  mkdirSync(modules);
  for (const name of readdirSync(join(REPO, 'node_modules'))) {
    if (name === '.vite' || name === '.cache') continue;
    symlinkSync(join(REPO, 'node_modules', name), join(modules, name));
  }
}

/** Copy the parts of this repo the CLI imports into the fixture clone, commit on main and push. */
function seedCheckout(ctx) {
  // Copying the scripts tree can trigger Git's background housekeeping while teardown removes .git.
  // Keep this fixture synchronous; the preflight assertions still exercise the real CLI and real Git.
  ctx.git(['config', 'gc.auto', '0']);
  ctx.git(['config', 'maintenance.auto', 'false']);
  for (const tree of TREES) {
    if (!existsSync(join(REPO, tree))) continue;
    cpSync(join(REPO, tree), join(ctx.clone, tree), {
      recursive: true,
      filter: (src) => !/(^|\/)(__tests__|node_modules)(\/|$)/.test(src.slice(REPO.length)),
    });
  }
  for (const f of TOP_FILES) if (existsSync(join(REPO, f))) cpSync(join(REPO, f), join(ctx.clone, f));
  writeFileSync(join(ctx.clone, '.gitignore'), 'node_modules\n');
  linkDependencies(ctx.clone);
  ctx.git(['add', '-A']);
  ctx.git(['commit', '--quiet', '-m', 'fixture: repo tree']);
  ctx.git(['push', '--quiet', 'origin', 'main']);
  return ctx.git(['rev-parse', 'HEAD']).trim();
}

/** Run the real CLI from the fixture clone, with run/call stores redirected into the fixture. */
function runCli(ctx, args, env = {}) {
  const runsDir = join(ctx.tmp, 'runs');
  const callsDir = join(ctx.tmp, 'calls');
  mkdirSync(runsDir, { recursive: true });
  mkdirSync(callsDir, { recursive: true });
  const r = spawnSync(process.execPath, [join(ctx.clone, 'scripts/operations/run.mjs'), ...args], {
    cwd: ctx.clone,
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, WE_OPERATION_ALLOW_STALE: '', WE_DAEMON_MANAGED_CLONE: '', LANE_POOL_ROOT: join(ctx.tmp, 'pool'), OPERATION_RUNS_DIR: runsDir, OPERATION_CALLS_DIR: callsDir, ...env },
  });
  const records = readdirSync(runsDir).filter((f) => f.endsWith('.json'));
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', records, calls: readdirSync(callsDir) };
}

describe('run.mjs dispatch-lane CLI preflight (real child process, real git)', () => {
  it('a fresh checkout on main is not refused by the preflight', async () => {
    await withBareOrigin(async (ctx) => {
      seedCheckout(ctx);
      const r = runCli(ctx, ['dispatch-lane', '--help']);
      expect(r.stderr + r.stdout).not.toMatch(/refusing to dispatch/i);
      expect(r.status).toBe(0);
      expect(r.records).toEqual([]);
    });
  }, 120_000);

  it('dispatch-lane CLI refuses a stale checkout and writes no run record', async () => {
    await withBareOrigin(async (ctx) => {
      const first = seedCheckout(ctx);
      // origin/main moves a CODE file past the checkout under test.
      ctx.seedOriginBranch('main', { 'scripts/stale-fixture.mjs': 'export const moved = true;\n' });
      ctx.git(['fetch', '--quiet', 'origin']);
      // The #3604 case: a DETACHED HEAD at the first commit.
      ctx.git(['checkout', '--quiet', '--detach', first]);

      const r = runCli(ctx, ['dispatch-lane', '--num=1']);
      expect(r.stderr).toMatch(/refusing to dispatch|stale/i);
      expect(r.status).toBe(1);
      expect(r.records).toEqual([]);
    });
  }, 120_000);
});

// Item activity uses the real registration/parser/envelope, with external reads injected.
import { resolveOperation, finishCodexAudit } from '../run.mjs';
import { itemActivityOperation } from '../item-activity.mjs';
import { createItemActivityReader } from '../item-activity-io.mjs';
import { createRegistry, isReadOnlyOperation } from '../registry.mjs';
import { createMemoryRunStore } from '../run-store.mjs';
import { runOperationCli } from '../cli-adapter.mjs';

describe('item-activity CLI', () => {
  // The CLI runs from the real checkout; pin its origin/main to HEAD so the runner-freshness check stays local.
  let overlay;
  beforeAll(() => { overlay = makeGitOverlay(DEFAULT_REPO_ROOT); });
  afterAll(() => overlay?.cleanup());
  it('is registered without effect sinks', () => {
    const { declaration, sinks } = resolveOperation('item-activity');
    expect(declaration.name).toBe('item-activity');
    expect(isReadOnlyOperation(declaration)).toBe(true);
    expect(sinks).toEqual({});
  });
  it('the real CLI can query read-only evidence stores without writing a cursor', () => {
    const result = spawnSync(process.execPath, [join(REPO, 'scripts/operations/run.mjs'), 'item-activity', '--pr=0', '--json'], {
      cwd: REPO, encoding: 'utf8', timeout: 30_000,
      env: { ...process.env, ...overlay.env, OPERATION_RUNS_DIR: '/dev/null/item-activity-forbidden', OPERATION_CALLS_DIR: '/dev/null/item-activity-forbidden' },
    });
    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain('pr must be a positive integer');
    expect(result.stdout + result.stderr).not.toMatch(/ENOTDIR|EPERM|EACCES/);
  });
  async function query(argv, options = {}) {
    const declaration = itemActivityOperation({ readActivity: createItemActivityReader({
      readSources: () => ({ rows: [] }), listCompletions: () => [], prToCard: {}, ...options,
    }) });
    const registry = createRegistry();
    registry.register(declaration);
    return runOperationCli({ declaration, argv: [...argv, '--json'], registry,
      store: createMemoryRunStore(), sinks: {}, newRunId: () => 'item-query-test' });
  }
  it('parses PR/card selectors and prints the actual JSON envelope', async () => {
    for (const argv of [['--pr=42', '--repo=frontierui'], ['--card=xabc123']]) {
      const result = await query(argv);
      expect(result.code).toBe(0);
      expect(JSON.parse(result.lines.join('\n')).verdict).toEqual({ runs: [], gaps: [] });
    }
  });
  it('refuses invalid input before reading and distinguishes metadata failure from no match', async () => {
    for (const argv of [[], ['--pr=0'], ['--pr=1', '--card=42'], ['--card=bad']]) {
      const result = await query(argv, { readSources: () => { throw new Error('must not read'); } });
      expect(result.code).not.toBe(0);
      expect(result.lines.join('\n')).not.toContain('must not read');
    }
    const result = await query(['--pr=42'], { prToCard: undefined, viewPr: () => { throw new Error('offline'); } });
    const verdict = JSON.parse(result.lines.join('\n')).verdict;
    expect(verdict.runs).toEqual([]);
    expect(verdict.gaps.join(' ')).toContain('metadata unavailable');
  });
});


describe('runner freshness CLI', () => {
  for (const name of ['verify', 'open-pr']) {
    it(`refuses stale ${name} before persistence or execution`, async () => {
      await withBareOrigin(async (ctx) => {
        seedCheckout(ctx);
        ctx.seedOriginBranch('main', { 'docs/change.md': 'documentation drift' });
        ctx.seedOriginBranch('main', { 'config.json': '{}' });
        const r = runCli(ctx, [name, '--json']);
        expect(r.status).toBe(1);
        expect(r.stderr).toContain(name);
        expect(r.stderr).toContain('2 commits behind');
        expect(r.stderr).toContain('run from a lane');
        expect(r.stdout).toBe('');
        expect(r.records).toEqual([]);
        expect(r.calls).toEqual([]);
        expect(existsSync(join(ctx.clone, '.git/.lane-verify'))).toBe(false);
      });
    }, 120_000);
  }
});


import { FRESHNESS_CACHE, FRESHNESS_TTL } from '../runner-freshness.mjs';

function strictDescendant(parent, child) {
  const rel = relative(parent, child);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

function fixtureSnapshot(ctx, root = ctx.tmp, { tmpRoot: tmpBase = tmpdir(), comparisonBase = tmpdir() } = {}) {
  const tmpRoot = realpathSync(tmpBase), actualTmpRoot = realpathSync(tmpdir());
  const boundary = realpathSync(comparisonBase);
  if (boundary !== actualTmpRoot && !strictDescendant(actualTmpRoot, boundary)) throw new Error(`fixture snapshot: comparison base outside tmpdir: ${boundary}`);
  if (tmpRoot !== boundary && !strictDescendant(boundary, tmpRoot)) throw new Error(`fixture snapshot: temp root outside tmpdir: ${tmpRoot}`);
  const fixture = realpathSync(ctx.tmp), target = realpathSync(root);
  if (!strictDescendant(tmpRoot, fixture)) throw new Error(`fixture snapshot: fixture outside tmpdir: ${fixture}`);
  if (target !== fixture && !strictDescendant(fixture, target)) throw new Error(`fixture snapshot: root outside fixture: ${target}`);
  const files = [];
  function visit(directory) {
    // Validate links before descending. Recursive readdir can enter shared dependency trees on CI,
    // where .bin/acorn and other nested links are outside the fixture's dependency-link boundary.
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = join(directory, entry.name), destination = realpathSync(file);
      if (entry.isSymbolicLink()) {
        if (destination === fixture || strictDescendant(fixture, destination)) continue;
        if (directory.endsWith(`${sep}node_modules`) && lstatSync(directory).isDirectory()
          && !['.vite', '.cache'].includes(entry.name) && existsSync(join(REPO, 'node_modules', entry.name))
          && destination === realpathSync(join(REPO, 'node_modules', entry.name))) continue;
        throw new Error(`fixture snapshot: outside link: ${file} -> ${destination}`);
      }
      if (!strictDescendant(fixture, destination)) {
        throw new Error(`fixture snapshot: outside entry: ${file} -> ${destination}`);
      }
      if (entry.isDirectory()) visit(file);
      else if (entry.isFile()) files.push(file);
    }
  }
  visit(target);
  return files.sort();
}

describe('runner freshness real repository witnesses', () => {
  // A sibling vitest run writes `node_modules/.vite/` whenever it finishes. If the fixture shares that
  // directory, the zero-new-files snapshot below sees a write the command under test never made.
  it('the fixture clone does not share the real checkout\'s mutable dependency caches', async () => {
    await withBareOrigin(async ctx => {
      seedCheckout(ctx);
      const modules = join(ctx.clone, 'node_modules');
      expect(lstatSync(modules).isSymbolicLink()).toBe(false);
      for (const cache of ['.vite', '.cache']) expect(existsSync(join(modules, cache))).toBe(false);
      expect(existsSync(join(modules, 'vitest/package.json'))).toBe(true);
    });
  }, 120_000);

  it('fixture snapshot stops at dependency links but includes fixture-local cache files', () => {
    const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'run-hermetic-dependencies-')));
    const ctx = { tmp, clone: join(tmp, 'clone') };
    try {
      mkdirSync(ctx.clone);
      linkDependencies(ctx.clone);
      // Use the actual install, including npm's nested .bin links and scoped dependency trees.
      expect(lstatSync(join(ctx.clone, 'node_modules', '.bin')).isSymbolicLink()).toBe(true);
      expect(fixtureSnapshot(ctx)).toEqual([]);
      const cache = join(ctx.clone, 'node_modules', '.vite');
      mkdirSync(cache);
      const result = join(cache, 'results.json');
      writeFileSync(result, '{}');
      expect(fixtureSnapshot(ctx)).toEqual([result]);
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  });

  it('fresh execution, cache-hit soak, and expiry update a narrow origin ref', async () => {
    await withNarrowClone(async ctx => {
      seedCheckout(ctx);
      // Deliberately exclude main from configured fetch mappings.
      ctx.git(['config', '--replace-all', 'remote.origin.fetch', '+refs/heads/other:refs/remotes/origin/other']);
      const args = ['verify', `--checkout=${ctx.clone}`, '--mode=check', '--json'];
      const fresh = runCli(ctx, args);
      expect(fresh.stderr).not.toMatch(/Refusing/);
      expect(JSON.parse(fresh.stdout).verdict).toBeDefined();
      const cachePath = join(ctx.clone, '.git', FRESHNESS_CACHE);
      const cached = readFileSync(cachePath, 'utf8');
      for (const path of ['docs/new.md', 'config.json', 'src/page.njk', 'src/_data/data.json']) {
        ctx.seedOriginBranch('main', { [path]: 'new content' });
      }
      // Ten sequential invocations must reuse the same successful fetch, not observe the new remote yet.
      for (let i = 0; i < 10; i++) {
        const r = runCli(ctx, args);
        expect(JSON.parse(r.stdout).verdict).toBeDefined();
        expect(r.stderr).not.toMatch(/Refusing/);
        expect(readFileSync(cachePath, 'utf8')).toBe(cached);
      }
      writeFileSync(cachePath, JSON.stringify({ ...JSON.parse(cached), time: Date.now() - FRESHNESS_TTL }));
      const expired = runCli(ctx, args);
      expect(expired.status).toBe(1);
      expect(expired.stderr).toContain('4 commits behind');
      expect(ctx.git(['rev-list', '--count', 'HEAD..refs/remotes/origin/main']).trim()).toBe('4');
    });
  }, 120_000);

  it('stale-state emits parseable JSON and one warning with zero new files', async () => {
    await withBareOrigin(async ctx => {
      seedCheckout(ctx);
      ctx.seedOriginBranch('main', { 'docs/change.md': 'drift' });
      ctx.git(['fetch', '--quiet', 'origin']);
      for (const dir of ['runs', 'calls', 'pool']) mkdirSync(join(ctx.tmp, dir));
      mkdirSync(join(ctx.clone, 'backlog'));
      const before = fixtureSnapshot(ctx);
      const r = runCli(ctx, ['stale-state', '--json']);
      expect(r.status).toBe(0);
      expect(JSON.parse(r.stdout).verdict.records).toEqual([]);
      expect(r.stderr.match(/^Warning:/gm)).toHaveLength(1);
      expect(r.stderr).toContain('1 commits behind');
      expect(r.records).toEqual([]); expect(r.calls).toEqual([]);
      expect(fixtureSnapshot(ctx)).toEqual(before);
    });
  }, 120_000);

  it('stale-state file count ignores files created outside its fixture repo', async () => {
    await withBareOrigin(async ctx => {
      seedCheckout(ctx);
      for (const dir of ['runs', 'calls', 'pool']) mkdirSync(join(ctx.tmp, dir));
      mkdirSync(join(ctx.clone, 'backlog'));
      const before = fixtureSnapshot(ctx);
      runCli(ctx, ['stale-state', '--json']);
      const sibling = mkdtempSync(join(dirname(ctx.tmp), 'run-hermetic-sibling-'));
      try {
        expect(dirname(realpathSync(sibling))).toBe(dirname(realpathSync(ctx.tmp)));
        expect(relative(realpathSync(ctx.tmp), realpathSync(sibling)).startsWith(`..${sep}`)).toBe(true);
        writeFileSync(join(sibling, 'outside'), 'outside');
        const after = fixtureSnapshot(ctx);
        expect(after).toEqual(before);
      } finally { rmSync(sibling, { recursive: true, force: true }); }
    });
  }, 120_000);

  it('fixture snapshot sees a file added or replaced inside the fixture repo', async () => {
    await withBareOrigin(async ctx => {
      const added = join(ctx.tmp, 'added'), replacement = join(ctx.tmp, 'replacement');
      try {
        let before = fixtureSnapshot(ctx);
        writeFileSync(added, 'added');
        let after = fixtureSnapshot(ctx);
        expect(after.filter(p => !before.includes(p))).toEqual([added]);
        expect(before.filter(p => !after.includes(p))).toEqual([]);
        before = after;
        rmSync(added); writeFileSync(replacement, 'replacement');
        after = fixtureSnapshot(ctx);
        expect(after.length).toBe(before.length);
        expect(after).not.toEqual(before);
      } finally { for (const file of [added, replacement]) rmSync(file, { force: true }); }
    });
  });

  it('fixture snapshot refuses a root outside its fixture', async () => {
    await withBareOrigin(async ctx => {
      seedCheckout(ctx);
      const prefix = ctx.tmp + '-prefix';
      const sibling = mkdtempSync(join(dirname(ctx.tmp), 'run-hermetic-outside-'));
      const rootLink = join(ctx.tmp, 'root-link'), outsideLink = join(ctx.tmp, 'outside-link');
      const cacheLink = join(ctx.clone, 'node_modules', '.vite');
      try {
        mkdirSync(prefix); writeFileSync(join(sibling, 'outside'), 'outside');
        expect(() => fixtureSnapshot(ctx, tmpdir())).toThrow();
        expect(() => fixtureSnapshot(ctx, prefix)).toThrow();
        expect(() => fixtureSnapshot(ctx, REPO)).toThrow();
        symlinkSync(REPO, rootLink);
        expect(() => fixtureSnapshot(ctx, rootLink)).toThrow();
        rmSync(rootLink);
        symlinkSync(sibling, outsideLink);
        expect(() => fixtureSnapshot(ctx)).toThrow();
        rmSync(outsideLink);
        symlinkSync(sibling, cacheLink);
        expect(() => fixtureSnapshot(ctx)).toThrow();
        rmSync(cacheLink);
      } finally {
        for (const link of [rootLink, outsideLink, cacheLink]) rmSync(link, { force: true });
        for (const dir of [prefix, sibling]) rmSync(dir, { recursive: true, force: true });
      }
    });
  }, 120_000);

  it('fixture snapshot refuses a forged fixture outside an injected temp root', () => {
    const a = realpathSync(mkdtempSync(join(tmpdir(), 'run-forged-root-')));
    const b = realpathSync(mkdtempSync(join(dirname(a), 'run-forged-fix-')));
    try {
      writeFileSync(join(b, 'x'), 'x');
      expect(b).not.toBe(a); expect(strictDescendant(a, b)).toBe(false);
      expect(() => fixtureSnapshot({ tmp: b }, b, { tmpRoot: a })).toThrow();
    } finally { for (const dir of [b, a]) rmSync(dir, { recursive: true, force: true }); }
    for (const dir of [a, b]) expect(existsSync(dir)).toBe(false);
  });

  it('fixture snapshot accepts a fixture inside an injected temp root', () => {
    const a = realpathSync(mkdtempSync(join(tmpdir(), 'run-forged-root-')));
    const c = mkdtempSync(join(a, 'f-'));
    try {
      writeFileSync(join(c, 'x'), 'x');
      expect(fixtureSnapshot({ tmp: c }, c, { tmpRoot: a, comparisonBase: a })).toEqual([join(c, 'x')]);
    } finally { for (const dir of [c, a]) rmSync(dir, { recursive: true, force: true }); }
    for (const dir of [a, c]) expect(existsSync(dir)).toBe(false);
  });

  it('fixture snapshot refuses temp roots and comparison bases outside os.tmpdir()', () => {
    const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'run-forged-fix-')));
    try {
      expect(() => fixtureSnapshot({ tmp }, tmp, { tmpRoot: dirname(realpathSync(tmpdir())) })).toThrow();
      expect(() => fixtureSnapshot({ tmp }, tmp, { comparisonBase: dirname(realpathSync(tmpdir())) })).toThrow();
    } finally { rmSync(tmp, { recursive: true, force: true }); }
    expect(existsSync(tmp)).toBe(false);
  });

  it('fixture snapshot refuses a temp-root override that only string-prefixes its comparison base', () => {
    const t = realpathSync(mkdtempSync(join(tmpdir(), 'run-forged-root-')));
    const p = mkdtempSync(t + '-prefix-');
    const d = mkdtempSync(join(p, 'f-'));
    try {
      writeFileSync(join(d, 'x'), 'x');
      expect(p.startsWith(t)).toBe(true); expect(relative(t, p).startsWith('..')).toBe(true);
      expect(() => fixtureSnapshot({ tmp: d }, d, { tmpRoot: p, comparisonBase: t })).toThrow();
    } finally { for (const dir of [d, p, t]) rmSync(dir, { recursive: true, force: true }); }
    for (const dir of [p, d, t]) expect(existsSync(dir)).toBe(false);
  });

  it('ahead-only passes; divergent and detached HEAD count all remote commits', async () => {
    await withBareOrigin(async ctx => {
      seedCheckout(ctx);
      ctx.commit({ 'local.txt': 'ahead' });
      const args = ['verify', `--checkout=${ctx.clone}`, '--mode=check', '--json'];
      expect(JSON.parse(runCli(ctx, args).stdout).verdict).toBeDefined();
      ctx.seedOriginBranch('main', { 'data.json': '{}' });
      ctx.git(['fetch', '--quiet', 'origin']); // changed ref invalidates cache
      expect(runCli(ctx, args).stderr).toContain('1 commits behind');
      ctx.git(['checkout', '--quiet', '--detach']);
      expect(runCli(ctx, args).stderr).toContain('1 commits behind');
    });
  }, 120_000);

  it('daemon and audited override reach harmless input validation, even on resume', async () => {
    await withBareOrigin(async ctx => {
      seedCheckout(ctx);
      ctx.seedOriginBranch('main', { 'data.json': '{}' });
      for (const env of [{ WE_DAEMON_MANAGED_CLONE: '1' }, { WE_OPERATION_ALLOW_STALE: '1' }]) {
        const r = runCli(ctx, ['open-pr', '--json'], env);
        expect(r.status).toBe(1); // no ref, no --branch, no lane lease (#81): the plan refuses; no PR sink is invoked
        expect(r.stdout).toMatch(/cannot plan this PR/);
        if (env.WE_OPERATION_ALLOW_STALE) expect(r.stderr).toMatch(/override: open-pr.*1 commits behind/);
      }
      const r = runCli(ctx, ['verify', '--resume=missing', '--json']);
      expect(r.status).toBe(1); expect(r.stderr).toContain('1 commits behind');
    });
  }, 120_000);
});


it('real attached lane slot passes while override cannot suppress the dispatch guard', async () => {
  await withBareOrigin(async ctx => {
    seedCheckout(ctx);
    ctx.seedOriginBranch('main', { 'scripts/drift.mjs': 'export const drift = 1;' });
    ctx.git(['fetch', '--quiet', 'origin']);
    // Off-main loaded code cannot be repaired by the dispatcher's main fast-forward.
    ctx.git(['checkout', '--quiet', '--detach']);
    const dispatch = runCli(ctx, ['dispatch-lane', '--num=1'], { WE_OPERATION_ALLOW_STALE: '1' });
    expect(dispatch.status).toBe(1);
    expect(dispatch.stderr).toMatch(/refusing to dispatch|stale/i);
    expect(dispatch.records).toEqual([]);
    // An ordinary lane is attached; detached open-pr runners need readable lease evidence.
    // Restore that geometry after the detached dispatch-refusal probe above.
    ctx.git(['checkout', '--quiet', 'main']);
    const lane = join(ctx.tmp, 'pool', 'web-everything', 'lane-1');
    mkdirSync(dirname(lane), { recursive: true });
    renameSync(ctx.clone, lane);
    const laneCtx = { ...ctx, clone: lane };
    // Argument validation follows freshness but precedes run creation.
    const invalid = runCli(laneCtx, ['open-pr', '--mode=invalid', '--json']);
    expect(invalid.status).toBe(2);
    expect(invalid.stdout, invalid.stderr).toContain('input field `mode` must be one of');
    expect(invalid.stderr).not.toMatch(/Refusing|override/);
    expect(invalid.records).toEqual([]);
    expect(invalid.calls).toEqual([]);

    // Planning runs after persistence: its refusal is recorded without submitting a PR.
    const r = runCli(laneCtx, ['open-pr', '--json']);
    expect(r.status).toBe(1);
    expect(r.stdout, r.stderr).toMatch(/cannot plan this PR/);
    expect(r.stderr).not.toMatch(/Refusing|override/);
    const outcome = JSON.parse(r.stdout);
    expect(outcome).toEqual(expect.objectContaining({ op: 'open-pr', stopped: 'step-refused', step: 'plan',
      applied: [], inFlight: [], pending: null, verdict: null, findings: {} }));
    expect(r.records).toEqual([`${outcome.runId}.json`]);
    const record = JSON.parse(readFileSync(join(ctx.tmp, 'runs', r.records[0]), 'utf8'));
    expect(record).toEqual(expect.objectContaining({ id: outcome.runId, op: 'open-pr', effects: [], pending: null,
      findings: {}, verdict: null }));
    expect(r.calls).toHaveLength(1);
    const call = JSON.parse(readFileSync(join(ctx.tmp, 'calls', r.calls[0]), 'utf8').trim());
    expect(call).toMatchObject({ operation: 'open-pr', callerKind: 'cli',
      outcome: { status: 'error', digest: expect.stringContaining('stopped=step-refused') } });
  });
}, 120_000);

describe('finishCodexAudit non-zero resume', () => {
  const run = { verdict: { code: 0, stdout: 'verdict: NOT WEAKENED\n', stderr: '' } };
  it('surfaces the refusal lines when resuming a completed run exits non-zero', () => {
    const r = finishCodexAudit({ run, code: 2, lines: ['error: run is already complete; --answer=accept refused'], json: false });
    expect(r.code).toBe(2);
    expect(r.lines.join('\n')).toContain('--answer=accept refused');
    expect(r.lines.join('\n')).toContain('NOT WEAKENED');
  });
  it('does not duplicate lines or change json/zero-exit output', () => {
    expect(finishCodexAudit({ run, code: 0, lines: ['x'], json: false }).lines).toEqual(['verdict: NOT WEAKENED']);
    expect(finishCodexAudit({ run, code: 2, lines: ['x'], json: true }).lines).toEqual(['x']);
    expect(finishCodexAudit({ run: null, code: 2, lines: ['x'], json: false }).lines).toEqual(['x']);
  });
});
