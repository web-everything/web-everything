/** unaudited-tip — real Git plans and hermetic fix-ready evidence. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs, { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { rebuildCloneAsJob } from '../daemon-rebuild/rebuild-job.mjs';
import { createJobStore } from '../daemon-jobs-runtime.mjs';
import { planRebuild } from '../daemon-rebuild/plan.mjs';
import { makeGit } from '../daemon-rebuild/shared.mjs';
import { readyBuildVerified, matchReadyCandidate, finalizeRebuild } from '../daemon-rebuild/adopt.mjs';
import { makeAuditedTipGate } from '../daemon-rebuild/audited-tip.mjs';
import { addOverlay, resolveOverlayFollowTip } from '../daemon-overlays.mjs';
import { rebuildClone } from '../daemon-rebuild.mjs';
import { watchPath } from '../daemon-force-adopt.mjs';
import { readReadyCandidateStrict, readReadyCandidate, writeReadyCandidate, assertReadyCandidatePins, StaleReadyPinError } from '../daemon-rebuild/state.mjs';
import { appendEntry, storePath } from '../../operations/ruled-weakened-store.mjs';
import { readRebuildState } from '../daemon-rebuild/state.mjs';
import { withOverlayAuditOff, withShippedPrefs, restoreOverlayPrefsReader } from './helpers/overlay-audit-off.mjs';
import { LEGACY_PLATFORM_PREFERENCES_PATHS, PLATFORM_PREFERENCES_PATH } from '../policy-cascade.mjs';
import { installReadyEvidenceFixture, restoreReadyEvidenceFixtures } from './helpers/audited-evidence.mjs';

// Same temp/Git helpers as overlay-pin; local tracking refs avoid network IO entirely.
const temps = [];
afterEach(() => { restoreReadyEvidenceFixtures(); restoreOverlayPrefsReader(); });
afterEach(() => { for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const mktemp = () => { const d = mkdtempSync(join(tmpdir(), 'we-unaudited-tip-')); temps.push(d); return d; };
const gitOk = (cwd, args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8', timeout: 20_000 });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr || r.stdout}`);
  return r.stdout.trim();
};
const write = (dir, name, content) => { mkdirSync(dirname(join(dir, name)), { recursive: true }); writeFileSync(join(dir, name), content); };
const ref = 'lane/moving';
const record = (sha, extra = {}) => ({ ref, sha, tests: 'green', audit: 'NOT WEAKENED', ...extra });
function evidence() {
  const dir = mktemp();
  const path = join(dir, 'fix-ready.jsonl');
  installReadyEvidenceFixture(path);
  const platform = join(dir, 'platform.json');
  writeFileSync(platform, '{}');
  return { path, dir, env: {
    HOME: dir, WE_FIX_READY_PATH: path, WE_PLATFORM_PREFERENCES_FILE: platform,
    WE_DAEMON_OVERLAY_FOLLOW_TIP: 'audited-only',
  }, save: (...rows) => writeFileSync(path, rows.map(r => JSON.stringify(r)).join('\n')) };
}
async function fixture() {
  const e = evidence();
  const root = join(e.dir, 'repo');
  mkdirSync(root);
  gitOk(root, ['init', '-q', '-b', 'main']);
  const commit = (content) => {
    write(root, 'moving.txt', content);
    gitOk(root, ['add', '-A']);
    gitOk(root, ['commit', '-q', '-m', content]);
    return gitOk(root, ['rev-parse', 'HEAD']);
  };
  const base = commit('base');
  gitOk(root, ['update-ref', 'refs/remotes/origin/main', base]);
  write(root, 'a.txt', 'A extra'); // A also adds a file, so A's content is distinguishable from moving.txt alone
  const a = commit('audited A');
  gitOk(root, ['update-ref', `refs/remotes/origin/${ref}`, a]);
  const git = makeGit({
    cwd: root, env: process.env,
    run: (args, opts) => spawnSync('git', args, { ...opts, encoding: 'utf8' }),
  });
  const args = { git, mainRef: 'origin/main', overlays: [{ ref, pr: 42 }], edgeResolve: false };
  e.save(record(a));
  const adopted = await planRebuild({ ...args, headSha: base, auditedTip: makeAuditedTipGate(e.env) });
  expect(adopted.ok).toBe(true);
  const b = commit('clean unaudited B');
  gitOk(root, ['update-ref', `refs/remotes/origin/${ref}`, b]);
  const plan = (extra = {}) => planRebuild({ ...args, headSha: adopted.finalSha, auditedTip: makeAuditedTipGate(e.env), ...extra });
  return { ...e, root, a, b, base, adopted, plan, git };
}

describe('unaudited-tip plans', () => {
  it.each(['missing', 'held-tip-only'])('validates audited applied A while holding unaudited B after main advances; rejects %s evidence for A', async (remainingEvidence) => {
    const f = await fixture();
    f.env.WE_DAEMON_OVERLAY_DIR = join(f.dir, 'overlays');
    addOverlay(f.root, { ref, pr: 42 }, { env: f.env });
    gitOk(f.root, ['update-ref', 'HEAD', f.adopted.finalSha]);
    const main = gitOk(f.root, ['commit-tree', `${f.base}^{tree}`, '-p', f.base, '-m', 'advance main']);
    gitOk(f.root, ['update-ref', 'refs/remotes/origin/main', main]);
    const plan = await f.plan();
    expect(plan.ok).toBe(true);
    expect(plan.mainSha).toBe(main);
    expect(plan.applied).toEqual([{ ref, pr: 42, sha: f.a, pinnedFrom: f.b }]);
    const ready = { prevHead: f.adopted.finalSha, adopt: plan };
    expect(assertReadyCandidatePins(f.root, ready, f.env)).toBe(ready);

    // The held tip's evidence cannot substitute for evidence of the applied SHA.
    f.save(...(remainingEvidence === 'held-tip-only' ? [record(f.b)] : []));
    expect(() => assertReadyCandidatePins(f.root, ready, f.env)).toThrow(StaleReadyPinError);
    expect(() => assertReadyCandidatePins(f.root, ready, f.env)).toThrow('Unaudited ready pin');
  });
  it.each(['throw', 'nonzero', 'empty', 'pad-throw'])(
    'retains the audit pin and refuses candidates when the hold-marker write fails: %s', async (failure) => {
      const f = await fixture();
      gitOk(f.root, ['update-ref', 'refs/remotes/origin/main', f.a]);
      const git = (args, opts) => {
        const subject = args[args.indexOf('-m') + 1];
        const target = failure === 'pad-throw' ? 'hold marker for overlay' : '(held at audited head)';
        if (args[0] === 'commit-tree' && subject.includes(target)) {
          if (failure.endsWith('throw')) throw new Error('injected hold-marker write failure\nENOSPC');
          return { status: failure === 'nonzero' ? 1 : 0, stdout: '', stderr: 'injected hold-marker write failure\nENOSPC' };
        }
        return f.git(args, opts);
      };
      const held = await f.plan({ git });
      expect(held.ok).toBe(false);
      expect(held.reason).toBe('pinned-overlay-hold-marker-failed');
      expect(held.applied).toContainEqual({ ref, pr: 42, sha: f.a, pinnedFrom: f.b });
      expect(held.detail).toMatchObject({ ref, sha: f.a, error: expect.stringContaining('injected hold-marker write failure') });
      expect(held.detail.message).not.toMatch(/[\r\n]/);
      // Refuse every ready path, including a candidate claiming pinnedFrom for the wrong sha.
      for (const match of ['exact', 'same-tree', 'superseded', 'fallback', 'fallback-main-moved']) {
        for (const sha of [f.b, 'an-earlier-unpinned-tip']) {
          const result = matchReadyCandidate({
            plan: held, prevHead: f.adopted.finalSha, nowMs: 2000, maxAgeMs: 10000,
            ready: { kind: match.startsWith('fallback') ? 'fallback' : 'candidate',
              passedAt: new Date(1000).toISOString(), prevHead: f.adopted.finalSha,
              forInputsKey: match === 'fallback-main-moved' ? 'older-inputs' : held.inputsKey, tree: 'same-tree',
              adopt: { ...held, finalSha: match === 'exact' ? held.finalSha : 'pending-build',
                applied: [{ ref, sha, pinnedFrom: f.b }] } },
            treeOf: () => match === 'same-tree' ? 'same-tree' : 'different-tree',
            stillWanted: () => true, verifyBuilt: () => true,
          });
          expect(result).toMatchObject({ adopt: null, reason: 'pinned-overlay-hold-marker-failed' });
        }
      }
    },
  );
  it('keeps audited adopted A when clean B has no record, even with noPin', async () => {
    const f = await fixture();
    const p = await f.plan({ noPin: new Set([ref]) });
    expect(p.ok).toBe(true);
    expect(p.applied).toEqual([{ ref, pr: 42, sha: f.a, pinnedFrom: f.b }]);
    expect(p.alerts).toContainEqual({ kind: 'overlay-unaudited-tip', detail: {
      ref, pr: 42, adopted: f.a, newTip: f.b,
      message: `overlay ${ref} keeps its audited adopted head ${f.a.slice(0, 10)}: new tip ${f.b.slice(0, 10)} has no fix-ready + audit record (unaudited-tip)`,
    } });
  });
  it('applies B when B has an audited fix-ready record', async () => {
    const f = await fixture();
    f.save(record(f.a), record(f.b));
    const p = await f.plan();
    expect(p.applied).toEqual([{ ref, pr: 42, sha: f.b }]);
    expect(p.alerts.some(a => a.kind === 'overlay-unaudited-tip')).toBe(false);
  });
  it('the prefs-file helper returns a null gate and applies B without evidence', async () => {
    const f = await fixture();
    const gate = makeAuditedTipGate(withOverlayAuditOff(f.env, { dir: f.dir }));
    expect(gate).toBeNull();
    expect((await f.plan({ auditedTip: gate })).applied).toEqual([{ ref, pr: 42, sha: f.b }]);
  });
  it('does not strand a new registration without an adopted head or record', async () => {
    const f = await fixture();
    f.save();
    const p = await f.plan({ headSha: f.base });
    expect(p.applied).toEqual([{ ref, pr: 42, sha: f.b }]);
    expect(p.alerts.some(a => a.kind === 'overlay-unaudited-tip')).toBe(false);
  });
  it('leaves an established overlay unaffected without reading evidence', async () => {
    const f = await fixture();
    const live = await f.plan({ auditedTip: null });
    const gate = vi.fn(() => false);
    const p = await f.plan({ headSha: live.finalSha, auditedTip: gate });
    expect(p.applied).toEqual([{ ref, pr: 42, sha: f.b }]);
    expect(gate).not.toHaveBeenCalled();
  });
  it('unreadable evidence fails closed to adopted A', async () => {
    const f = await fixture();
    rmSync(f.path);
    expect((await f.plan()).applied).toEqual([{ ref, pr: 42, sha: f.a, pinnedFrom: f.b }]);
  });
  it('leaves a merged moving tip unchanged without reading evidence', async () => {
    const f = await fixture();
    // B has since merged into main: no record is needed, and the gate must never be asked.
    gitOk(f.root, ['update-ref', 'refs/remotes/origin/main', f.b]);
    const followed = await f.plan({ auditedTip: null });
    const gate = vi.fn(() => false);
    const p = await f.plan({ auditedTip: gate });
    expect(gate).not.toHaveBeenCalled();
    expect(p.decisions).toEqual(followed.decisions);
    expect(p.decisions).toContainEqual({ ref, pr: 42, action: 'remove', reason: 'in-main', sha: f.b });
    expect(p.applied).toEqual(followed.applied);
    expect(p.alerts.some(a => a.kind === 'overlay-unaudited-tip')).toBe(false);
  });
  it('adopted A conflicts with advanced main while B has no record: B is not tried and the hold names the real remedy', async () => {
    const f = await fixture();
    // main advances onto A's file, so adopted A conflicts; the rebased tip B is a clean change on main.
    gitOk(f.root, ['checkout', '-q', '--detach', f.base]);
    write(f.root, 'moving.txt', 'main moved');
    gitOk(f.root, ['commit', '-qam', 'main moved']);
    const main2 = gitOk(f.root, ['rev-parse', 'HEAD']);
    gitOk(f.root, ['update-ref', 'refs/remotes/origin/main', main2]);
    write(f.root, 'other.txt', 'B only');
    gitOk(f.root, ['add', '-A']);
    gitOk(f.root, ['commit', '-q', '-m', 'rebased B']);
    const b2 = gitOk(f.root, ['rev-parse', 'HEAD']);
    gitOk(f.root, ['update-ref', `refs/remotes/origin/${ref}`, b2]);
    const p = await f.plan();
    expect(p.applied).toEqual([]);
    const drop = p.decisions.find(d => d.ref === ref);
    expect(drop).toMatchObject({ action: 'drop', reason: 'conflict', sha: f.a, unauditedTip: b2 });
    const dropped = p.alerts.find(a => a.kind === 'established-overlay-dropped');
    expect(dropped?.detail.message).toContain('unaudited-tip');
    expect(dropped.detail.message).toContain(b2.slice(0, 10));
    expect(dropped.detail.message).toContain('fix-ready');
    expect(dropped.detail.message).not.toContain('rebase its branch onto main');
    // Once B has a record, B itself applies and nothing is held.
    f.save(record(f.a), record(b2));
    const ok = await f.plan();
    expect(ok.applied).toEqual([{ ref, pr: 42, sha: b2 }]);
    expect(ok.alerts.some(a => a.kind === 'established-overlay-dropped')).toBe(false);
  });
  it('stack fallback never applies an unaudited tip: the set-aside base returns at its adopted head', async () => {
    const f = await fixture();
    // child C is built on unaudited B and conflicts with main, so the base (set aside as stack-contained) falls back.
    const child = 'lane/child';
    write(f.root, 'c.txt', 'child only');
    gitOk(f.root, ['add', '-A']);
    gitOk(f.root, ['commit', '-q', '-m', 'child on B']);
    gitOk(f.root, ['update-ref', `refs/remotes/origin/${child}`, gitOk(f.root, ['rev-parse', 'HEAD'])]);
    gitOk(f.root, ['checkout', '-q', '--detach', f.base]);
    write(f.root, 'c.txt', 'main c');
    gitOk(f.root, ['add', '-A']);
    gitOk(f.root, ['commit', '-q', '-m', 'main c']);
    gitOk(f.root, ['update-ref', 'refs/remotes/origin/main', gitOk(f.root, ['rev-parse', 'HEAD'])]);
    const stack = {
      overlays: [{ ref, pr: 42 }, { ref: child, pr: 43 }], stackMode: 'tops',
      prState: async () => 'OPEN', prBaseChain: async (pr) => (pr === 43 ? [ref] : []),
    };
    const gate = vi.fn(() => false);
    const p = await f.plan({ ...stack, auditedTip: gate });
    expect(p.decisions.find(d => d.ref === ref)).toMatchObject({ action: 'apply', reason: 'applied-stack-fallback', sha: f.a });
    expect(p.applied).toEqual([{ ref, pr: 42, sha: f.a, pinnedFrom: f.b }]);
    expect(p.alerts.some(a => a.kind === 'overlay-unaudited-tip')).toBe(true);
    // With a record for B the fallback applies B itself, exactly as before.
    f.save(record(f.a), record(f.b));
    const ok = await f.plan(stack);
    expect(ok.applied).toEqual([{ ref, pr: 42, sha: f.b }]);
  });
  it('a squash-merged unaudited tip (not an ancestor, adds nothing to main) is retired as in-main, never held', async () => {
    const f = await fixture();
    gitOk(f.root, ['checkout', '-q', '--detach', f.base]);
    write(f.root, 'moving.txt', 'clean unaudited B');
    write(f.root, 'a.txt', 'A extra'); // the whole PR (A then B) squashed into one main commit
    gitOk(f.root, ['add', '-A']);
    gitOk(f.root, ['commit', '-q', '-m', 'squash of B']);
    gitOk(f.root, ['update-ref', 'refs/remotes/origin/main', gitOk(f.root, ['rev-parse', 'HEAD'])]);
    const gate = vi.fn(() => false);
    const p = await f.plan({ auditedTip: gate });
    expect(gate).not.toHaveBeenCalled();
    expect(p.decisions.find(d => d.ref === ref)).toMatchObject({ action: 'remove', reason: 'in-main', sha: f.b });
    expect(p.alerts.some(a => a.kind === 'overlay-unaudited-tip')).toBe(false);
  });
  it('the retry pass records a held head as pinnedFrom, so it never counts as the applied tip', async () => {
    const f = await fixture();
    // main moves moving.txt so adopted A conflicts and drops; a later overlay Q then makes A merge cleanly.
    gitOk(f.root, ['checkout', '-q', '--detach', f.base]);
    write(f.root, 'moving.txt', 'main moved');
    gitOk(f.root, ['commit', '-qam', 'main moved']);
    const main2 = gitOk(f.root, ['rev-parse', 'HEAD']);
    gitOk(f.root, ['update-ref', 'refs/remotes/origin/main', main2]);
    write(f.root, 'moving.txt', 'audited A');
    gitOk(f.root, ['commit', '-qam', 'Q']);
    gitOk(f.root, ['update-ref', 'refs/remotes/origin/lane/q', gitOk(f.root, ['rev-parse', 'HEAD'])]);
    const p = await f.plan({ overlays: [{ ref, pr: 42 }, { ref: 'lane/q', pr: 44 }] });
    expect(p.decisions.find(d => d.ref === ref)).toMatchObject({ action: 'apply', reason: 'applied-retry', sha: f.a });
    expect(p.applied.find(a => a.ref === ref)).toEqual({ ref, pr: 42, sha: f.a, pinnedFrom: f.b });
  });
  it.each([
    ['upstream-equivalent (git cherry)', async (f) => {
      gitOk(f.root, ['checkout', '-q', '--detach', f.base]);
      // -x changes the message, so the copy is a different commit (not A itself) with the same patch-id.
      gitOk(f.root, ['cherry-pick', '-x', f.a]);
      return gitOk(f.root, ['rev-parse', 'HEAD']);
    }],
    ['same content on main (tree compare)', async (f) => {
      gitOk(f.root, ['checkout', '-q', '--detach', f.base]);
      write(f.root, 'moving.txt', 'audited A');
      write(f.root, 'a.txt', 'A extra');
      gitOk(f.root, ['add', '-A']);
      gitOk(f.root, ['commit', '-q', '-m', 'squash-like A']);
      return gitOk(f.root, ['rev-parse', 'HEAD']);
    }],
  ])('holding unaudited B keeps the registration when adopted A is %s on main', async (_name, advance) => {
    const f = await fixture();
    gitOk(f.root, ['update-ref', 'refs/remotes/origin/main', await advance(f)]);
    const held = await f.plan();
    const hd = held.decisions.find(d => d.ref === ref);
    expect(hd).toMatchObject({ action: 'skip', reason: 'unaudited-tip-held', sha: f.a });
    expect(held.decisions.some(d => d.action === 'remove')).toBe(false);
    expect(held.alerts.some(a => a.kind === 'overlay-unaudited-tip')).toBe(true);
    // B is audited: the real tip is judged on its own (still unmerged, so it is not treated as in-main).
    f.save(record(f.a), record(f.b));
    const ok = await f.plan();
    expect(ok.decisions.find(d => d.ref === ref)?.sha).toBe(f.b);
    expect(ok.decisions.find(d => d.ref === ref)?.reason).not.toBe('unaudited-tip-held');
  });
  it.each([
    ['squash-like content on main', async (f) => {
      gitOk(f.root, ['checkout', '-q', '--detach', f.base]);
      write(f.root, 'moving.txt', 'audited A');
      write(f.root, 'a.txt', 'A extra');
      gitOk(f.root, ['add', '-A']);
      gitOk(f.root, ['commit', '-q', '-m', 'squash-like A']);
      return gitOk(f.root, ['rev-parse', 'HEAD']);
    }],
    ['A merged into main itself (graduated ancestor)', async (f) => f.a],
  ])('a held build is byte-stable while the unaudited branch keeps moving: %s', async (_name, advance) => {
    const f = await fixture();
    gitOk(f.root, ['update-ref', 'refs/remotes/origin/main', await advance(f)]);
    const first = await f.plan();
    // The author pushes another unaudited commit B2; the held build must be the very same commit (no rebuild churn).
    gitOk(f.root, ['checkout', '-q', '--detach', f.b]);
    write(f.root, 'moving.txt', 'unaudited B2');
    gitOk(f.root, ['commit', '-qam', 'B2']);
    gitOk(f.root, ['update-ref', `refs/remotes/origin/${ref}`, gitOk(f.root, ['rev-parse', 'HEAD'])]);
    const second = await f.plan({ headSha: first.finalSha });
    expect(second.finalSha).toBe(first.finalSha);
    expect(second.upToDate).toBe(true);
  });
  it.each([
    ['squash-like content on main', async (f) => {
      gitOk(f.root, ['checkout', '-q', '--detach', f.base]);
      write(f.root, 'moving.txt', 'audited A');
      write(f.root, 'a.txt', 'A extra');
      gitOk(f.root, ['add', '-A']);
      gitOk(f.root, ['commit', '-q', '-m', 'squash-like A']);
      return gitOk(f.root, ['rev-parse', 'HEAD']);
    }],
    ['A merged into main itself (graduated ancestor)', async (f) => f.a],
  ])('the audit hold survives successive rebuilds after the adopted head reaches main: %s', async (_name, advance) => {
    const f = await fixture();
    gitOk(f.root, ['update-ref', 'refs/remotes/origin/main', await advance(f)]);
    const gate = vi.fn(() => false);
    const first = await f.plan({ auditedTip: gate });
    expect(first.decisions.find(d => d.ref === ref)).toMatchObject({ action: 'skip', reason: 'unaudited-tip-held', sha: f.a });
    // The held build is adopted; the next rebuild starts from it and must STILL hold B (and still ask the gate).
    const second = await f.plan({ auditedTip: gate, headSha: first.finalSha });
    expect(gate).toHaveBeenCalled();
    expect(second.decisions.find(d => d.ref === ref)).toMatchObject({ action: 'skip', reason: 'unaudited-tip-held', sha: f.a });
    expect(second.applied.some(a => a.sha === f.b)).toBe(false);
    expect(second.upToDate).toBe(true);
    // A third rebuild from the second build still holds; once B has a record it is judged on its own.
    const third = await f.plan({ auditedTip: gate, headSha: second.finalSha });
    expect(third.decisions.find(d => d.ref === ref)?.reason).toBe('unaudited-tip-held');
    f.save(record(f.a), record(f.b));
    const ok = await f.plan({ headSha: third.finalSha });
    expect(ok.decisions.find(d => d.ref === ref)?.sha).toBe(f.b);
    expect(ok.decisions.find(d => d.ref === ref)?.reason).not.toBe('unaudited-tip-held');
  });
});

describe('unaudited-tip across stack containment and mechanism-conflict retries', () => {
  const commitFiles = (root, files, msg) => {
    for (const [name, content] of Object.entries(files)) write(root, name, content);
    gitOk(root, ['add', '-A']);
    gitOk(root, ['commit', '-q', '-m', msg]);
    return gitOk(root, ['rev-parse', 'HEAD']);
  };
  const detach = (root, sha) => gitOk(root, ['checkout', '-q', '--detach', sha]);
  const track = (root, name, sha) => gitOk(root, ['update-ref', name, sha]);
  const gitFor = (root) => makeGit({
    cwd: root, env: process.env, run: (args, opts) => spawnSync('git', args, { ...opts, encoding: 'utf8' }),
  });
  const stackOpts = (top, topPr) => ({
    overlays: [{ ref, pr: 42 }, { ref: top, pr: topPr }], stackMode: 'tops',
    prState: async () => 'OPEN', prBaseChain: async (pr) => (pr === topPr ? [ref] : []),
  });

  it('a base set aside as stack-contained keeps its audit hold when it later advances to an unaudited tip', async () => {
    const f = await fixture();
    // Stack top T is built on adopted A; the registered base is still A, so it is stack-contained and only T is recorded.
    const top = 'lane/top';
    detach(f.root, f.a);
    const t = commitFiles(f.root, { 't.txt': 'top only' }, 'top on A');
    track(f.root, `refs/remotes/origin/${top}`, t);
    track(f.root, `refs/remotes/origin/${ref}`, f.a);
    const stack = stackOpts(top, 43);
    const contained = await f.plan(stack);
    expect(contained.decisions.find(d => d.ref === ref)).toMatchObject({ action: 'skip', reason: 'stack-contained', sha: f.a });
    expect(contained.applied.map(a => a.ref)).toEqual([top]);
    // The identity marker is byte-stable: re-planning from the adopted build changes nothing.
    expect((await f.plan({ ...stack, headSha: contained.finalSha })).upToDate).toBe(true);
    // The base now advances to unaudited B (a clean, non-clashing change): the gate must be asked and A kept.
    track(f.root, `refs/remotes/origin/${ref}`, f.b);
    const gate = vi.fn((r, sha) => !(r === ref && sha === f.b));
    const held = await f.plan({ ...stack, headSha: contained.finalSha, auditedTip: gate });
    expect(gate).toHaveBeenCalledWith(ref, f.b);
    expect(held.applied.some(a => a.sha === f.b)).toBe(false);
    expect(held.applied.find(a => a.ref === ref)).toEqual({ ref, pr: 42, sha: f.a, pinnedFrom: f.b });
    expect(held.alerts.some(a => a.kind === 'overlay-unaudited-tip' && a.detail.ref === ref && a.detail.newTip === f.b)).toBe(true);
    // The hold also survives the next rebuild, and lifts once B has a fix-ready + audit record.
    const again = await f.plan({ ...stack, headSha: held.finalSha, auditedTip: gate });
    expect(again.applied.some(a => a.sha === f.b)).toBe(false);
    f.save(record(f.a), record(f.b));
    const ok = await f.plan({ ...stack, headSha: again.finalSha });
    expect(ok.applied.find(a => a.ref === ref)).toEqual({ ref, pr: 42, sha: f.b });
  });

  it('a base FIRST adopted through a stack top (no merge record, no audit record) is held when it later advances to an unaudited tip', async () => {
    const f = await fixture();
    // Build from plain main: base A and its top T are both new registrations, so A has no adopted history at all and
    // only T is recorded (A is stack-contained). Nothing was ever audited, and a new registration is not gated.
    const top = 'lane/top';
    detach(f.root, f.a);
    const t = commitFiles(f.root, { 't.txt': 'top only' }, 'top on A');
    track(f.root, `refs/remotes/origin/${top}`, t);
    track(f.root, `refs/remotes/origin/${ref}`, f.a);
    const stack = stackOpts(top, 43);
    const none = vi.fn(() => false);
    const first = await f.plan({ ...stack, headSha: f.base, auditedTip: none });
    expect(first.decisions.find(d => d.ref === ref)).toMatchObject({ action: 'skip', reason: 'stack-contained', sha: f.a });
    expect(first.applied.map(a => a.ref)).toEqual([top]);
    // The base advances to unaudited B: the build must still know A was adopted, so the gate is asked and A is kept.
    track(f.root, `refs/remotes/origin/${ref}`, f.b);
    const gate = vi.fn(() => false);
    const held = await f.plan({ ...stack, headSha: first.finalSha, auditedTip: gate });
    expect(gate).toHaveBeenCalledWith(ref, f.b);
    expect(held.applied.some(a => a.sha === f.b)).toBe(false);
    expect(held.alerts.some(a => a.kind === 'overlay-unaudited-tip' && a.detail.ref === ref && a.detail.newTip === f.b)).toBe(true);
    // Once the top has left, the hold still stands (the marker survives) and lifts only with evidence for B.
    const again = await f.plan({ ...stack, headSha: held.finalSha, auditedTip: gate });
    expect(again.applied.some(a => a.sha === f.b)).toBe(false);
    f.save(record(f.b));
    const ok = await f.plan({ ...stack, headSha: again.finalSha });
    expect(ok.applied.find(a => a.ref === ref)).toMatchObject({ ref, sha: f.b });
  });

  it('an identity marker never makes a ready record unverifiable (readyBuildVerified steps over it)', async () => {
    const f = await fixture();
    const top = 'lane/top';
    detach(f.root, f.a);
    const t = commitFiles(f.root, { 't.txt': 'top only' }, 'top on A');
    track(f.root, `refs/remotes/origin/${top}`, t);
    track(f.root, `refs/remotes/origin/${ref}`, f.a);
    const contained = await f.plan(stackOpts(top, 43));
    expect(contained.applied.map(a => a.ref)).toEqual([top]);
    // The marker really is the last commit (so the walk would otherwise start on a non-overlay commit)...
    expect(gitOk(f.root, ['log', '-1', '--format=%s', contained.finalSha])).toMatch(/\(identity marker\)$/);
    // ...and the record still verifies against the live refs.
    expect(readyBuildVerified({ git: gitFor(f.root), adopt: contained, mainTip: f.base, prevHead: f.base })).toBe(true);
  });

  it('a moved stack base never leaves its NEW head in the build history, so the next plan is byte-stable and keeps the top', async () => {
    const f = await fixture();
    const top = 'lane/top';
    detach(f.root, f.a);
    const t = commitFiles(f.root, { 't.txt': 'top only' }, 'top on A');
    track(f.root, `refs/remotes/origin/${top}`, t);
    track(f.root, `refs/remotes/origin/${ref}`, f.a);
    const stack = { ...stackOpts(top, 43), auditedTip: () => true };
    const first = await f.plan(stack);
    // The base is rebased onto a head P2 that clashes with the top, and the gate allows everything.
    detach(f.root, f.base);
    const p2 = commitFiles(f.root, { 't.txt': 'P2 clashes with the top' }, 'P2');
    track(f.root, `refs/remotes/origin/${ref}`, p2);
    const moved = await f.plan({ ...stack, headSha: first.finalSha });
    expect(moved.decisions.find(d => d.ref === ref)).toMatchObject({ action: 'skip', reason: 'stack-base-moved', sha: p2 });
    expect(moved.applied.map(a => a.ref)).toEqual([top]);
    // P2 is not in the build: it must not be an ancestor of the new head (that would read as live + established).
    expect(spawnSync('git', ['merge-base', '--is-ancestor', p2, moved.finalSha], { cwd: f.root }).status).not.toBe(0);
    const again = await f.plan({ ...stack, headSha: moved.finalSha });
    expect(again.upToDate).toBe(true);
  });

  it('a moved stack base keeps its audit hold: once the top leaves, the base advancing to an unaudited tip is held at its adopted head', async () => {
    const f = await fixture();
    const top = 'lane/top';
    detach(f.root, f.a);
    const t = commitFiles(f.root, { 't.txt': 'top only' }, 'top on A');
    track(f.root, `refs/remotes/origin/${top}`, t);
    track(f.root, `refs/remotes/origin/${ref}`, f.a);
    const stack = { ...stackOpts(top, 43), auditedTip: () => true };
    const first = await f.plan(stack);
    detach(f.root, f.base);
    const p2 = commitFiles(f.root, { 't.txt': 'P2 clashes with the top' }, 'P2');
    track(f.root, `refs/remotes/origin/${ref}`, p2);
    const moved = await f.plan({ ...stack, headSha: first.finalSha });
    expect(moved.decisions.find(d => d.ref === ref)).toMatchObject({ action: 'skip', reason: 'stack-base-moved' });
    // The top is gone and the base is now a plain overlay at an UNAUDITED tip B: the gate must be asked, A kept.
    track(f.root, `refs/remotes/origin/${ref}`, f.b);
    const gate = vi.fn((r, sha) => !(r === ref && sha === f.b));
    const held = await f.plan({ overlays: [{ ref, pr: 42 }], headSha: moved.finalSha, auditedTip: gate });
    expect(gate).toHaveBeenCalledWith(ref, f.b);
    expect(held.applied.some(a => a.sha === f.b)).toBe(false);
    expect(held.applied.find(a => a.ref === ref)).toEqual({ ref, pr: 42, sha: f.a, pinnedFrom: f.b });
    expect(held.alerts.some(a => a.kind === 'overlay-unaudited-tip' && a.detail.ref === ref && a.detail.newTip === f.b)).toBe(true);
  });

  it('a mechanism-conflict retry applies the held head with pinnedFrom, so the live stack base still falls back', async () => {
    const e = evidence();
    const root = join(e.dir, 'repo');
    mkdirSync(root);
    gitOk(root, ['init', '-q', '-b', 'main']);
    const m0 = commitFiles(root, { 'scripts/lib/daemon-rebuild.mjs': 'm0', 'scripts/lib/daemon-overlays.mjs': 'o' }, 'm0');
    track(root, 'refs/remotes/origin/main', m0);
    // A (adopted, touches mechanism paths + x.txt); S is a stack base; B is S + a new unaudited change to the moving overlay.
    const a = commitFiles(root, { 'scripts/lib/daemon-rebuild.mjs': 'A mech', 'x.txt': 'A x' }, 'audited A');
    track(root, `refs/remotes/origin/${ref}`, a);
    const git = gitFor(root);
    e.save(record(a));
    const args = { git, mainRef: 'origin/main', edgeResolve: false, auditedTip: makeAuditedTipGate(e.env) };
    const adopted = await planRebuild({ ...args, headSha: m0, overlays: [{ ref, pr: 42 }] });
    expect(adopted.applied).toEqual([{ ref, pr: 42, sha: a }]);
    detach(root, m0);
    const s = commitFiles(root, { 's.txt': 'S only' }, 'stack base S');
    track(root, 'refs/remotes/origin/lane/base', s);
    const b = commitFiles(root, { 'scripts/lib/daemon-rebuild.mjs': 'B mech', 'x.txt': 'B x' }, 'unaudited B on S');
    track(root, `refs/remotes/origin/${ref}`, b);
    // main moves the mechanism file (A now conflicts and is skip-able: main has the mechanism); Q makes A merge cleanly later.
    detach(root, m0);
    const m1 = commitFiles(root, { 'scripts/lib/daemon-rebuild.mjs': 'main moved' }, 'm1');
    track(root, 'refs/remotes/origin/main', m1);
    const q = commitFiles(root, { 'scripts/lib/daemon-rebuild.mjs': 'A mech' }, 'Q');
    track(root, 'refs/remotes/origin/lane/q', q);
    const plan = await planRebuild({
      ...args, headSha: adopted.finalSha, stackMode: 'tops', prState: async () => 'OPEN', prBaseChain: async () => [],
      overlays: [{ ref, pr: 42 }, { ref: 'lane/base', pr: 45 }, { ref: 'lane/q', pr: 44 }],
    });
    expect(plan.ok).toBe(true);
    expect(plan.decisions.find(d => d.ref === ref)).toMatchObject({ action: 'apply', reason: 'applied-retry', sha: a });
    // The retry applied A, not B: it must say so, and A must not count as the top that replaced base S.
    expect(plan.applied.find(x => x.ref === ref)).toEqual({ ref, pr: 42, sha: a, pinnedFrom: b });
    expect(plan.decisions.find(d => d.ref === 'lane/base')).toMatchObject({ action: 'apply', reason: 'applied-stack-fallback', sha: s });
    expect(plan.applied.some(x => x.ref === 'lane/base' && x.sha === s)).toBe(true);
  });

  it('a pinned overlay skipped as contained in an earlier top keeps its audit hold when it later advances to an unaudited tip', async () => {
    const f = await fixture();
    // Top T carries A's content and is listed first; pinned P (registered at audited A) merges to nothing: skipped, no record.
    const top = 'lane/top';
    detach(f.root, f.a);
    const t = commitFiles(f.root, { 't.txt': 'top only' }, 'top on A');
    track(f.root, `refs/remotes/origin/${top}`, t);
    track(f.root, `refs/remotes/origin/${ref}`, f.a);
    const overlays = [{ ref: top, pr: 43 }, { ref, pr: 42, pinned: true }];
    const contained = await f.plan({ overlays, headSha: f.base, stackMode: 'independent' });
    expect(contained.decisions.find(d => d.ref === ref)).toMatchObject({ action: 'skip', reason: 'pinned-contained-in-applied', sha: f.a });
    expect(contained.applied.map(a => a.ref)).toEqual([top]);
    // The skip is byte-stable on re-plan, and P advancing to unaudited B (T gone) must still be held at A.
    expect((await f.plan({ overlays, headSha: contained.finalSha, stackMode: 'independent' })).upToDate).toBe(true);
    track(f.root, `refs/remotes/origin/${ref}`, f.b);
    const gate = vi.fn((r, sha) => !(r === ref && sha === f.b));
    const held = await f.plan({ overlays: [{ ref, pr: 42, pinned: true }], headSha: contained.finalSha, auditedTip: gate });
    expect(gate).toHaveBeenCalledWith(ref, f.b);
    expect(held.applied.some(a => a.sha === f.b)).toBe(false);
    expect(held.applied.find(a => a.ref === ref)).toEqual({ ref, pr: 42, sha: f.a, pinnedFrom: f.b });
    expect(held.alerts.some(a => a.kind === 'overlay-unaudited-tip' && a.detail.ref === ref && a.detail.newTip === f.b)).toBe(true);
  });

  it('a pinned conflict skip that the retry pass finds already carried keeps its audit hold for the next unaudited tip', async () => {
    const e = evidence();
    const root = join(e.dir, 'repo');
    mkdirSync(root);
    gitOk(root, ['init', '-q', '-b', 'main']);
    const m0 = commitFiles(root, { 'scripts/lib/daemon-rebuild.mjs': 'm0', 'scripts/lib/daemon-overlays.mjs': 'o' }, 'm0');
    track(root, 'refs/remotes/origin/main', m0);
    const a = commitFiles(root, { 'scripts/lib/daemon-rebuild.mjs': 'A mech', 'x.txt': 'A x' }, 'audited A');
    track(root, `refs/remotes/origin/${ref}`, a);
    const b = commitFiles(root, { 'scripts/lib/daemon-rebuild.mjs': 'B mech', 'x.txt': 'B x' }, 'unaudited B');
    detach(root, m0);
    const m1 = commitFiles(root, { 'scripts/lib/daemon-rebuild.mjs': 'main moved' }, 'm1');
    track(root, 'refs/remotes/origin/main', m1);
    // Q carries all of A's changes: A conflicts with main and is skipped, then merges to nothing in the retry pass.
    const q = commitFiles(root, { 'scripts/lib/daemon-rebuild.mjs': 'A mech', 'x.txt': 'A x' }, 'Q has A');
    track(root, 'refs/remotes/origin/lane/q', q);
    e.save(record(a));
    const args = { git: gitFor(root), mainRef: 'origin/main', edgeResolve: false, stackMode: 'independent', prState: async () => 'OPEN' };
    const overlays = [{ ref, pr: 42 }, { ref: 'lane/q', pr: 44 }];
    const first = await planRebuild({ ...args, overlays, headSha: m0, auditedTip: makeAuditedTipGate(e.env) });
    expect(first.ok).toBe(true);
    expect(first.decisions.find(d => d.ref === ref)).toMatchObject({ action: 'skip', reason: 'pinned-overlay-conflict-skipped', sha: a });
    expect(first.applied.map(x => x.ref)).toEqual(['lane/q']);
    // A advances to unaudited B: the gate must be asked and A kept (the held head still adds nothing to the build).
    track(root, `refs/remotes/origin/${ref}`, b);
    const gate = vi.fn((r, sha) => !(r === ref && sha === b));
    const held = await planRebuild({ ...args, overlays, headSha: first.finalSha, auditedTip: gate });
    expect(gate).toHaveBeenCalledWith(ref, b);
    expect(held.applied.some(x => x.sha === b)).toBe(false);
  });

  it('a conflict-drop whose adopted head a sibling carries keeps its audit hold for the next unaudited tip', async () => {
    const e = evidence();
    const root = join(e.dir, 'repo');
    mkdirSync(root);
    gitOk(root, ['init', '-q', '-b', 'main']);
    const m0 = commitFiles(root, { 'x.txt': 'base', 'y.txt': 'base' }, 'm0');
    track(root, 'refs/remotes/origin/main', m0);
    // O is adopted at audited A; T is built on A, so T carries A by ancestry. Build 1 applies both.
    const a = commitFiles(root, { 'x.txt': 'A x' }, 'audited A');
    track(root, `refs/remotes/origin/${ref}`, a);
    const t = commitFiles(root, { 't.txt': 'T' }, 'T on A');
    track(root, 'refs/remotes/origin/lane/t', t);
    const audited = new Set([a]);
    const gate = vi.fn((r, sha) => audited.has(sha));
    const args = {
      git: gitFor(root), mainRef: 'origin/main', edgeResolve: false, stackMode: 'independent', prState: async () => 'OPEN',
      auditedTip: gate, overlays: [{ ref, pr: 42 }, { ref: 'lane/t', pr: 43 }],
    };
    const first = await planRebuild({ ...args, headSha: m0 });
    expect(first.ok).toBe(true);
    // O moves to an AUDITED head B that conflicts with the live tree (A and B both change x.txt): dropped, A stays carried by T.
    detach(root, m0);
    const b = commitFiles(root, { 'x.txt': 'B x' }, 'audited B, conflicts with A');
    audited.add(b);
    track(root, `refs/remotes/origin/${ref}`, b);
    const second = await planRebuild({ ...args, headSha: first.finalSha });
    expect(second.ok).toBe(true);
    expect(second.decisions.find(d => d.ref === ref)).toMatchObject({ action: expect.stringMatching(/drop|skip/) });
    // O is rebased onto A as an UNAUDITED B2 that merges cleanly: it must be asked about, and held at its adopted head.
    detach(root, a);
    const b2 = commitFiles(root, { 'b2.txt': 'new' }, 'unaudited B2');
    track(root, `refs/remotes/origin/${ref}`, b2);
    gate.mockClear();
    const third = await planRebuild({ ...args, headSha: second.finalSha });
    expect(gate).toHaveBeenCalledWith(ref, b2);
    expect(third.applied.some(x => x.sha === b2)).toBe(false);
  });

  it('a conflict-drop of an overlay whose adopted head already reached main keeps its audit hold for the next unaudited tip', async () => {
    const f = await fixture();
    // The adopted head A merges into main (graduated): O's identity is then read from the graduated head only.
    gitOk(f.root, ['update-ref', 'refs/remotes/origin/main', f.a]);
    // O moves to an AUDITED head that conflicts with main (same file, different content): a plain conflict drop.
    detach(f.root, f.base);
    const bc = commitFiles(f.root, { 'moving.txt': 'audited but conflicts with main' }, 'audited Bc');
    track(f.root, `refs/remotes/origin/${ref}`, bc);
    f.save(record(f.a), record(bc));
    const dropped = await f.plan();
    expect(dropped.ok).toBe(true);
    expect(dropped.decisions.find(d => d.ref === ref)).toMatchObject({ action: 'drop', reason: 'conflict', sha: bc });
    // O is rebased onto main as an UNAUDITED clean tip: the gate must be asked and the graduated head kept, not B2 applied.
    detach(f.root, f.a);
    const b2 = commitFiles(f.root, { 'b2.txt': 'new' }, 'unaudited B2');
    track(f.root, `refs/remotes/origin/${ref}`, b2);
    const gate = vi.fn((r, sha) => sha !== b2);
    const held = await f.plan({ headSha: dropped.finalSha, auditedTip: gate });
    expect(gate).toHaveBeenCalledWith(ref, b2);
    expect(held.applied.some(x => x.sha === b2)).toBe(false);
    expect(held.alerts.some(x => x.kind === 'overlay-unaudited-tip' && x.detail.newTip === b2)).toBe(true);
  });
});

// The production entry points must hand the gate to the planner; the planner tests above inject their own.
describe('unaudited-tip: a pending ready candidate never outlives its audit evidence', () => {
  const passedAt = new Date(1_000_000).toISOString();
  const candidate = (applied, over = {}) => ({
    kind: 'candidate', prevHead: 'H', tree: 'T1', passedAt,
    adopt: { finalSha: 'S1', inputsKey: 'K1', mainSha: 'M1', applied }, ...over,
  });
  // The live plan reports each tip it holds back as an `overlay-unaudited-tip` alert (the gate's own, already exempting
  // established, merged and never-adopted registrations): that alert is what the record is re-judged against.
  const holding = (sha) => ({ kind: 'overlay-unaudited-tip', detail: { ref, pr: 42, adopted: 'a1', newTip: sha } });
  const plan = { finalSha: 'S2', inputsKey: 'K2', mainSha: 'M2', applied: [], alerts: [holding('b1')] };
  const args = (over = {}) => ({
    ready: candidate([{ ref, sha: 'b1' }]), plan, prevHead: 'H', treeOf: () => 'T2', stillWanted: () => true,
    verifyBuilt: () => true, liveApplied: [], nowMs: 1_000_000 + 60_000, maxAgeMs: 3_600_000, ...over,
  });
  const cleared = { ...plan, alerts: [] }; // evidence for b1 is back (or it never needed any)

  it('refuses a superseded record applying a tip the live plan holds for audit, and adopts it once the plan stops holding it', () => {
    expect(matchReadyCandidate(args())).toMatchObject({ adopt: null, reason: 'ready-audit-revoked', omitted: [ref] });
    expect(matchReadyCandidate(args({ plan: cleared })).match).toBe('superseded');
  });

  it('refuses a held tip in a plain-main fallback record too', () => {
    const fallback = candidate([{ ref, sha: 'b1' }], { kind: 'fallback', forInputsKey: 'K2', dropRefs: [] });
    expect(matchReadyCandidate(args({ ready: fallback })).reason).toBe('ready-audit-revoked');
    expect(matchReadyCandidate(args({ ready: fallback, plan: cleared })).match).toBe('fallback');
  });

  it('only a tip the plan holds counts: another tip of the ref, another ref, or a held head applied with pinnedFrom pass', () => {
    expect(matchReadyCandidate(args({ ready: candidate([{ ref, sha: 'b2' }]) })).match).toBe('superseded');
    expect(matchReadyCandidate(args({ ready: candidate([{ ref: 'lane/other', sha: 'b1' }]) })).match).toBe('superseded');
    expect(matchReadyCandidate(args({ ready: candidate([{ ref, sha: 'a1', pinnedFrom: 'b1' }]) })).match).toBe('superseded');
  });

  it('checks the tips actually adopted: exact uses the record, same-tree uses the live plan', () => {
    const exact = candidate([{ ref, sha: 'b1' }], { adopt: { finalSha: 'S2', inputsKey: 'K2', mainSha: 'M2', applied: [{ ref, sha: 'b1' }] } });
    expect(matchReadyCandidate(args({ ready: exact })).reason).toBe('ready-audit-revoked');
    // The live plan contains no B, so adopting its tree-equivalent commit does not adopt the revoked tip.
    expect(matchReadyCandidate(args({ treeOf: () => 'T1' })).match).toBe('same-tree');
  });

  it.each(['exact', 'same-tree'])('%s rechecks current evidence after the live plan was minted', (match) => {
    const applied = [{ ref, sha: 'b1' }];
    const live = { ...cleared, applied, auditAdopted: [ref] };
    const ready = candidate(applied, match === 'exact' ? { adopt: live } : {});
    for (const evidence of [false, null]) {
      const gate = vi.fn(() => evidence);
      expect(matchReadyCandidate(args({ ready, plan: live, treeOf: () => 'T1', auditedTip: gate })))
        .toMatchObject({ adopt: null, reason: 'ready-audit-revoked', omitted: [ref] });
      expect(gate).toHaveBeenCalledWith(ref, 'b1');
    }
    expect(matchReadyCandidate(args({ ready, plan: live, treeOf: () => 'T1', auditedTip: () => true })).match).toBe(match);
  });

  it('real plan: a record built while B had evidence is refused once that evidence is revoked', async () => {
    const f = await fixture();
    f.save(record(f.a), record(f.b)); // B audited: the plan applies B and the build is smoked and recorded as ready
    const built = await f.plan();
    expect(built.applied.find(a => a.ref === ref)).toEqual({ ref, pr: 42, sha: f.b });
    f.save(record(f.a), record(f.b), { ...record(f.b), tests: 'red' }); // a later red record for B revokes it
    const live = await f.plan();
    expect(live.alerts.some(a => a.kind === 'overlay-unaudited-tip' && a.detail.newTip === f.b)).toBe(true);
    const head = f.adopted.finalSha;
    const ready = candidate(built.applied, {
      prevHead: head, adopt: { finalSha: built.finalSha, inputsKey: built.inputsKey, mainSha: built.mainSha, applied: built.applied },
    });
    const m = matchReadyCandidate(args({ ready, plan: { ...live, finalSha: 'other', inputsKey: 'K2' }, prevHead: head }));
    expect(m).toMatchObject({ adopt: null, reason: 'ready-audit-revoked' });
  });

  // Operator send-back (R10 + R918): the live plan's alert names only the LATEST tip C, so revoked evidence for the
  // record's own tip B was never re-checked. The matcher now re-asks the gate for every tip the record applies.
  it('re-checks the record\'s OWN tip when the live alert names a later tip: revoked B is never adopted as superseded', () => {
    const revokedB = (r, s) => !(r === ref && s === 'b1');
    const laterTip = { ...plan, alerts: [holding('c1')] };
    expect(matchReadyCandidate(args({ plan: laterTip, auditedTip: revokedB })))
      .toMatchObject({ adopt: null, reason: 'ready-audit-revoked', omitted: [ref] });
    const fallback = candidate([{ ref, sha: 'b1' }], { kind: 'fallback', forInputsKey: 'K2', dropRefs: [] });
    expect(matchReadyCandidate(args({ ready: fallback, plan: laterTip, auditedTip: revokedB })).reason).toBe('ready-audit-revoked');
    expect(matchReadyCandidate(args({ plan: laterTip, auditedTip: () => true })).match).toBe('superseded'); // evidence intact
  });

  it('an unreadable gate (no evidence for any tip) refuses a moving tip; a tip carried by the running head or main is exempt', () => {
    const none = () => false;
    expect(matchReadyCandidate(args({ plan: cleared, auditedTip: none })).reason).toBe('ready-audit-revoked');
    expect(matchReadyCandidate(args({ plan: cleared, auditedTip: none, carries: (sha, build) => sha === 'b1' && build === 'H' })).match).toBe('superseded');
    expect(matchReadyCandidate(args({ plan: cleared, auditedTip: none, carries: (sha, build) => sha === 'b1' && build === 'M2' })).match).toBe('superseded');
    const auditedPin = 'b'.repeat(40);
    // pinnedFrom never exempts, audited or not: the applied sha is judged on its own evidence
    expect(matchReadyCandidate(args({ ready: candidate([{ ref, sha: 'a1', pinnedFrom: auditedPin }]), plan: cleared,
      auditedTip: (_ref, sha) => sha === auditedPin })).reason).toBe('ready-audit-revoked');
    expect(matchReadyCandidate(args({ ready: candidate([{ ref, sha: 'a1', pinnedFrom: 'b1' }]), plan: cleared, auditedTip: none })).reason).toBe('ready-audit-revoked');
    expect(matchReadyCandidate(args({ plan: cleared, auditedTip: null })).match).toBe('superseded'); // follow mode: no gate
  });

  it('mirrors the plan\'s exemptions, so a record the live plan would mint is not discarded: no adopted history, or a tip main already has', () => {
    const none = () => false;
    expect(matchReadyCandidate(args({ plan: { ...cleared, auditAdopted: [] }, auditedTip: none })).match).toBe('superseded');
    expect(matchReadyCandidate(args({ plan: { ...cleared, auditAdopted: [ref] }, auditedTip: none })).reason).toBe('ready-audit-revoked');
    expect(matchReadyCandidate(args({ plan: cleared, auditedTip: none, tipInMain: (sha) => sha === 'b1' })).match).toBe('superseded');
  });

  it('direct smoke path: finalizeRebuild refuses a plan whose applied tip was revoked during the smoke, and leaves HEAD alone', async () => {
    const f = await fixture();
    f.save(record(f.a), record(f.b));
    const built = await f.plan(); // B audited at plan time, so the smoke starts
    expect(built.auditAdopted).toContain(ref);
    f.save(record(f.a), record(f.b), { ...record(f.b), tests: 'red' }); // revoked while the smoke ran
    gitOk(f.root, ['checkout', '-q', '--detach', f.base]); // the running head carries neither B nor main
    const run = (args, opts) => spawnSync('git', args, { ...opts, encoding: 'utf8' });
    const done = await finalizeRebuild({
      root: f.root, env: { ...process.env, ...f.env }, log: { error() {} }, run, now: () => Date.now(),
      lease: { token: 'direct' }, prevHead: f.base, plan: built, auditedTip: makeAuditedTipGate(f.env),
    });
    expect(done).toMatchObject({ moved: false, reason: 'ready-audit-revoked' });
    expect(gitOk(f.root, ['rev-parse', 'HEAD'])).toBe(f.base);
  });

  it('real plan + real gate: A adopted on M1, main advances to M2, B passes ready, red record for B, alert names C — B is not adopted', async () => {
    const f = await fixture();
    gitOk(f.root, ['checkout', '-q', '--detach', f.base]);
    write(f.root, 'main2.txt', 'main advances independently');
    gitOk(f.root, ['add', '-A']);
    gitOk(f.root, ['commit', '-q', '-m', 'M2']);
    const main2 = gitOk(f.root, ['rev-parse', 'HEAD']);
    gitOk(f.root, ['update-ref', 'refs/remotes/origin/main', main2]);
    gitOk(f.root, ['checkout', '-q', '--detach', f.b]);
    f.save(record(f.a), record(f.b));
    const built = await f.plan(); // B audited: the build applies B
    expect(f.adopted.mainSha).toBe(f.base);
    expect(built.mainSha).toBe(main2);
    expect(built.applied.find(a => a.ref === ref)).toEqual({ ref, pr: 42, sha: f.b });
    f.save(record(f.a), record(f.b), { ...record(f.b), tests: 'red' }); // revoked for B
    write(f.root, 'moving.txt', 'clean unaudited C'); gitOk(f.root, ['add', '-A']); gitOk(f.root, ['commit', '-q', '-m', 'C']);
    const c = gitOk(f.root, ['rev-parse', 'HEAD']);
    gitOk(f.root, ['update-ref', `refs/remotes/origin/${ref}`, c]); // fast-forward B -> C
    const live = await f.plan();
    expect(live.alerts.filter(a => a.kind === 'overlay-unaudited-tip').map(a => a.detail.newTip)).toEqual([c]); // names C, not B
    const head = f.adopted.finalSha;
    const ready = candidate(built.applied, {
      tree: gitOk(f.root, ['rev-parse', `${built.finalSha}^{tree}`]),
      prevHead: head, adopt: { finalSha: built.finalSha, inputsKey: built.inputsKey, mainSha: built.mainSha, applied: built.applied },
    });
    const carries = (sha, build) => spawnSync('git', ['merge-base', '--is-ancestor', sha, build], { cwd: f.root }).status === 0;
    const git = makeGit({ cwd: f.root, env: process.env, run: (argv, opts) => spawnSync('git', argv, { ...opts, encoding: 'utf8' }) });
    const verifyBuilt = (adopt) => readyBuildVerified({ git, adopt, mainTip: main2, prevHead: head });
    expect(verifyBuilt(ready.adopt)).toBe(true); // provenance alone still passes after the fast-forward
    const matching = args({
      ready, plan: live, prevHead: head, verifyBuilt,
      treeOf: (sha) => gitOk(f.root, ['rev-parse', `${sha}^{tree}`]),
      auditedTip: makeAuditedTipGate(f.env), carries, liveApplied: f.adopted.applied,
    });
    expect(matchReadyCandidate({ ...matching, auditedTip: null }).match).toBe('superseded');
    const m = matchReadyCandidate(matching);
    expect(m).toMatchObject({ adopt: null, reason: 'ready-audit-revoked', omitted: [ref] });
  });
});

describe('unaudited-tip wiring', () => {
  const sourceOf = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
  /** Text of every `planRebuild({ … })` call (brace-balanced), definitions excluded. */
  const planCalls = (src) => {
    const out = [];
    for (let at = src.indexOf('planRebuild({'); at !== -1; at = src.indexOf('planRebuild({', at + 1)) {
      if (/function\s+$/.test(src.slice(Math.max(0, at - 12), at))) continue;
      let depth = 0; let end = at + 'planRebuild('.length;
      for (; end < src.length; end++) {
        if (src[end] === '{') depth++;
        else if (src[end] === '}' && --depth === 0) break;
      }
      out.push(src.slice(at, end + 1));
    }
    return out;
  };
  it.each([
    ['prepare.mjs', 1], ['preview.mjs', 3], ['smoke.mjs', 2], ['plan.mjs', 2],
  ])('every planRebuild call in %s passes auditedTip (%i calls)', (file, count) => {
    const calls = planCalls(sourceOf(`../daemon-rebuild/${file}`));
    expect(calls).toHaveLength(count);
    for (const call of calls) expect(call).toMatch(/\bauditedTip\b/);
    if (file !== 'plan.mjs') for (const call of calls) expect(call).toContain('auditedTip: makeAuditedTipGate(env)');
  });

  it('prepare.mjs judges a pending ready record against the live plan (whose audit holds it re-derives from current evidence)', () => {
    const src = sourceOf('../daemon-rebuild/prepare.mjs');
    const at = src.indexOf('matchReadyCandidate({');
    expect(at).toBeGreaterThan(-1);
    expect(src.slice(at, src.indexOf('forcedWatch:', at))).toMatch(/\bplan,/);
  });

  it('smoke.mjs hands finalizeRebuild a fresh audit gate (evidence revoked during the smoke is re-judged at adoption)', () => {
    const src = sourceOf('../daemon-rebuild/smoke.mjs');
    const at = src.indexOf('finalizeRebuild({');
    expect(src.slice(at, src.indexOf('finalizeLockOpts', at))).toContain('auditedTip: makeAuditedTipGate(env)');
  });

  it('prepare.mjs hands the matcher a fresh audit gate, so a record\'s own tips are re-judged at adoption time', () => {
    const src = sourceOf('../daemon-rebuild/prepare.mjs');
    const at = src.indexOf('matchReadyCandidate({');
    expect(src.slice(at, src.indexOf('forcedWatch:', at))).toContain('auditedTip: makeAuditedTipGate(env)');
  });

  it('prepareRebuild with explicit audited-only env keeps the adopted head, logs overlay-unaudited-tip once, then advances on a record', async () => {
    const base = mktemp('we-unaudited-prep-');
    const origin = join(base, 'origin.git');
    const clone = join(base, 'clone');
    gitOk(base, ['init', '--bare', '-q', origin]);
    mkdirSync(clone);
    gitOk(clone, ['init', '-q', '-b', 'main']);
    write(clone, 'README.md', 'init\n');
    gitOk(clone, ['add', '-A']);
    gitOk(clone, ['commit', '-q', '-m', 'init']);
    gitOk(clone, ['remote', 'add', 'origin', origin]);
    gitOk(clone, ['push', '-q', '-u', 'origin', 'main']);
    const author = join(base, 'author');
    gitOk(base, ['clone', '-q', origin, author]);
    const init = gitOk(clone, ['rev-parse', 'HEAD']);
    const push = (content) => {
      gitOk(author, ['fetch', '-q', 'origin']);
      gitOk(author, ['checkout', '-q', '-B', ref, content === 'A' ? init : `origin/${ref}`]);
      write(author, 'moving.txt', `${content}\n`);
      if (content === 'B') write(author, 'other.txt', 'B\n'); // adds a file main later changes: B (not A) then conflicts
      gitOk(author, ['add', '-A']);
      gitOk(author, ['commit', '-q', '-m', content]);
      gitOk(author, ['push', '-q', 'origin', `+HEAD:refs/heads/${ref}`]);
      return gitOk(author, ['rev-parse', 'HEAD']);
    };
    const e = evidence();
    const env = {
      ...process.env, ...e.env,
      WE_DAEMON_STATE_DIR: mktemp('we-unaudited-prep-state-'),
      WE_DAEMON_CLONE_LOCK_ROOT: mktemp('we-unaudited-prep-lock-'),
      WE_DAEMON_OVERLAY_DIR: mktemp('we-unaudited-prep-overlay-'),
    };
    addOverlay(clone, { ref, pr: 42 }, { env });
    const logs = [];
    const smoke = vi.fn(async () => ({ verdict: 'pass', attempts: 1, smoke: { results: [{ name: 'reconcile-dry-run', ok: true, ms: 10 }] } }));
    const tick = () => rebuildClone({ root: clone, env, runSmoke: smoke, prState: async () => 'OPEN', log: { error: (m) => logs.push(m) } });
    const a = push('A');
    e.save(record(a));
    expect(await tick()).toMatchObject({ adopted: true });
    const tree = (sha, name) => gitOk(clone, ['show', `${sha}:${name}`]).trim();
    expect(tree('HEAD', 'moving.txt')).toBe('A');

    const b = push('B'); // a fixer's new tip with no fix-ready record
    for (let i = 0; i < 3; i++) {
      await tick();
      expect(tree('HEAD', 'moving.txt')).toBe('A');
    }
    expect(logs.filter(m => m.startsWith('daemon-rebuild: overlay-unaudited-tip '))).toHaveLength(1);
    expect(logs.filter(m => m.startsWith('daemon-rebuild: overlay-pinned '))).toHaveLength(0);

    // Its record lands, but B now conflicts with main: the pin notice for the SAME tip must still be logged once.
    gitOk(author, ['checkout', '-q', 'main']);
    gitOk(author, ['pull', '-q', 'origin', 'main']);
    write(author, 'other.txt', 'main\n');
    gitOk(author, ['add', '-A']);
    gitOk(author, ['commit', '-q', '-m', 'main other']);
    gitOk(author, ['push', '-q', 'origin', 'main']);
    e.save(record(a), record(b));
    for (let i = 0; i < 2; i++) {
      await tick();
      expect(tree('HEAD', 'moving.txt')).toBe('A');
    }
    expect(logs.filter(m => m.startsWith('daemon-rebuild: overlay-pinned '))).toHaveLength(1);
    expect(logs.filter(m => m.startsWith('daemon-rebuild: overlay-unaudited-tip '))).toHaveLength(1);
  }, 60_000);
});

describe('unaudited-tip evidence and policy', () => {
  it('defaults and invalid values are audited-only; resolves platform/tool/env cascade', () => {
    const f = evidence();
    const settingsPath = join(f.dir, 'settings.json');
    const env = { WE_PLATFORM_PREFERENCES_FILE: f.env.WE_PLATFORM_PREFERENCES_FILE };
    const resolve = (e = env) => resolveOverlayFollowTip(e, { settingsPath });
    expect(resolve()).toBe('audited-only');
    writeFileSync(settingsPath, JSON.stringify({ overlay: { followTip: 'follow' } }));
    expect(resolve()).toBe('follow');
    writeFileSync(settingsPath, JSON.stringify({ overlay: { followTip: 'audited-only' } }));
    expect(resolve()).toBe('audited-only');
    expect(resolve({ ...env, WE_DAEMON_OVERLAY_FOLLOW_TIP: 'follow' })).toBe('audited-only'); // OVERLAY-SHA-PIN: env may only tighten
    expect(resolve({ ...env, WE_DAEMON_OVERLAY_FOLLOW_TIP: 'invalid' })).toBe('audited-only');
  });
  it('parses JSONL past bad lines, matches exact ref and case-insensitive sha/audit', () => {
    const f = evidence();
    writeFileSync(f.path, 'bad JSON\nnull\n{}\n' + JSON.stringify(record('ABC', { audit: 'not weakened' })));
    const gate = makeAuditedTipGate(f.env);
    expect(gate(ref, 'abc')).toBe(true);
    expect(gate('LANE/moving', 'abc')).toBe(false);
    expect(gate(ref, 'abd')).toBe(false);
    expect(gate(ref, undefined)).toBe(false);
  });
  it.each([
    { tests: 'red' }, { tests: null }, { audit: null }, { audit: 'NOT WEAKENED extra' },
    { audit: 'WEAKENED' }, { audit: 'WEAKENED', auditRuling: '' },
    { audit: 'WEAKENED', auditRuling: '  ' }, { audit: 'WEAKENED', auditRuling: true },
  ])('rejects incomplete or failing evidence %j', (extra) => {
    const f = evidence();
    f.save(record('abc', extra));
    expect(makeAuditedTipGate(f.env)(ref, 'abc')).toBe(false);
  });
  describe('WEAKENED evidence is judged by the canonical readyEvidence allowlist', () => {
    const sha = 'b'.repeat(40);
    const weakened = (extra = {}) => record(sha, { audit: 'WEAKENED', auditRuling: 'R907', auditDisclosed: ['finding'], ...extra });
    const withAllowlist = (f, entries) => {
      const platform = join(f.dir, 'platform.json');
      writeFileSync(platform, JSON.stringify({ prototypeLoad: { ruledWeakened: entries } }));
      return { ...f.env, WE_PLATFORM_PREFERENCES_FILE: platform };
    };
    const entry = (extra = {}) => ({ ref, sha, ruling: 'R907', findings: ['finding'], ...extra });
    it('authorizes exact ops-store evidence and refuses an unreadable store', () => {
      const f = evidence();
      f.save(weakened());
      const path = storePath(f.env);
      appendEntry({ ...entry(), actor: 'operator', quote: 'approved' }, { path });
      expect(makeAuditedTipGate(f.env)(ref, sha)).toBe(true);
      expect(makeAuditedTipGate(f.env)(ref, 'c'.repeat(40))).toBe(false);
      rmSync(path);
      mkdirSync(path);
      expect(makeAuditedTipGate(f.env)(ref, sha)).toBe(false);
      expect(makeAuditedTipGate(withAllowlist(f, [entry()]))(ref, sha)).toBe(true);
    });
    it('refuses an ops waiver revoked by a later WITHDRAWN request', () => {
      const f = evidence();
      f.save(weakened());
      appendEntry({ ...entry(), actor: 'operator', quote: 'approved' }, {
        path: storePath(f.env), now: () => '2026-11-17T12:00:00Z',
      });
      expect(makeAuditedTipGate(f.env)(ref, sha)).toBe(true);
      write(f.dir, 'workspace/.operations/handoff/waiver-requests.jsonl', JSON.stringify({
        ref: `${ref} (withdrawn)`, sha: sha.toUpperCase(), ruling: 'WITHDRAWN', at: '2026-11-18T12:00:00Z',
      }) + '\n');
      expect(makeAuditedTipGate(f.env)(ref, sha)).toBe(false);
      expect(makeAuditedTipGate(withAllowlist(f, [entry()]))(ref, sha)).toBe(false);
    });
    it('a self-declared ruling and disclosure with no operator allowlist entry stays held', () => {
      const f = evidence();
      f.save(weakened());
      expect(makeAuditedTipGate(f.env)(ref, sha)).toBe(false);
    });
    it.each([
      ['malformed ruling', { auditRuling: 'operator accepted' }, entry()],
      ['no disclosure', { auditDisclosed: undefined }, entry()],
      ['allowlist for another sha', {}, entry({ sha: 'c'.repeat(40) })],
      ['allowlist for another ref', {}, entry({ ref: 'lane/other' })],
      ['allowlist for another ruling', {}, entry({ ruling: 'R908' })],
      ['allowlist with different findings', {}, entry({ findings: ['other'] })],
    ])('%s stays held', (_name, extra, bound) => {
      const f = evidence();
      f.save(weakened(extra));
      expect(makeAuditedTipGate(withAllowlist(f, [bound]))(ref, sha)).toBe(false);
    });
    it('an allowlist entry binding exact ref, sha, ruling and findings authorizes it', () => {
      const f = evidence();
      f.save(weakened());
      expect(makeAuditedTipGate(withAllowlist(f, [entry()]))(ref, sha)).toBe(true);
    });
  });
  it('a later red record for the same sha revokes earlier green evidence', () => {
    const f = evidence();
    f.save(record('abc'), record('abc', { tests: 'red' }));
    expect(makeAuditedTipGate(f.env)(ref, 'abc')).toBe(false);
  });
  it('reads lazily once and fails closed on unreadable files', () => {
    const f = evidence();
    const gate = makeAuditedTipGate(f.env);
    f.save(record('abc'));
    expect(gate(ref, 'abc')).toBe(true);
    f.save(record('def'));
    expect(gate(ref, 'def')).toBe(false);
    installReadyEvidenceFixture(f.dir);
    const closed = makeAuditedTipGate(f.env);
    expect(closed(ref, 'abc')).toBe(false);
    installReadyEvidenceFixture(join(f.dir, 'missing'));
    expect(makeAuditedTipGate(f.env)(ref, 'abc')).toBe(false);
  });
});


it.each(['early', 'recovery', 'tick-start'])('%s refuses malformed pins and defers readable pins to locked adoption proof', async launchedBy => {
  const f = await fixture();
  f.env.WE_DAEMON_REBUILD_STRICT_EVIDENCE = '1';
  f.env.WE_DAEMON_STATE_DIR = join(f.dir, 'state');
  f.env.WE_DAEMON_OVERLAY_DIR = join(f.dir, 'overlays');
  addOverlay(f.root, { ref, pr: 42 }, { env: f.env });
  gitOk(f.root, ['reset', '--hard', f.adopted.finalSha]);
  const main = gitOk(f.root, ['commit-tree', `${f.base}^{tree}`, '-p', f.base, '-m', 'advance main']);
  gitOk(f.root, ['update-ref', 'refs/remotes/origin/main', main]);
  const plan = await f.plan();
  const ready = { prevHead: f.adopted.finalSha, tree: gitOk(f.root, ['rev-parse', `${plan.finalSha}^{tree}`]),
    passedAt: new Date().toISOString(), kind: 'candidate', forced: false, adopt: plan };
  const check = () => rebuildClone({ root: f.root, env: f.env, launchedBy, readyOnly: true, asJob: false,
    versions: null, log: { error() {} } });
  for (const [sha, pinnedFrom, pr] of [[f.b, 'arbitrary', 42], [f.b, 'x'.repeat(1024), 42], [f.b, f.b, 42], [f.b, f.a, 42],
    [f.a, 'f'.repeat(40), 42], [f.a, f.b, 99]]) {
    writeReadyCandidate(f.root, { ...ready, adopt: { ...plan, applied: [{ ref, pr, sha, pinnedFrom }] } }, f.env);
    const malformed = !/^[a-f0-9]{40}$/.test(pinnedFrom) || sha === pinnedFrom;
    const prove = () => assertReadyCandidatePins(f.root, readReadyCandidateStrict(f.root, f.env), f.env);
    expect(prove).toThrow(); // readable does not mean adoptable
    if (malformed) expect(() => readReadyCandidateStrict(f.root, f.env)).toThrow();
    else expect(readReadyCandidateStrict(f.root, f.env).adopt.applied[0]).toEqual({ ref, pr, sha, pinnedFrom });
    expect((await check()).reason).toBe(malformed ? 'state-unreadable' : 'ready-pending');
    const adopt = vi.fn(async () => ({ reason: 'ready-pending' })), reattach = vi.fn();
    const store = createJobStore(join(f.dir, 'jobs'));
    expect((await rebuildCloneAsJob({ root: f.root, env: f.env, launchedBy, store, adopt, reattach,
      log: { error() {} } })).reason).toBe(malformed ? 'state-unreadable' : 'ready-pending');
    if (malformed) {
      expect(adopt).not.toHaveBeenCalled();
      expect(reattach).not.toHaveBeenCalled();
    } else expect(adopt).toHaveBeenCalledOnce();
    expect(store.list().records).toEqual([]);
    expect(readReadyCandidate(f.root, f.env).adopt.applied[0].pinnedFrom).toBe(pinnedFrom);
  }
  // Legacy pin provenance is accepted only with current audit membership as well as history proof.
  f.save(record(f.a), record(f.b));
  writeReadyCandidate(f.root, ready, f.env);
  expect(readReadyCandidateStrict(f.root, f.env).adopt.applied).toEqual([{ ref, pr: 42, sha: f.a, pinnedFrom: f.b }]);
  expect((await check()).reason).toBe('ready-pending');
  // An oversized/truncated history is incomplete proof; preserve evidence for operator repair.
  expect(() => assertReadyCandidatePins(f.root, ready, f.env, readFileSync, { run: (args, opts) => args[0] === 'log'
    ? { status: null, error: Object.assign(new Error('history exceeds maxBuffer'), { code: 'ENOBUFS' }) }
    : spawnSync('git', args, opts) })).toThrow('Unreadable ready pin history');
  const args = { ready, plan, prevHead: ready.prevHead, treeOf: () => ready.tree, stillWanted: () => true,
    verifyBuilt: () => true, auditedTip: makeAuditedTipGate(f.env), nowMs: Date.now(), maxAgeMs: 60000 };
  expect(matchReadyCandidate(args).adopt).toBeTruthy();
  expect(matchReadyCandidate({ ...args, ready: { ...ready, adopt: { ...plan, applied: [{ ref, sha: f.b }] } } }).reason)
    .toBe('ready-audit-revoked');
}, 180_000); // six real rebuild checks over real git fixtures: far slower than the default under host load

describe('RS-HP-3: rollback skips the revoked-evidence check only for the recorded last-good', () => {
  const finalizeWith = async (lastGoodHead, token = 'force-adopt-rollback') => {
    const f = await fixture();
    f.save(record(f.a), record(f.b));
    const built = await f.plan();
    f.save(record(f.a), record(f.b), { ...record(f.b), tests: 'red' }); // revoked while the smoke ran
    gitOk(f.root, ['checkout', '-q', '--detach', f.base]);
    const env = { ...process.env, ...f.env, WE_DAEMON_STATE_DIR: join(f.dir, 'state') };
    if (lastGoodHead !== null) {
      mkdirSync(join(f.dir, 'state'), { recursive: true });
      writeFileSync(watchPath(f.root, env), JSON.stringify({ daemon: 'd', sha: f.base, lastGood: { head: lastGoodHead === 'target' ? built.finalSha : f.base }, ticksLeft: 3, bad: 0 }));
    }
    const run = (args, opts) => spawnSync('git', args, { ...opts, encoding: 'utf8' });
    const done = await finalizeRebuild({
      root: f.root, env, log: { error() {} }, run, now: () => Date.now(),
      lease: { token }, prevHead: f.base, plan: built, auditedTip: makeAuditedTipGate(f.env),
    });
    return Object.assign(done, { headNow: gitOk(f.root, ['rev-parse', 'HEAD']), base: f.base, target: built.finalSha });
  };
  it('the token with a non-last-good target is refused', async () => {
    expect(await finalizeWith('other')).toMatchObject({ moved: false, reason: 'ready-audit-revoked' });
  });
  it('the token with no recorded last-good is refused', async () => {
    expect(await finalizeWith(null)).toMatchObject({ moved: false, reason: 'ready-audit-revoked' });
  });
  it('an ordinary lease cannot exempt the recorded last-good from revoked audit evidence', async () => {
    const done = await finalizeWith('target', 'direct');
    expect(done).toMatchObject({ moved: false, reason: 'ready-audit-revoked' });
    expect(done.headNow).toBe(done.base);
  });
  it('the recorded last-good target is allowed even with a revoked audit', async () => {
    const done = await finalizeWith('target');
    expect(done).toMatchObject({ moved: true, adopted: true });
    expect(done.reason).not.toBe('ready-audit-revoked');
    expect(done.headNow).toBe(done.target); // HEAD really moved to the recorded last-good
    expect(done.headNow).not.toBe(done.base);
  });

  it.each([false, true])('rebuildClone force-watch callback rechecks revoked evidence when last-good changes: %s', async (changeLastGood) => {
    const f = await fixture();
    f.save(record(f.a), record(f.b));
    const built = await f.plan();
    f.save(record(f.a), { ...record(f.b), tests: 'red' });
    gitOk(f.root, ['checkout', '-q', '--detach', f.base]);
    const env = { ...process.env, ...f.env, WE_DAEMON_STATE_DIR: join(f.dir, 'state'),
      WE_DAEMON_CLONE_LOCK_ROOT: join(f.dir, 'locks'), WE_DAEMON_OVERLAY_DIR: join(f.dir, 'overlays'),
      WE_FORCE_ADOPT_HANDOFF: join(f.dir, 'handoff.md'), WE_FORCE_ADOPT_CORONER: join(f.dir, 'coroner.jsonl'),
      WE_DAEMON_EVENTS: join(f.dir, 'events.jsonl') };
    mkdirSync(env.WE_DAEMON_STATE_DIR);
    const path = watchPath(f.root, env);
    writeFileSync(path, JSON.stringify({ daemon: 'd', sha: f.base, ruling: 'R508',
      startedAt: new Date().toISOString(), adoptedSeen: true, ticksLeft: 3, bad: 0,
      lastGood: { head: built.finalSha, inputsKey: built.inputsKey, mainSha: built.mainSha, applied: built.applied } }));
    let callbackReached = false;
    const run = (args, opts) => {
      if (!callbackReached && args[0] === 'rev-parse' && args.includes('HEAD')) {
        const watch = JSON.parse(readFileSync(path, 'utf8'));
        if (watch.rollbackPending) {
          callbackReached = true;
          // The callback has captured its target, but finalization must re-read the watch under the lock.
          if (changeLastGood) writeFileSync(path, JSON.stringify({ ...watch, lastGood: { ...watch.lastGood, head: f.a } }));
        }
      }
      return spawnSync('git', args, { ...opts, encoding: 'utf8' });
    };
    const emitEvent = vi.fn();
    await rebuildClone({ root: f.root, env, run, asJob: false, log: { error() {} }, emitEvent,
      forceWatchProbe: async () => ({ healthy: false }), lockOpts: { waitMs: 2000, pollMs: 20 } });
    expect(callbackReached).toBe(true);
    expect(gitOk(f.root, ['rev-parse', 'HEAD'])).toBe(changeLastGood ? f.base : built.finalSha);
    expect(emitEvent.mock.calls.map(([event]) => event.kind))
      .toContain(changeLastGood ? 'force-adopt-rollback-failed' : 'force-adopt-rolled-back');
  });
});


describe('OVERLAY-SHA-PIN — the environment cannot loosen the audited-tip gate', () => {
  let f;
  const noTool = () => ({ settingsPath: join(f.dir, 'no-tool.json') });
  beforeEach(() => { f = evidence(); });

  it('env follow is refused over audited-only; a trusted prefs file loosens; env may tighten; equal follow is allowed', () => {
    const base = { WE_PLATFORM_PREFERENCES_FILE: f.env.WE_PLATFORM_PREFERENCES_FILE };
    expect(resolveOverlayFollowTip({ ...base, WE_DAEMON_OVERLAY_FOLLOW_TIP: 'follow' }, noTool())).toBe('audited-only');
    const off = withOverlayAuditOff(base, { dir: f.dir });
    expect(off.WE_DAEMON_OVERLAY_FOLLOW_TIP).toBeUndefined();
    expect(resolveOverlayFollowTip(off, noTool())).toBe('follow');
    expect(resolveOverlayFollowTip({ ...off, WE_DAEMON_OVERLAY_FOLLOW_TIP: 'audited-only' }, noTool())).toBe('audited-only');
    expect(resolveOverlayFollowTip({ ...off, WE_DAEMON_OVERLAY_FOLLOW_TIP: 'follow' }, noTool())).toBe('follow');
  });

  it('a rebuild plan asked to follow by env alone keeps adopted A and excludes unaudited B', () => {
    // Native ESM lets the child inject built-in reads even for dependencies loaded outside Vitest's transform.
    const moduleUrl = rel => pathToFileURL(join(__dirname, rel)).href;
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import fs from 'node:fs';
      import os from 'node:os';
      import { syncBuiltinESMExports } from 'node:module';
      import { join } from 'node:path';
      import { fileURLToPath } from 'node:url';
      import { spawnSync } from 'node:child_process';
      import { makeGit } from ${JSON.stringify(moduleUrl('../daemon-rebuild/shared.mjs'))};
      import { planRebuild } from ${JSON.stringify(moduleUrl('../daemon-rebuild/plan.mjs'))};
      import { makeAuditedTipGate } from ${JSON.stringify(moduleUrl('../daemon-rebuild/audited-tip.mjs'))};
      const dir = process.cwd(), root = join(dir, 'repo'), ref = process.argv[1];
      os.userInfo = () => ({ homedir: dir });
      fs.mkdirSync(root);
      const read = fs.readFileSync.bind(fs), unexpected = [];
      const tools = new Set(${JSON.stringify([join(__dirname, '../daemon-rebuild-settings.json'), join(__dirname, '../../settings/prototype-load.json')])});
      const platformPaths = new Set(${JSON.stringify([...LEGACY_PLATFORM_PREFERENCES_PATHS, PLATFORM_PREFERENCES_PATH])});
      fs.readFileSync = (path, ...args) => {
        const name = typeof path === 'string' ? path : fileURLToPath(path);
        if (name.endsWith('/settings/prototype-load.json')) return JSON.stringify({ readyRecordPath: process.env.WE_FIX_READY_PATH });
        if (tools.has(name) || platformPaths.has(name)) return '{}';
        if (name.startsWith(dir + '/')) return read(path, ...args);
        unexpected.push(name);
        throw new Error('OVERLAY-SHA-PIN: read outside fixture');
      };
      syncBuiltinESMExports();
      Date.now = () => 1000;
      const git = makeGit({ cwd: root, env: process.env, timeoutMs: 20_000,
        run: (args, opts) => spawnSync('git', args, { ...opts, encoding: 'utf8', maxBuffer: 65536 }) });
      const checkedGit = args => {
        const result = git(args);
        if (result.status !== 0) throw new Error('fixture git ' + args[0] + ': ' + result.stderr);
        return result.stdout.trim();
      };
      checkedGit(['init', '-q', '-b', 'main']);
      const commit = content => {
        fs.writeFileSync(join(root, 'moving.txt'), content);
        checkedGit(['add', '-A']); checkedGit(['commit', '-qm', content]);
        return checkedGit(['rev-parse', 'HEAD']);
      };
      const base = commit('base'), a = commit('audited A');
      checkedGit(['update-ref', 'refs/remotes/origin/main', base]);
      checkedGit(['update-ref', 'refs/remotes/origin/' + ref, a]);
      fs.writeFileSync(process.env.WE_FIX_READY_PATH, JSON.stringify({ ref, sha: a, tests: 'green', audit: 'NOT WEAKENED' }));
      const args = { git, mainRef: 'origin/main', overlays: [{ ref, pr: 42 }], edgeResolve: false };
      const auditedEnv = { ...process.env, WE_DAEMON_OVERLAY_FOLLOW_TIP: 'audited-only' };
      const adopted = await planRebuild({ ...args, headSha: base, auditedTip: makeAuditedTipGate(auditedEnv) });
      if (!adopted.ok) throw new Error('fixture adoption failed: ' + JSON.stringify(adopted));
      const b = commit('clean unaudited B');
      checkedGit(['update-ref', 'refs/remotes/origin/' + ref, b]);
      const gate = makeAuditedTipGate(process.env);
      const allowsB = gate === null ? true : gate(ref, b);
      const plan = await planRebuild({ ...args, headSha: adopted.finalSha, auditedTip: gate });
      process.stdout.write(JSON.stringify({ gateType: typeof gate, allowsB, plan, a, b, unexpected }));
    `, ref], { cwd: f.dir, env: { PATH: process.env.PATH, HOME: f.dir, XDG_CONFIG_HOME: f.dir,
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_DATE: '2000-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2000-01-01T00:00:00Z',
      ...f.env, WE_DAEMON_OVERLAY_FOLLOW_TIP: 'follow' }, encoding: 'utf8', timeout: 30_000, maxBuffer: 65536 });
    expect(child.error).toBeUndefined();
    expect(child.status, child.stderr).toBe(0);
    const { gateType, allowsB, plan, a, b, unexpected } = JSON.parse(child.stdout);
    expect(unexpected).toEqual([]);
    expect(gateType).toBe('function');
    expect(allowsB).toBe(false);
    expect(plan.ok).toBe(true);
    expect(plan.applied).toEqual([{ ref, pr: 42, sha: a, pinnedFrom: b }]);
    expect(plan.alerts.some(alert => alert.kind === 'overlay-unaudited-tip')).toBe(true);
    expect(child.stderr).toContain('refused env.followTip="follow"');
  });

  it('the helper merges nested leaves without mutating input or reading home; a child injects the same trusted file', () => {
    const home = join(f.dir, 'home');
    mkdirSync(join(home, '.claude'), { recursive: true });
    writeFileSync(join(home, '.claude', 'platform-preferences.json'), JSON.stringify({ overlay: { followTip: 'audited-only' }, sentinel: 'HOME-READ' }));
    writeFileSync(f.env.WE_PLATFORM_PREFERENCES_FILE, JSON.stringify({ overlay: { stackMode: 'tops' }, build: { finalGate: 'related', nested: { keep: 1 } } }));
    const input = { ...f.env, HOME: home, WE_DAEMON_OVERLAY_FOLLOW_TIP: 'audited-only' };
    const frozen = JSON.stringify(input);
    const off = withOverlayAuditOff(input, { dir: f.dir });
    expect(JSON.stringify(input)).toBe(frozen);
    expect(off).not.toBe(input);
    expect(off.WE_DAEMON_OVERLAY_FOLLOW_TIP).toBeUndefined();
    expect(JSON.parse(readFileSync(off.WE_PLATFORM_PREFERENCES_FILE, 'utf8'))).toEqual({
      overlay: { stackMode: 'tops', followTip: 'follow' }, build: { finalGate: 'related', nested: { keep: 1 } },
    });
    const repoRoot = join(f.dir, 'repo-settings');
    mkdirSync(repoRoot);
    const legacy = join(repoRoot, 'legacy.json'), current = join(repoRoot, 'current.json');
    writeFileSync(legacy, JSON.stringify({ build: { priority: 1, nested: { keep: 1, replace: 1 } } }));
    writeFileSync(current, JSON.stringify({ build: { finalGate: 'related', nested: { replace: 2 } } }));
    const paths = new Map([...LEGACY_PLATFORM_PREFERENCES_PATHS.map(path => [path, legacy]), [PLATFORM_PREFERENCES_PATH, current]]);
    const reads = [];
    const readFile = (path, encoding) => {
      reads.push(path);
      if (!paths.has(path)) throw new Error('OVERLAY-SHA-PIN: unexpected base path');
      return readFileSync(paths.get(path), encoding);
    };
    const shipped = withShippedPrefs({ HOME: home, WE_DAEMON_OVERLAY_FOLLOW_TIP: 'follow' }, { dir: f.dir, readFile });
    expect(shipped.WE_DAEMON_OVERLAY_FOLLOW_TIP).toBeUndefined();
    expect(JSON.parse(readFileSync(shipped.WE_PLATFORM_PREFERENCES_FILE, 'utf8'))).toEqual({
      build: { priority: 1, finalGate: 'related', nested: { keep: 1, replace: 2 } },
    });
    const other = join(f.dir, 'other');
    mkdirSync(other);
    const noOwn = withOverlayAuditOff({ HOME: home }, { dir: other, readFile });
    expect(readFileSync(noOwn.WE_PLATFORM_PREFERENCES_FILE, 'utf8')).not.toContain('HOME-READ');
    expect(reads).toEqual([...paths.keys(), ...paths.keys()]);
    expect(() => withOverlayAuditOff({})).toThrow(/caller-owned/);
    expect(() => withShippedPrefs({})).toThrow(/caller-owned/);
    const child = spawnSync(process.execPath, ['--input-type=module', '-e',
      `import os from 'node:os'; import fs from 'node:fs'; import { join } from 'node:path';
       import { syncBuiltinESMExports } from 'node:module';
       const fixtureHome = ${JSON.stringify(home)};
       const read = fs.readFileSync.bind(fs);
       fs.readFileSync = (path, ...args) => {
         if (path === ${JSON.stringify(PLATFORM_PREFERENCES_PATH)}) return read(process.env.WE_PLATFORM_PREFERENCES_FILE, ...args);
         if (path === join(fixtureHome, '.claude', 'platform-preferences.json')) return '{}';
         return read(path, ...args);
       };
       os.userInfo = () => ({ homedir: fixtureHome }); syncBuiltinESMExports();
       const m = await import(${JSON.stringify(pathToFileURL(join(__dirname, '../daemon-overlays.mjs')).href)});
       process.stdout.write(m.resolveOverlayFollowTip(process.env, ${JSON.stringify(noTool())}));`],
      { cwd: f.dir, env: { PATH: process.env.PATH, HOME: home, WE_PLATFORM_PREFERENCES_FILE: off.WE_PLATFORM_PREFERENCES_FILE },
        encoding: 'utf8', timeout: 30_000, maxBuffer: 65536 });
    expect(child.error).toBeUndefined();
    expect(child.status, child.stderr).toBe(0);
    expect(child.stdout, child.stderr).toBe('follow');
  });

  it('trusted-file fixture reads stay separate across two environments, fail closed after deletion, and restore IO', () => {
    restoreReadyEvidenceFixtures();
    restoreOverlayPrefsReader();
    const originalRead = fs.readFileSync;
    const off = withOverlayAuditOff(f.env, { dir: f.dir });
    const shipped = withShippedPrefs({ ...f.env, WE_PLATFORM_PREFERENCES_FILE: '' }, { dir: f.dir });
    expect(resolveOverlayFollowTip(off, noTool())).toBe('follow');
    expect(resolveOverlayFollowTip(shipped, noTool())).toBe('audited-only');
    expect(resolveOverlayFollowTip(off, noTool())).toBe('follow');
    expect(resolveOverlayFollowTip({}, noTool())).toBe('audited-only');
    expect(resolveOverlayFollowTip({ WE_PLATFORM_PREFERENCES_FILE: f.env.WE_PLATFORM_PREFERENCES_FILE }, noTool())).toBe('audited-only');
    rmSync(off.WE_PLATFORM_PREFERENCES_FILE);
    expect(resolveOverlayFollowTip(off, noTool())).toBe('audited-only');
    restoreOverlayPrefsReader();
    expect(fs.readFileSync).toBe(originalRead);
  });

  it.each(['missing', 'malformed', 'non-object', 'unreadable'])('shipped prefs stay audited-only for a %s base, refusing env follow', failure => {
    const path = f.env.WE_PLATFORM_PREFERENCES_FILE;
    if (failure === 'missing') rmSync(path);
    if (failure === 'malformed') writeFileSync(path, '{broken');
    if (failure === 'non-object') writeFileSync(path, '[]');
    if (failure === 'unreadable') { rmSync(path); mkdirSync(path); }
    const shipped = withShippedPrefs({ WE_PLATFORM_PREFERENCES_FILE: path, WE_DAEMON_OVERLAY_FOLLOW_TIP: 'follow' }, { dir: f.dir });
    expect(JSON.parse(readFileSync(shipped.WE_PLATFORM_PREFERENCES_FILE, 'utf8'))).toEqual({});
    expect(shipped.WE_DAEMON_OVERLAY_FOLLOW_TIP).toBeUndefined();
    expect(resolveOverlayFollowTip({ ...shipped, WE_DAEMON_OVERLAY_FOLLOW_TIP: 'follow' }, noTool())).toBe('audited-only');
  });
});
