/**
 * @file Hermetic prototype admission proofs.
 * WHY (incident 2026-10-22): pin main preservation, ready evidence, adopt-before-remove, stale
 * replacement, and adoption refusal with injected doubles, plus real Git adoption probes.
 */
import { afterAll, beforeAll, describe, it, expect, vi } from 'vitest';
import nodeFs, { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import nodeUrl, { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { runInNewContext } from 'node:vm';
import { withBareOrigin } from './helpers/real-repo.mjs';
import { findingsHash } from '../ruled-weakened-store.mjs';
import { recordWaivers } from '../ruled-weakened-record.mjs';
import { createPrototypeLoader, defaultDeps } from '../prototype-load-io.mjs';
import { netDiffFingerprint } from '../../lib/net-diff-fingerprint.mjs';
import { resolveDaemonKey, changedPaths, comparePaths, nextMergeRef, prototypeLoadOperation, PROTOTYPE_LOAD_EFFECT } from '../prototype-load.mjs';
import { urgentSweep } from '../urgent-sweep.mjs';
import { urgentSignature } from '../urgent-verify-marker.mjs';
import shippedDaemonSettings from '../../settings/prototype-load.json';
const urgentKey = Buffer.alloc(32, 7);
import * as prototypeLoad from '../prototype-load.mjs';
import { QUESTION_HASH, findAudit, hasConflictingVerdict, main as auditMain } from '../codex-audit.mjs';
import { resolveOperation } from '../run.mjs';
import { createRegistry } from '../registry.mjs';
import { startRun, advance } from '../engine.mjs';
import { applyPendingEffects } from '../effect-executor.mjs';
import { createMemoryRunStore } from '../run-store.mjs';
import { parseOperationArgv, runOperationCli } from '../cli-adapter.mjs';
import { overlaySafetySettings } from '../../lib/daemon-load-overlay.mjs';
import { checkPendingAdoptions, readPendingAdoptions, recordPendingAdoption } from '../../lib/overlay-adoption.mjs';
// Exercise the real runner binding without spawning an auditor or writing audit records.
vi.mock('../codex-audit.mjs', async (importOriginal) => ({
  ...await importOriginal(), main: vi.fn(async () => 0),
}));
const SHA = 'a'.repeat(40), TREE = 'b'.repeat(40), MERGE = 'c'.repeat(40);
const BASE = { branch: 'lane/new', sha: SHA, daemon: 'control', waitAdoptionMs: 30 };
const settings = {
  daemons: { control: { label: 'com.we.control', clone: 'wev-control' }, review: { label: 'com.we.review-daemon' }, drain: { label: 'com.plateau.drain-daemon', clone: '.lanes/we-drain-daemon/code' } },
  workspaceRoot: '~/workspace', launchAgentsDir: '~/Library/LaunchAgents', recordPath: '~/records', readyRecordPath: '~/ready',
  loaderCli: 'scripts/daemon-overlay.mjs', adoption: { timeoutMs: 30, pollMs: 10 },
};
function fixture(options = {}) {
  const home = options.root ?? '/home/test';
  const candidateSha = options.sha || SHA;
  const calls = [], records = [], readyWrites = [], sleeps = [], reads = [], cloneRoots = [];
  let clock = 0;
  let remoteTip = candidateSha;
  // Being behind main does not imply a merge was published (urgent conflict loads keep the receipt SHA).
  let publishedSha = candidateSha;
  let tipReads = 0;
  let establishedAdvanced = false;
  const lateChanges = [];
  const registrations = new Map((options.list || []).map(ref => [ref, { ref }]));
  const establishedTips = new Map((options.list || []).filter(ref => ref !== BASE.branch)
    .map((ref, i) => [ref, 'd'.repeat(39) + i.toString(16)]));
  const establishedFetches = new Map();
  const admitted = [];
  const env = { HOME: home, USER: 'tester', PATH: '/bin', GH_TOKEN: 'secret', NODE_OPTIONS: 'unsafe', WE_ALLOW_NO_PR: '1', ...options.env };
  const ready = { ref: BASE.branch, sha: candidateSha, tests: 'green', audit: 'NOT WEAKENED' };
  const fs = {
    readFileSync(p) {
      reads.push(p);
      if (options.waiverRequests && p.endsWith('/handoff/waiver-requests.jsonl')) return nodeFs.readFileSync(options.waiverRequests, 'utf8');
      if (options.waiverStore && p.endsWith('/coordination/ruled-weakened.jsonl')) return nodeFs.readFileSync(options.waiverStore, 'utf8');
      if (p.endsWith('/urgent-full-green.jsonl')) {
        if (options.urgentLedger === undefined) throw new Error('unreadable urgent ledger');
        return options.urgentLedger;
      }
      if (p.endsWith('/.github/workflows/ci.yml')) return options.urgentWorkflow ?? 'jobs:\n  test-shard:\n    strategy:\n      matrix:\n        shard: [1]\n    steps:\n      - run: vitest run --shard=${{ matrix.shard }}/${{ strategy.job-total }}';
      if (p === join(home, 'platform-preferences.json')) return JSON.stringify({ prototypeLoad: options.platformSettings });
      if (options.readError && p === join(home, 'ready')) throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
      if (p.endsWith('/test-clone-key.json')) return options.registryRaw ?? (options.list ? JSON.stringify({ overlays: [...registrations.values()] }) : '');
      if (p === join(home, 'ready')) return options.ready ?? `bad line\n${JSON.stringify(ready)}\n`;
      if (p === join(home, 'canonical-audits.jsonl')) {
        if (options.auditReadError) throw Object.assign(new Error('audit file unreadable'), { code: options.auditReadError });
        return options.audits ?? auditLines([auditRecord({ head: candidateSha, base: 'e'.repeat(40) })]);
      }
      if (options.alertsReadError && p.endsWith('.alerts.jsonl')) throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
      if (p.endsWith('.alerts.jsonl')) return options.alerts || '';
      if (p.endsWith('.events.jsonl')) return options.events || '';
      if (p.endsWith('.drop-pending') && options.pendingDrops) return options.pendingDrops;
      if (p.endsWith('.rebuild.json')) {
        if (options.rebuildStateReadError) throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
        if (options.rebuildStateRaw !== undefined) return options.rebuildStateRaw;
        if (options.rebuildState !== undefined) return JSON.stringify(options.rebuildState);
      }
      const e = new Error('missing'); e.code = 'ENOENT'; throw e;
    },
    mkdirSync() {}, appendFileSync(p, line) {
      options.onAppend?.(p, JSON.parse(line), calls);
      if (options.urgentWriteFails && p.endsWith('/urgent-loads.jsonl')) throw new Error('urgent ledger unwritable');
      if (p === join(home, 'ready')) clock += options.registrationElapsedMs ?? 0;
      (p === join(home, 'ready') ? readyWrites : records).push({ path: p, ...JSON.parse(line) }); },
  };
  const fail = (status, stdout = '', stderr = 'failed') => { throw Object.assign(new Error(stderr), { status, stdout, stderr }); };
  const exec = (cmd, args, config) => {
    calls.push({ cmd, args, config });
    if (options.combinedIO?.handles(cmd, args)) return options.combinedIO.exec(cmd, args, config);
    expect(args.join(' ')).not.toMatch(/--allow-conflict|--force|--allow-no-pr/);
    expect(Object.keys(config.env).sort()).toEqual(['HOME', 'PATH', 'USER', ...Object.keys(options.gitEnv || {}), ...(env.WE_DAEMON_OVERLAY_DIR ? ['WE_DAEMON_OVERLAY_DIR'] : []), ...(env.WE_OVERLAY_NO_PR?.trim() === 'refuse' ? ['WE_OVERLAY_NO_PR'] : [])].sort());
    if (options.gitEnv) expect(config.env).toMatchObject(options.gitEnv);
    if (options.execFailure === args[0]) throw Object.assign(new Error('maxBuffer exceeded; inspect full output separately'), { code: 'ENOBUFS' });
    if (cmd === 'git' && args[0] === 'remote' && !options.defaultTestCheck) return options.origin ?? 'https://example.com/org/repo.git\n';
    if (cmd === 'plutil') return JSON.stringify({ WorkingDirectory: join(home, 'workspace/review') });
    if (cmd === 'node') {
      const action = args[1], ref = args.find((a) => a.startsWith('--ref='))?.slice(6);
      if (action === 'list') return options.listRaw ?? JSON.stringify({ list: [...registrations.values()] });
      if (action === 'recover-drops') return options.recoverRaw ?? JSON.stringify({ settled: [{ ref: 'lane/x', outcome: 'restored' }], pending: [] });
      if (action === 'retire') {
        if (options.retireRefuses === ref) return fail(3, JSON.stringify({ retired: false, refused: 'tip-moved' }));
        registrations.delete(ref);
        return JSON.stringify({ retired: true, refused: null });
      }
      if (action === 'replace') {
        const old = args.find((a) => a.startsWith('--replaces='))?.slice(11);
        const contained = (options.contained || []).includes(old);
        const check = { ok: true, clean: true, candSha: remoteTip };
        if (args.includes('--check')) {
          return contained ? JSON.stringify({ check, containment: { ok: true, contained: true }, wouldReplace: true, refused: null })
            : fail(3, JSON.stringify({ check: null, containment: { ok: true, contained: false }, wouldReplace: false, refused: 'not-contained' }));
        }
        admitted.push({ ref, replaces: old });
        registrations.delete(old);
        registrations.set(ref, { ref });
        return JSON.stringify({ replaced: true, registered: true, conflictCheck: check, list: [...registrations.values()] });
      }
      if (action === 'add' && overlaySafetySettings(config.env, { readSettings: () => options.safetySettings || {} }).noPr === 'refuse') {
        return fail(3, JSON.stringify({ check: { ok: false, reason: 'no-pr' }, wouldRegister: false }));
      }
      if (args.includes('--check')) {
        if (options.checkRaw) return options.checkRaw;
        if (options.unverifiable === ref) return fail(1, JSON.stringify({ check: { ok: false, reason: 'ref-unresolved' } }), 'WARNING overlay NO PR');
        if (options.checkBeforeFetch === ref && !establishedFetches.has(ref)) return fail(1, JSON.stringify({ check: { ok: false, reason: 'ref-unresolved' } }));
        const clean = !(options.conflicts || []).includes(ref);
        const data = JSON.stringify({ check: { ok: true, clean, candSha: remoteTip, ...(clean ? {} : { files: options.checkFiles?.[ref] ?? ['x'], conflicting: [{ ref: 'lane/other' }] }) }, wouldRegister: clean });
        if (options.advanceAfterCheck && ref === (options.behind ? 'lane/new-m1' : BASE.branch)) remoteTip = TREE;
        if (options.noPrWarning === ref) return fail(1, data, 'WARNING overlay NO PR');
        if (options.checkExit?.ref === ref && options.checkExit.code !== 0) {
          if (options.checkExit.message) throw Object.assign(new Error(options.checkExit.message), {
            status: options.checkExit.code, stdout: data, stderr: options.checkExit.stderr,
          });
          return fail(options.checkExit.code, data, options.checkExit.stderr);
        }
        return clean ? data : fail(3, data);
      }
      if (action === 'add' && options.addFails) {
        if (options.persistBeforeAddFailure) admitted.push({ ref });
        return fail(1);
      }
      if (action === 'add') {
        if (options.advanceDuringAdd) remoteTip = TREE;
        const expected = args.find((a) => a.startsWith('--expected-sha='))?.slice(15);
        if (expected && expected !== remoteTip) return fail(3, JSON.stringify({ conflictCheck: { ok: false, reason: 'sha-moved', candSha: remoteTip } }));
        admitted.push({ ref });
        if (options.advanceEstablishedDuringAdd) establishedAdvanced = true;
        return options.addRaw ?? JSON.stringify({ conflictCheck: { ok: true, clean: true, candSha: remoteTip } });
      }
      if (action === 'remove' && options.removeFails === ref) return fail(1);
      if (action === 'remove') registrations.delete(ref);
      return '{}';
    }
    if (args[0] === '-C') {
      if (options.adoptionExec) return options.adoptionExec(args, config);
      if (args[2] === 'rev-parse') {
        if (args.at(-1) === 'HEAD^{commit}') return options.badHead ? fail(1) : SHA;
        return options.missingCandidate ? fail(1, '', '') : SHA;
      }
      expect(args.slice(2)).toEqual(['merge-base', '--is-ancestor', publishedSha, 'HEAD']);
      if (options.missingCandidate && (options.missingForever || sleeps.length === 0)) return fail(128, '', 'Not a valid commit name');
      if (options.adoptionError) return fail(options.adoptionError);
      return options.timeout ? fail(1) : '';
    }
    if (args[0] === 'fetch') {
      const ref = args[2]?.replace(/^\+refs\/heads\//, '').split(':')[0];
      if (options.staleFetchFails === ref) return fail(1);
      if (options.mainFetchFails && args.length === 3 && args[2] === 'main' || options.liveFetchFails && args.length > 3 && args[2] === 'main') return fail(1); // only the `origin main <branch>` fetch, not the bare `origin main`
      if (ref === BASE.branch && tipReads > 0 && options.advanceEstablishedBeforeSwap) establishedAdvanced = true;
      if (establishedTips.has(ref)) {
        const count = (establishedFetches.get(ref) || 0) + 1;
        establishedFetches.set(ref, count);
        if (count > 1 && options.refreshError === 'fetch') return fail(1);
      }
      return '';
    }
    if (args[0] === 'rev-parse') {
      const ref = args.at(-1).replace(/^refs\/remotes\/origin\//, '').replace(/\^\{commit\}$/, '');
      if (establishedTips.has(ref)) {
        if (options.refreshError === 'tip') return fail(1);
        if (options.refreshError === 'invalid-tip') return '';
        return establishedAdvanced && ref === 'lane/old' ? TREE : establishedTips.get(ref);
      }
      tipReads++;
      if (options.tipReadFails && tipReads > 1) return fail(1);
      return options.tip || remoteTip;
    }
    if (args[0] === 'diff') {
      if (args[1] === '--name-only') {
        expect(args).toEqual(['diff', '--name-only', '--no-renames', '--ignore-submodules=none', '--no-ext-diff', '--no-textconv',
          '-z', 'origin/main...origin/lane/old']);
        return options.landedPathsError ? fail(128) : options.landedPaths ?? 'x\0';
      }
      const ref = args.at(-1).startsWith('origin/main...origin/') ? args.at(-1).slice('origin/main...origin/'.length) : null;
      if (registrations.has(ref)) {
        expect(args.slice(1, 4)).toEqual(['--name-status', '-z', `origin/main...origin/${ref}`]);
        if (options.staleDiffFails === ref) return fail(1);
        if (options.staleChanged?.[ref] !== undefined) return options.staleChanged[ref];
      }
      return args.at(-1).startsWith('origin/main...') ? options.ownDiff ?? 'M\0x\0' : options.diff ?? 'M\0x\0';
    }
    if (args[0] === 'cherry') {
      expect(args.slice(1, 2)).toEqual(['origin/main']);
      const ref = args[2]?.replace(/^origin\//, '');
      expect(registrations.has(ref)).toBe(true);
      return options.cherry?.[ref] ?? `+ ${SHA}\n`;
    }
    if (args[0] === 'merge-base') {
      // Model repositories independently: a base known to WE is not proof for plateau-app.
      if (options.auditBasesByRepo && args[1] === '--is-ancestor' && args[3] === 'origin/main') {
        return options.auditBasesByRepo[config.cwd]?.includes(args[2]) ? '' : fail(1);
      }
      if (args[2] === 'origin/main') return options.behind ? fail(1) : '';
      if (args[2] === 'e'.repeat(40) && args[3] === 'origin/main') return '';
      if (options.auditBaseInMain && args[3] === 'origin/main' && args[2] === options.auditBaseInMain) return '';
      if (args[2] === TREE) return options.advancedContained ? '' : fail(1);
      if ([...establishedTips.values()].includes(args[2])) {
        if (options.refreshError === 'ancestry') return fail(128);
        if (options.advanceEstablishedAfterContainment) establishedAdvanced = true;
        // The immutable SHA still passes while the registered branch/entry changes underneath it.
        if (options.changeAfterContainment) {
          establishedAdvanced = true;
          if (options.changeAfterContainment === 'registration replaced') {
            registrations.set('lane/old', { ref: 'lane/old', addedAt: 'new identity', reason: 'concurrent writer' });
          }
          lateChanges.push(options.changeAfterContainment);
        }
        return '';
      }
      return (options.contained || []).includes(args[2].slice(7)) ? '' : fail(1);
    }
    if (args[0] === '--literal-pathspecs') {
      expect(args.slice(1, 7)).toEqual(['diff', '--quiet', '--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=none']);
      expect(['origin/main', candidateSha].includes(args[7])).toBe(true);
      expect(args.slice(8, 10)).toEqual(['origin/lane/old', '--']);
      const proof = options.landedProof?.[args[7]];
      if (proof && typeof proof === 'object') return fail(proof.code, proof.stdout || '');
      return proof ?? '';
    }
    if (args[0] === 'merge-tree') return options.mergeConflict ? fail(1, `${TREE}\n100644 ${SHA} 1\tx\nCONFLICT (content): Merge conflict in x\n`) : TREE;
    if (args[0] === 'ls-remote') {
      if (args[1] === '--exit-code') {
        expect(args).toEqual(['ls-remote', '--exit-code', 'origin', `refs/heads/${options.staleFetchFails}`]);
        if (options.staleRemoteCode) return fail(options.staleRemoteCode);
      }
      return options.remote || '';
    }
    if (args[0] === 'commit-tree') return MERGE;
    if (args[0] === 'push') { remoteTip = publishedSha = MERGE; return ''; }
    throw new Error(`unexpected command ${cmd} ${args}`);
  };
  const combinedTest = vi.fn(async (input) => typeof options.combinedTest === 'function'
    ? options.combinedTest(input)
    : options.combinedTest ?? { ok: false, command: 'fixture-related-tests', result: 'failed', reason: 'tests-failed' });
  if (options.combinedIO) Object.assign(fs, options.combinedIO.fs);
  if (options.pendingFs) {
    const readFixture = fs.readFileSync;
    const mkdirFixture = fs.mkdirSync;
    for (const method of ['writeFileSync', 'renameSync', 'rmSync', 'rmdirSync', 'statSync']) fs[method] = options.pendingFs[method];
    fs.readFileSync = (p, ...args) => String(p).endsWith('.pending')
      ? options.pendingFs.readFileSync(p, ...args) : readFixture(p, ...args);
    fs.mkdirSync = (p, ...args) => String(p).includes('/adoption-pending')
      ? options.pendingFs.mkdirSync(p, ...args) : mkdirFixture(p, ...args);
  }
  // Retirement has its own real-git suite (prototype-retire.test.mjs); here it is injected like combinedTest.
  const retirePlanner = vi.fn((input) => options.retirePlan ? options.retirePlan(input) : []);
  const load = (options.createLoader ?? createPrototypeLoader)({ exec, fs, env, retirePlanner, readUrgentKey: () => { if (options.missingUrgentKey) throw new Error('missing'); return urgentKey; },
    readState: options.readState ?? (() => ({ corrupt: false, overlays: [...registrations.values(), ...admitted] })),
    // defaultTestCheck leaves the seam unset so the production check-run reader (gh api + workflow binding) runs.
    testCheck: options.defaultTestCheck ? undefined : options.testCheck ?? (async ({ sha }) => ({ sha, name: 'test', status: 'completed', conclusion: 'success', appId: 15368 })),
    dispatchSmoke: options.dispatchSmoke, removeRegistration: options.removeRegistration, ...(options.fingerprint ? { fingerprint: options.fingerprint } : {}), ...(options.defaultCombined ? {} : { combinedTest }), settings: structuredClone({ ...settings, auditRecordPath: '~/canonical-audits.jsonl', ...options.settings }), now: () => clock,
    cloneKey: (root) => { cloneRoots.push(root); return 'test-clone-key'; },
    sleep: async (ms) => { sleeps.push(ms); clock += ms; await options.onSleep?.(); } });
  return { calls, records, readyWrites, sleeps, admitted, reads, cloneRoots, lateChanges, registrations, combinedTest, retirePlanner, run: (input = {}) => load({ ...BASE, sha: candidateSha, ...input }) };
}
const mutations = (f, action) => f.calls.filter((c) => c.cmd === 'node' && c.args[1] === action && !c.args.includes('--check'));
describe('urgent prototype admission', () => {
  const reason = 'Restore critical daemon operation';
  const marker = { sha: SHA, fuiSha: SHA, fuiRepo: 'https://github.com/frontier-ui/frontierui', suite: 'full', shards: 1, result: 'green', startedAt: new Date(-2000).toISOString(), finishedAt: new Date(-1000).toISOString(), host: 'test-host', repo: 'https://example.com/org/repo', steps: ['fetch-main-history', 'install-fui', 'install', 'unit:unit:1/1', 'coverage', 'hostPaths', 'integration', 'standards'] };
  marker.sig = urgentSignature(marker, urgentKey);
  it('writes the urgent tracking intent before registering the overlay', async () => {
    const observed = [];
    const f = fixture({ onAppend: (path, record, calls) => {
      if (record.type === 'prototype-load.urgent') observed.push({ record, mutations: calls.filter(c => c.cmd === 'node' && c.args[1] === 'add' && !c.args.includes('--check')).length });
    } });
    expect(await f.run({ urgent: true, reason })).toMatchObject({ ok: true });
    expect(observed).toEqual([{ record: expect.objectContaining({ trackingId: expect.any(String), clone: expect.any(String), sha: SHA }), mutations: 0 }]);
    expect(mutations(f, 'add')).toHaveLength(1);
  });
  it('refuses registration when the urgent tracking intent cannot be written', async () => {
    const f = fixture({ urgentWriteFails: true });
    expect(await f.run({ urgent: true, reason })).toMatchObject({ ok: false, registered: false, error: 'urgent ledger unwritable' });
    expect(mutations(f, 'add')).toHaveLength(0);
  });
  it('appends a registration-failed note only when the failed registration is proven absent', async () => {
    const f = fixture({ addFails: true });
    expect(await f.run({ urgent: true, reason })).toMatchObject({ ok: false, registered: false });
    const records = f.records.filter(r => r.path.endsWith('/urgent-loads.jsonl'));
    expect(records).toHaveLength(2);
    expect(records[1]).toMatchObject({ type: 'prototype-load.urgent-registration-failed', status: 'registration-failed', trackingId: records[0].trackingId });
  });
  it.each([
    ['present', { corrupt: false, overlays: [{ ref: BASE.branch }] }],
    ['corrupt', { corrupt: true, overlays: [] }],
    ['missing state', null],
    ['incomplete state', { corrupt: false }],
    ['malformed registration', { corrupt: false, overlays: [{}] }],
    ['read failure', new Error('store unreadable')],
  ])('keeps an unsuccessful urgent registration tracked when overlay state is %s', async (_, state) => {
    const readState = vi.fn(() => { if (state instanceof Error) throw state; return state; });
    const f = fixture({ addFails: true, readState });
    expect(await f.run({ urgent: true, reason })).toMatchObject({ ok: false, registered: false });
    expect(readState).toHaveBeenCalledWith(expect.any(String), { env: expect.objectContaining({ HOME: '/home/test' }) });
    expect(readState.mock.calls[0][0]).toBe(f.records.find(r => r.type === 'prototype-load.urgent').registration.clone);
    expect(f.records.filter(r => r.path.endsWith('/urgent-loads.jsonl'))).toEqual([
      expect.objectContaining({ type: 'prototype-load.urgent' }),
    ]);
  });
  it('keeps tracking when the registration command persists the overlay before failing', async () => {
    const f = fixture({ addFails: true, persistBeforeAddFailure: true });
    expect(await f.run({ urgent: true, reason })).toMatchObject({ ok: false, registered: false });
    expect(f.admitted).toEqual([{ ref: BASE.branch }]);
    expect(f.records.filter(r => r.path.endsWith('/urgent-loads.jsonl'))).toEqual([
      expect.objectContaining({ type: 'prototype-load.urgent' }),
    ]);
  });
  it('keeps the intent tracked when registration succeeds but admission evidence is incomplete', async () => {
    const f = fixture({ addRaw: '{}' });
    expect(await f.run({ urgent: true, reason })).toMatchObject({ ok: false, registered: true, detail: 'admitted-sha-unverified' });
    expect(f.records.filter(r => r.path.endsWith('/urgent-loads.jsonl'))).toEqual([
      expect.objectContaining({ type: 'prototype-load.urgent' }),
    ]);
  });
  it('logs the urgent event and writes explicit urgent readiness evidence', async () => {
    const f = fixture({ testCheck: async () => null, urgentLedger: JSON.stringify(marker) });
    expect(await f.run({ urgent: true, reason })).toMatchObject({ ok: true });
    expect(f.readyWrites.at(-1)).toMatchObject({ tests: 'green', testCheck: { source: 'urgent-local-full', marker, reason } });
    expect(f.records).toContainEqual(expect.objectContaining({ type: 'prototype-load.urgent', clone: expect.any(String), registration: expect.objectContaining({ clone: expect.any(String), ref: expect.any(String), sha: SHA }), ref: BASE.branch, sha: SHA, reason, marker }));
  });
  it('hotpatch ref loads only with a bound green CI test receipt and a NOT WEAKENED own-sha audit; urgent marker and pending CI refuse (P8-a: urgent refusal and ref/sha binding)', async () => {
    const f = fixture({ testCheck: async () => null, urgentLedger: JSON.stringify(marker) });
    expect(await f.run({ branch: `hotpatch/${SHA}`, urgent: true, reason })).toMatchObject({ ok: false, stopReason: 'no-ready', detail: 'hotpatch-needs-ci-receipt' });
    expect(mutations(f, 'add')).toEqual([]);
    expect(f.readyWrites).toEqual([]);
    const g = fixture({ testCheck: async () => null, urgentLedger: JSON.stringify(marker) });
    expect(await g.run({ branch: `hotpatch/${'d'.repeat(40)}`, reason })).toMatchObject({ ok: false, stopReason: 'no-ready', detail: 'hotpatch-ref-sha-mismatch' });
    expect(mutations(g, 'add')).toEqual([]);
    const k = fixture({ testCheck: async () => ({ sha: SHA, name: 'test', status: 'completed', conclusion: 'success' }) });
    expect(await k.run({ branch: `hotpatch/${SHA}` })).toMatchObject({ ok: false, detail: 'hotpatch-needs-ci-receipt' });
    expect(mutations(k, 'add')).toEqual([]);
    const h = fixture({ testCheck: async () => null, urgentLedger: JSON.stringify(marker) });
    expect(await h.run({ branch: 'hotpatch/short', reason })).toMatchObject({ ok: false, detail: 'hotpatch-ref-sha-mismatch' });
  });
  it.each(['ledger', 'workflow'])('refuses unreadable %s with an operator fallback', async (missing) => {
    const f = fixture({ testCheck: async () => null, ...(missing === 'workflow' ? { urgentLedger: JSON.stringify(marker), urgentWorkflow: 'broken' } : {}) });
    expect(await f.run({ urgent: true, reason })).toMatchObject({ ok: false, stopReason: 'no-ready', detail: 'no-urgent-marker', fallback: expect.stringContaining('urgent-verify') });
    expect(f.readyWrites).toEqual([]);
  });
  it('keeps non-urgent CI refusal unchanged even with a green marker', async () => {
    const f = fixture({ testCheck: async () => null, urgentLedger: JSON.stringify(marker) });
    expect(await f.run()).toMatchObject({ detail: 'no-passing-test-check' });
    expect(f.reads.some(p => p.includes('urgent-full-green'))).toBe(false);
  });
  it.each(['failure', 'cancelled', 'timed_out', 'neutral', 'skipped', null])('refuses completed CI %s even with a signed green marker', async conclusion => {
    const f = fixture({ testCheck: async () => ({ sha: SHA, name: 'test', status: 'completed', conclusion, appId: prototypeLoad.TEST_CHECK_APP_ID }), urgentLedger: JSON.stringify(marker) });
    expect(await f.run({ urgent: true, reason })).toMatchObject({ ok: false, detail: 'ci-test-failed' });
    expect(f.readyWrites).toEqual([]);
    expect(f.reads.some(p => p.includes('urgent-full-green'))).toBe(false);
  });
  it.each(['queued', 'in_progress'])('allows signed urgent evidence when CI is %s', async status => {
    const f = fixture({ testCheck: async () => { return { sha: SHA, name: 'test', status }; }, urgentLedger: JSON.stringify(marker) });
    expect(await f.run({ urgent: true, reason })).toMatchObject({ ok: true });
  });
  it('refuses a thrown CI reader error even with a signed receipt', async () => {
    const f = fixture({ testCheck: async () => { throw new Error('unreadable'); }, urgentLedger: JSON.stringify(marker) });
    expect(await f.run({ urgent: true, reason })).toMatchObject({ ok: false, detail: 'ci-evidence-unreadable', fallback: expect.stringContaining('Repair') });
    expect(f.readyWrites).toEqual([]);
    expect(mutations(f, 'add')).toHaveLength(0);
    expect(f.reads.some(p => p.includes('urgent-full-green'))).toBe(false);
  });
  it.each(['unsigned', 'bad signature', 'wrong repo', 'missing key'])('refuses %s without readiness writes', async kind => {
    const forged = { ...marker };
    if (kind === 'unsigned') delete forged.sig;
    if (kind === 'bad signature') forged.sig = '0'.repeat(64);
    const f = fixture({ testCheck: async () => null, urgentLedger: JSON.stringify(forged), missingUrgentKey: kind === 'missing key', ...(kind === 'wrong repo' ? { origin: 'https://example.com/other/repo' } : {}) });
    expect(await f.run({ urgent: true, reason })).toMatchObject({ ok: false, detail: 'no-urgent-marker' });
    expect(f.readyWrites).toEqual([]);
  });
  it('refuses a correctly signed legacy receipt missing main-history fetch', async () => {
    const legacy = { ...marker, steps: marker.steps.slice(1) };
    legacy.sig = urgentSignature(legacy, urgentKey);
    const f = fixture({ testCheck: async () => null, urgentLedger: JSON.stringify(legacy) });
    expect(await f.run({ urgent: true, reason })).toMatchObject({ ok: false, detail: 'no-urgent-marker' });
    expect(f.readyWrites).toEqual([]);
    expect(mutations(f, 'add')).toHaveLength(0);
  });
  it('refuses a correctly signed receipt with empty steps without readiness writes', async () => {
    const empty = { ...marker, steps: [] };
    empty.sig = urgentSignature(empty, urgentKey);
    const f = fixture({ testCheck: async () => null, urgentLedger: JSON.stringify(empty) });
    expect(await f.run({ urgent: true, reason })).toMatchObject({ ok: false, detail: 'no-urgent-marker' });
    expect(f.readyWrites).toEqual([]);
  });
  it('uses normal passing CI when urgent was requested and still logs the event', async () => {
    const f = fixture();
    expect(await f.run({ urgent: true, reason })).toMatchObject({ ok: true });
    expect(f.readyWrites.at(-1).testCheck).toMatchObject({ name: 'test', conclusion: 'success' });
    expect(f.reads.some(p => p.includes('urgent-full-green'))).toBe(false);
    expect(f.records).toContainEqual(expect.objectContaining({ type: 'prototype-load.urgent', marker: null }));
  });
});
const auditRecord = (overrides = {}) => ({
  at: '2026-10-20T12:00:00Z', base: TREE, head: SHA, baseRef: 'origin/main',
  questionHash: QUESTION_HASH, verdict: 'NOT WEAKENED', findings: [], ...overrides,
});
const auditLines = (records) => records.map(record => JSON.stringify(record)).join('\n') + '\n';

describe('prototype-load daemon code repository routing', () => {
  const weRepo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
  const plateauRepo = '/home/test/workspace/plateau-app';
  const daemon = { repo: 'plateau-app', clone: 'plateau-drain-daemon' };
  const routedSettings = { daemons: { ...settings.daemons, 'drain-plateau': daemon } };
  const ancestryArgs = ['merge-base', '--is-ancestor', TREE, 'origin/main'];
  const gitCalls = (f) => f.calls.filter(({ cmd }) => cmd === 'git');

  it('accepts a canonical audit whose base is in plateau-app origin/main and runs every git call there', async () => {
    const f = fixture({ settings: routedSettings, audits: auditLines([auditRecord()]),
      auditBasesByRepo: { [plateauRepo]: [TREE] } });
    const out = await f.run({ daemon: 'drain-plateau', dryRun: true });
    expect(gitCalls(f)).toContainEqual(expect.objectContaining({ args: ancestryArgs,
      config: expect.objectContaining({ cwd: plateauRepo }) }));
    expect(out).toMatchObject({ ok: true, dryRun: true, canonicalAudit: { ok: true }, stopReason: null });
    expect(gitCalls(f).every(({ config }) => config.cwd === plateauRepo)).toBe(true);
  });

  it('refuses drain-plateau when its canonical audit is missing', async () => {
    const testCheck = vi.fn();
    const f = fixture({ settings: routedSettings, audits: '', testCheck });
    expect(await f.run({ daemon: 'drain-plateau', dryRun: true })).toMatchObject({
      ok: false, registered: false, stopReason: 'no-canonical-audit', canonicalAudit: { ok: false },
    });
    expect(f.reads).toContain('/home/test/canonical-audits.jsonl');
    expect(testCheck).not.toHaveBeenCalled();
    expect(f.calls.filter(({ cmd }) => cmd === 'node')).toEqual([]);
  });

  it('refuses a base absent from plateau-app origin/main even when WE contains it', async () => {
    const f = fixture({ settings: routedSettings, audits: auditLines([auditRecord()]),
      auditBasesByRepo: { [weRepo]: [TREE], [plateauRepo]: [] } });
    const out = await f.run({ daemon: 'drain-plateau', dryRun: true });
    expect(out).toMatchObject({ ok: false, registered: false, stopReason: 'no-canonical-audit',
      canonicalAudit: { ok: false, reason: 'no-record' } });
    expect(gitCalls(f)).toContainEqual(expect.objectContaining({ args: ancestryArgs,
      config: expect.objectContaining({ cwd: plateauRepo }) }));
    expect(f.calls.filter(({ cmd }) => cmd === 'node')).toEqual([]);
  });

  it('refuses drain-plateau when changed paths match the WE dispatch-smoke paths (no skip for non-WE repos)', async () => {
    const f = fixture({ settings: routedSettings, audits: auditLines([auditRecord()]), auditBasesByRepo: { [plateauRepo]: [TREE] },
      ownDiff: 'M\0scripts/operations/dispatch-lane.mjs\0', diff: 'M\0scripts/operations/dispatch-lane.mjs\0' });
    expect(await f.run({ daemon: 'drain-plateau', dryRun: true })).toMatchObject({ ok: false, registered: false, stopReason: 'dispatch-smoke-failed' });
  });
  it.each(['drain', 'review'])('keeps every git call in the WE repo for %s', async (key) => {
    const f = fixture();
    expect(await f.run({ daemon: key, dryRun: true })).toMatchObject({ ok: true, stopReason: null });
    expect(gitCalls(f).length).toBeGreaterThan(0);
    for (const { config } of gitCalls(f)) expect(config.cwd).toBe(weRepo);
  });

  it('keeps the overlay CLI path and cwd in WE for an explicitly supported non-WE daemon', async () => {
    const f = fixture({ settings: routedSettings });
    const out = await f.run({ daemon: 'drain-plateau', dryRun: true });
    expect(out).toMatchObject({ ok: true, clone: '/home/test/workspace/plateau-drain-daemon' });
    const overlays = f.calls.filter(({ cmd }) => cmd === 'node');
    expect(overlays.length).toBeGreaterThan(0);
    for (const { args, config } of overlays) {
      expect(args[0]).toBe(join(weRepo, settings.loaderCli));
      expect(args).toContain('--clone=/home/test/workspace/plateau-drain-daemon');
      expect(config.cwd).toBe(weRepo);
    }
  });

  describe.each(['drain-plateau', 'plateau-drain-daemon'])('shipped unsupported plateau target %s', (name) => {
    it.each([
      ['normal registration', { waitAdoptionMs: undefined }],
      ['dry-run', { dryRun: true }],
      ['explicit adoption wait', { waitAdoptionMs: 30 }],
      ['retire-only', { retire: true }],
    ])('refuses %s before any subprocess or overlay access', async (_mode, input) => {
      const shipped = JSON.parse(nodeFs.readFileSync(join(weRepo, 'scripts/settings/prototype-load.json'), 'utf8'));
      const f = fixture({ settings: { daemons: shipped.daemons, daemonAliases: shipped.daemonAliases } });
      expect(await f.run({ daemon: name, ...input })).toMatchObject({
        ok: false, daemon: 'drain-plateau', registered: false, adopted: false,
        stopReason: 'unsupported-daemon', detail: 'unsupported-daemon:drain-plateau',
        fallback: expect.stringMatching(/main-only.*normal PR/),
      });
      expect(f.calls).toEqual([]);
      expect(f.cloneRoots).toEqual([]);
      expect([...f.registrations]).toEqual([]);
      expect(f.records).toHaveLength(1);
      expect(f.records[0]).toMatchObject({ stopReason: 'unsupported-daemon' });
    });

    it('leaves an existing registration untouched when retirement is requested', async () => {
      const shipped = JSON.parse(nodeFs.readFileSync(join(weRepo, 'scripts/settings/prototype-load.json'), 'utf8'));
      const f = fixture({ list: [BASE.branch], settings: { daemons: shipped.daemons, daemonAliases: shipped.daemonAliases } });
      expect(await f.run({ daemon: name, retire: true })).toMatchObject({ ok: false, stopReason: 'unsupported-daemon' });
      expect(f.calls).toEqual([]);
      expect([...f.registrations.keys()]).toEqual([BASE.branch]);
    });
  });
});

function auditedFixture(mode, options = {}) {
  // Historical warn-era success fixtures now supply real canonical evidence explicitly.
  let audits = '';
  if (options.ready) {
    const ready = prototypeLoad.jsonLines(options.ready).at(-1);
    audits = auditLines([auditRecord({ base: 'e'.repeat(40),
      ...(ready?.audit === 'WEAKENED' ? { head: ready.sha, verdict: 'WEAKENED', findings: ready.auditDisclosed, fingerprint: ready.fingerprint } : {}) })]);
  }
  return fixture({ audits, ...options, settings: {
    auditRecordPath: '~/canonical-audits.jsonl',
    ...(mode === undefined ? {} : { canonicalAuditMode: mode }), ...options.settings,
  } });
}

describe('codex-audit runner registration', () => {
  it('declares base and head inputs and binds execution to codex-audit main', async () => {
    vi.mocked(auditMain).mockClear();
    const { declaration, registry, sinks } = resolveOperation('codex-audit');
    expect(declaration.name).toBe('codex-audit');
    expect(declaration.input).toMatchObject({ base: { type: 'string' }, head: { type: 'string' } });
    const parsed = parseOperationArgv(declaration, ['--base=origin/main', `--head=${SHA}`]);
    expect(parsed.errors).toEqual([]);
    expect(parsed.input).toMatchObject({ base: 'origin/main', head: SHA });
    await runOperationCli({ declaration, registry, sinks,
      argv: ['--base=origin/main', `--head=${SHA}`],
      store: createMemoryRunStore(), newRunId: () => 'canonical-audit-registration',
    });
    expect(auditMain).toHaveBeenCalledTimes(1);
    const [argv] = vi.mocked(auditMain).mock.calls[0];
    expect(argv).toEqual(expect.arrayContaining(['--base=origin/main', `--head=${SHA}`]));
  });
});

describe('canonicalAuditEvidence', () => {
  it('exports a pure selector returning the matching NOT WEAKENED record', () => {
    const record = Object.freeze(auditRecord());
    const records = Object.freeze([record]);
    expect(prototypeLoad.canonicalAuditEvidence(records, SHA)).toEqual({ ok: true, record });
    expect(prototypeLoad.canonicalAuditEvidence(records, SHA).record).toBe(record);
  });
  it.each([
    ['empty records', []],
    ['foreign question hash', [auditRecord({ questionHash: 'foreign-question' })]],
    ['other head', [auditRecord({ head: MERGE })]],
    ['invalid date', [auditRecord({ at: 'not-a-date' })]],
    ['missing date', [auditRecord({ at: undefined })]],
  ])('returns no-record for %s', (_, records) => {
    expect(prototypeLoad.canonicalAuditEvidence(records, SHA)).toEqual({ ok: false, reason: 'no-record' });
  });
  it('returns weakened for a matching WEAKENED record', () => {
    expect(prototypeLoad.canonicalAuditEvidence([auditRecord({ verdict: 'WEAKENED' })], SHA))
      .toEqual({ ok: false, reason: 'weakened' });
  });
  it('the later-appended record decides, whatever timestamps it reports', () => {
    const pass = auditRecord(), weak = auditRecord({ at: '2026-10-21T12:00:00Z', verdict: 'WEAKENED' });
    expect(prototypeLoad.canonicalAuditEvidence([pass, weak], SHA)).toEqual({ ok: false, reason: 'weakened' });
    expect(prototypeLoad.canonicalAuditEvidence([weak, pass], SHA).ok).toBe(true);
  });
  it('a pass over another base never masks a WEAKENED audit of a different base (fail closed)', () => {
    const later = auditRecord({ at: '2026-10-21T12:00:00Z', base: MERGE });
    expect(prototypeLoad.canonicalAuditEvidence([later, auditRecord({ verdict: 'WEAKENED' })], SHA))
      .toEqual({ ok: false, reason: 'weakened' });
  });
  it('equal timestamps resolve by append order, so a later WEAKENED beats an earlier pass', () => {
    const records = [auditRecord(), auditRecord({ verdict: 'WEAKENED' })];
    expect(prototypeLoad.canonicalAuditEvidence(records, SHA)).toEqual({ ok: false, reason: 'weakened' });
  });
  it('ignores newer foreign hashes, other heads and invalid-date passes when selecting a canonical record', () => {
    const record = auditRecord();
    const newer = { at: '2026-10-22T12:00:00Z', verdict: 'WEAKENED' };
    const opts = { priorQuestionHashes: [], now: Date.parse('2026-12-01T12:00:00Z') };
    expect(prototypeLoad.canonicalAuditEvidence([record,
      auditRecord({ ...newer, questionHash: 'foreign-question' }),
      auditRecord({ ...newer, head: MERGE }),
      auditRecord({ at: 'not-a-date' }),
    ], SHA, () => true, null, opts)).toEqual({ ok: true, record });
    expect(prototypeLoad.canonicalAuditEvidence([record, auditRecord({ ...newer, at: 'not-a-date' })], SHA, () => true, null, opts))
      .toEqual({ ok: false, reason: 'weakened' });
  });
});

describe('canonicalAuditEvidence hardening', () => {
  it('ignores an empty-diff audit (base equals head) that would mask a WEAKENED audit of the real change', () => {
    const weak = auditRecord({ verdict: 'WEAKENED' });
    const empty = auditRecord({ base: SHA, at: '2026-10-22T12:00:00Z' });
    expect(prototypeLoad.canonicalAuditEvidence([weak, empty], SHA)).toEqual({ ok: false, reason: 'weakened' });
  });
  it('rejects a NOT WEAKENED record whose findings contradict the verdict', () => {
    const bad = auditRecord({ findings: ['WEAKENED'] });
    expect(prototypeLoad.canonicalAuditEvidence([bad], SHA, () => true, null,
      { priorQuestionHashes: [], now: Date.parse('2026-12-01T12:00:00Z') })).toEqual({ ok: false, reason: 'weakened' });
  });
});

describe('canonical audit unusable-negative veto', () => {
  const PRIOR = 'd'.repeat(64);
  const opts = { priorQuestionHashes: [{ hash: PRIOR, acceptUntil: '2026-12-15T00:00:00Z' }],
    now: Date.parse('2026-12-01T12:00:00Z') };
  const row = (over = {}) => auditRecord({ at: '2026-11-30T10:00:00Z', ...over });
  const evaluate = (records, options = {}) => prototypeLoad.canonicalAuditEvidence(records, SHA, () => true, null, { ...opts, ...options });
  const refused = { ok: false, reason: 'weakened' };
  const negatives = [
    ['bad time', { verdict: 'WEAKENED', at: 'bad' }],
    ['contradictory findings', { findings: ['WEAKENED'] }],
  ];
  const malformed = ['WEAKENED', null, {}, 7, [null], [{}]];

  it.each(negatives)('canonical evaluator refuses unusable later negative records: %s', (_, negative) => {
    expect(evaluate([row(), row(negative)])).toEqual(refused);
    expect(evaluate([row(), row({ ...negative, base: MERGE })])).toEqual(refused);
  });

  it.each(malformed.map((findings) => [findings]))('canonical evaluator refuses malformed findings shapes: %j', (findings) => {
    expect(evaluate([row({ findings })])).toEqual(refused);
  });

  it.each(negatives)('canonical evaluator preserves legitimate later re-audit supersession: %s', (_, negative) => {
    const pass = row({ at: '2026-11-30T12:00:00Z' });
    expect(evaluate([row(), row(negative), pass])).toEqual({ ok: true, record: pass });
    expect(evaluate([row(negative), pass])).toEqual({ ok: true, record: pass });
    expect(evaluate([row({ verdict: 'WEAKENED' }), pass])).toEqual({ ok: true, record: pass });
  });

  it('canonical evaluator preserves exact question head and base binding', () => {
    const pass = row();
    for (const over of [{ head: MERGE }, { base: SHA }, { questionHash: 'e'.repeat(64) }]) {
      expect(evaluate([pass, row({ verdict: 'WEAKENED', at: 'bad', ...over })])).toEqual({ ok: true, record: pass });
    }
    expect(evaluate([row({ verdict: 'WEAKENED', questionHash: PRIOR, at: 'bad' })], {
      priorQuestionHashes: [{ hash: PRIOR, acceptUntil: '2026-11-30T00:00:00Z' }],
    })).toEqual({ ok: false, reason: 'no-record' });
    expect(evaluate([pass, row({ verdict: 'WEAKENED', questionHash: PRIOR, at: 'bad' })], {
      priorQuestionHashes: [{ hash: PRIOR, acceptUntil: '2026-11-30T00:00:00Z' }],
    })).toEqual({ ok: true, record: pass });
    expect(evaluate([pass, row({ verdict: 'WEAKENED', at: 'bad', base: MERGE })])).toEqual(refused);
    const upper = row({ head: SHA.toUpperCase(), base: TREE.toUpperCase() });
    expect(evaluate([upper])).toEqual({ ok: true, record: upper });
    expect(evaluate([upper, row({ head: SHA.toUpperCase(), base: TREE.toUpperCase(), verdict: 'WEAKENED', at: 'bad' })])).toEqual(refused);
  });

  it('audit round 1 repro: an unusable current record hiding a prior WEAKENED keeps the veto', () => {
    expect(evaluate([row({ at: 'bad' }), row({ verdict: 'WEAKENED', questionHash: PRIOR }), row({ base: MERGE })])).toEqual(refused);
  });

  it('audit round 2 repro: a later prior pass on the same base does not clear a veto the full ledger rejects', () => {
    const records = [row({ at: 'bad' }), row({ verdict: 'WEAKENED', questionHash: PRIOR }),
      row({ questionHash: PRIOR, at: '2026-11-30T11:00:00Z' })];
    expect(evaluate([...records, row({ base: MERGE })])).toEqual(refused);
    expect(evaluate([...records, row({ at: '2026-11-30T12:00:00Z' }), row({ base: MERGE })]).ok).toBe(true);
  });

  it('a current-question unusable negative followed by a prior-question usable pass still vetoes', () => {
    expect(evaluate([row({ verdict: 'WEAKENED', at: 'bad' }), row({ questionHash: PRIOR }), row({ base: MERGE })])).toEqual(refused);
  });

  it('a prior-question WEAKENED after a usable current pass vetoes', () => {
    expect(evaluate([row(), row({ verdict: 'WEAKENED', questionHash: PRIOR, at: '2026-11-30T11:00:00Z' })])).toEqual(refused);
  });

  it('malformed findings cannot be ruled, while a well-formed matching waiver still admits', () => {
    for (const [findings, ok] of [[[null], false], [['x.mjs:1 weak'], true]]) {
      const record = row({ verdict: 'WEAKENED', findings });
      expect(evaluate([record], { ruledWeakened: { ruledWeakened: { findings }, record: { sha: SHA } } }))
        .toEqual(ok ? { ok: true, record } : refused);
    }
  });

  it('veto clearance follows the full-ledger findAudit decision, never a suffix (generated ledgers)', () => {
    const kinds = [{}, { at: 'bad' }, { verdict: 'WEAKENED' }, { verdict: 'WEAKENED', at: 'bad' },
      { findings: ['WEAKENED'] }, { questionHash: PRIOR }, { verdict: 'WEAKENED', questionHash: PRIOR }, { findings: 'WEAKENED' }];
    const wellFormed = (r) => Array.isArray(r.findings) && r.findings.every((f) => typeof f === 'string');
    const query = { head: SHA, base: TREE, questionHash: QUESTION_HASH, ...opts };
    const mismatches = [];
    let checked = 0, passes = 0, suffixDiffers = 0;
    for (let length = 1; length <= 3; length++) {
      for (let code = 0; code < kinds.length ** length; code++) {
        const ledger = Array.from({ length }, (_, i) => row({
          at: new Date(Date.parse('2026-11-30T10:00:00Z') + i * 60_000).toISOString(),
          ...kinds[Math.floor(code / kinds.length ** i) % kinds.length],
        }));
        ledger.push(row({ base: MERGE }));
        const d = findAudit(ledger, query);
        let lastNeg = -1;
        for (let i = 0; i < length; i++) {
          const r = ledger[i];
          if (r !== d && (!wellFormed(r) || r.verdict === 'WEAKENED' || hasConflictingVerdict(r.verdict, r.findings))) {
            lastNeg = i;
            if (findAudit(ledger.slice(i + 1), query) !== d) suffixDiffers++;
          }
        }
        const expected = d ? wellFormed(d) && d.verdict === 'NOT WEAKENED' && ledger.indexOf(d) > lastNeg : lastNeg < 0;
        const actual = evaluate(ledger).ok;
        if (actual !== expected) mismatches.push({ length, code, expected, actual });
        checked++;
        if (actual) passes++;
      }
    }
    expect(mismatches).toEqual([]);
    expect(checked).toBe(584);
    expect(passes).toBe(113);
    expect(suffixDiffers).toBeGreaterThan(0);
  });

  async function loaderRefusal(records) {
    const root = mkdtempSync(join(tmpdir(), 'canonical-audit-veto-'));
    const canonical = prototypeLoad.canonicalAuditEvidence;
    const injected = vi.spyOn(prototypeLoad, 'canonicalAuditEvidence').mockImplementation((list, head, covers, fp, options) =>
      canonical(list, head, covers, fp, { ...options, ...opts }));
    try {
      const f = fixture({ root, audits: auditLines(records), auditBaseInMain: TREE,
        env: { WE_PLATFORM_PREFERENCES_FILE: join(root, 'platform-preferences.json') },
        settings: { workspaceRoot: root, daemons: { control: { repo: 'code', clone: 'clone', label: 'fixture.control' } } } });
      expect(await f.run({ branch: 'lane/veto-fixture' })).toMatchObject({ ok: false, stopReason: 'no-canonical-audit',
        canonicalAudit: { ok: false, reason: 'weakened' } });
      expect(injected).toHaveBeenCalledTimes(1);
      expect(mutations(f, 'add')).toEqual([]);
      expect(f.admitted).toEqual([]);
      expect(f.calls.every((c) => c.config.cwd.startsWith(root))).toBe(true);
    } finally {
      injected.mockRestore();
      rmSync(root, { recursive: true, force: true });
    }
  }

  it.each(malformed.map((findings) => [findings]))('prototype loader refuses malformed findings from the audit ledger: %j', async (findings) => {
    await loaderRefusal([row({ findings })]);
  });

  it.each(negatives)('prototype loader refuses unusable later negatives from the audit ledger: %s', async (_, negative) => {
    await loaderRefusal([row(), row(negative)]);
  });
});

describe('prototype-load ruled-WEAKENED admission', () => {
  const findings = ['operator-disclosed weakening'];
  const ready = {
    ref: BASE.branch, sha: SHA, tests: 'green', audit: 'WEAKENED',
    auditRuling: 'R396', auditDisclosed: findings,
  };
  const allowed = { ref: BASE.branch, sha: SHA, ruling: 'R396', findings };

  it('loads an exact ruled-WEAKENED record and warns with its ruling, head and findings', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const f = auditedFixture('warn', {
        ready: auditLines([ready]), settings: { ruledWeakened: [allowed] },
      });
      expect(await f.run()).toMatchObject({
        ok: true, registered: true, adopted: true, stopReason: null,
        gate: { source: 'ready-record', ruledWeakened: { ruling: 'R396', findings } },
      });
      expect(warning).toHaveBeenCalledWith(
        expect.stringContaining(`RULED-WEAKENED EXCEPTION R396: loading ${BASE.branch}@${SHA}`),
      );
      expect(warning).toHaveBeenCalledWith(expect.stringContaining(`Disclosed findings: ${findings[0]}`));
      expect(mutations(f, 'add')).toHaveLength(1);
    } finally { warning.mockRestore(); }
  });

  it('admits a recorded waiver then refuses after a later WITHDRAWN request is appended', async () => {
    const dir = nodeFs.mkdtempSync(join(process.env.TMPDIR, 'waiver-revocation-'));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const waiverStore = join(dir, 'store.jsonl'), waiverRequests = join(dir, 'requests.jsonl');
      nodeFs.writeFileSync(waiverStore, JSON.stringify({ ...allowed, actor: 'operator', quote: 'approved', at: '2026-11-17T12:00:00Z' }) + '\n');
      nodeFs.writeFileSync(waiverRequests, '');
      const make = () => auditedFixture('refuse', { ready: auditLines([ready]), waiverStore, waiverRequests });
      expect(await make().run()).toMatchObject({ ok: true, registered: true });
      nodeFs.appendFileSync(waiverRequests, JSON.stringify({ ref: BASE.branch, sha: SHA, ruling: 'WITHDRAWN', at: '2026-11-18T12:00:00Z' }) + '\n');
      expect(await make().run()).toMatchObject({ ok: false, registered: false, stopReason: 'no-ready' });
    } finally { warning.mockRestore(); nodeFs.rmSync(dir, { recursive: true, force: true }); }
  });

  it.each([
    ['unlisted', []],
    ['different ref', [{ ...allowed, ref: 'lane/other' }]],
    ['different sha', [{ ...allowed, sha: TREE }]],
    ['different ruling', [{ ...allowed, ruling: 'R999' }]],
    ['different findings', [{ ...allowed, findings: ['unrelated'] }]],
  ])('stops a %s WEAKENED record with no-ready before admission and without an exception warning', async (_, ruledWeakened) => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const f = auditedFixture('warn', { ready: auditLines([ready]), settings: { ruledWeakened } });
      expect(await f.run()).toMatchObject({ ok: false, registered: false, stopReason: 'no-ready', gate: null });
      expect(f.calls).toHaveLength(0);
      expect(warning.mock.calls.flat().join('\n')).not.toMatch(/RULED-WEAKENED EXCEPTION/);
    } finally { warning.mockRestore(); }
  });
});

describe('prototype-load canonical audit admission', () => {
  it('has no tool-file mode: admission always refuses without canonical evidence', () => {
    const shipped = JSON.parse(nodeFs.readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../settings/prototype-load.json'), 'utf8'));
    expect(shipped).not.toHaveProperty('canonicalAuditMode');
  });
  it.each([
    ['explicit warn', 'warn', [], 'no-record'],
    ['absent mode', undefined, [], 'no-record'],
    ['weakened in warn', 'warn', [auditRecord({ verdict: 'WEAKENED' })], 'weakened'],
    ['weakened with absent mode', undefined, [auditRecord({ verdict: 'WEAKENED' })], 'weakened'],
    ['unreadable in warn', 'warn', [], 'no-record', 'EACCES'],
    ['missing file with absent mode', undefined, [], 'no-record', 'ENOENT'],
  ])('%s refuses failed canonical evidence without warn fallback', async (_, mode, records, reason, auditReadError) => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const f = auditedFixture(mode, { audits: auditLines(records), auditReadError });
      expect(await f.run()).toMatchObject({ ok: false, registered: false, stopReason: 'no-canonical-audit', canonicalAudit: { mode: 'refuse', ok: false, reason } });
      expect(f.reads).toContain('/home/test/canonical-audits.jsonl');
      expect(warning).not.toHaveBeenCalled(); expect(mutations(f, 'add')).toHaveLength(0);
      expect(f.calls).toEqual([]);
    } finally { warning.mockRestore(); }
  });
  it.each([
    ['no records', [], 'no-record'],
    ['foreign question hash', [auditRecord({ questionHash: 'foreign-question' })], 'no-record'],
    ['other head', [auditRecord({ head: MERGE })], 'no-record'],
    ['invalid date', [auditRecord({ at: 'not-a-date' })], 'no-record'],
    ['latest record weakened', [auditRecord(), auditRecord({ at: '2026-10-21T12:00:00Z', verdict: 'WEAKENED' })], 'weakened'],
  ])('refuse stops before git or registration on %s and names the worker fallback', async (_, records, reason) => {
    const f = auditedFixture('refuse', { audits: auditLines(records) });
    const out = await f.run();
    expect(out).toMatchObject({ ok: false, registered: false, stopReason: 'no-canonical-audit',
      canonicalAudit: { mode: 'refuse', ok: false, reason } });
    expect(out.fallback).toContain(`node scripts/operations/run.mjs codex-audit --base=origin/main --head=${SHA}`);
    expect(f.calls).toEqual([]);
    expect(f.records[0]).toMatchObject({ stopReason: 'no-canonical-audit' });
  });
  it.each(['ENOENT', 'EACCES', 'EIO'])('refuse fails closed on unreadable audit records (%s)', async auditReadError => {
    const f = auditedFixture('refuse', { auditReadError });
    const out = await f.run();
    expect(out).toMatchObject({ ok: false, stopReason: 'no-canonical-audit',
      canonicalAudit: { mode: 'refuse', ok: false, reason: 'no-record' } });
    expect(out.fallback).toContain(`node scripts/operations/run.mjs codex-audit --base=origin/main --head=${SHA}`);
    expect(f.calls).toEqual([]);
  });
  it.each(['warn', 'refuse'])('%s accepts a canonical NOT WEAKENED audit read from the configured JSONL path', async mode => {
    const record = auditRecord();
    const f = auditedFixture(mode, { auditBaseInMain: TREE, audits: `malformed json\n${auditLines([record])}` });
    const out = await f.run();
    expect(out).toMatchObject({ ok: true, registered: true, canonicalAudit: { mode: 'refuse', ok: true } });
    expect(f.reads).toContain('/home/test/canonical-audits.jsonl');
    expect(mutations(f, 'add')).toHaveLength(1);
  });
  it('refuse rejects a pass whose base is not in origin/main (it audited only part of the change)', async () => {
    const f = auditedFixture('refuse', { audits: auditLines([auditRecord()]) });
    expect(await f.run()).toMatchObject({ stopReason: 'no-canonical-audit', canonicalAudit: { ok: false, reason: 'no-record' } });
    expect(mutations(f, 'add')).toHaveLength(0);
  });
  it('arguments cannot bypass missing readiness or canonical audits', async () => {
    const f = auditedFixture('refuse', { ready: '', auditReadError: 'EACCES' });
    expect(await f.run({ testsRun: 'fixture-green', audit: 'NOT WEAKENED' })).toMatchObject({ stopReason: 'no-canonical-audit', canonicalAudit: { mode: 'refuse', ok: false, reason: 'no-record' } });
    expect(f.reads).toContain('/home/test/canonical-audits.jsonl'); expect(f.calls).toEqual([]);
  });
  it('uses input.sha rather than a fixed or unrelated audit head', async () => {
    const f = auditedFixture('refuse', { sha: MERGE, audits: auditLines([auditRecord()]) });
    const out = await f.run();
    expect(out).toMatchObject({ stopReason: 'no-canonical-audit',
      canonicalAudit: { mode: 'refuse', ok: false, reason: 'no-record' } });
    expect(out.fallback).toContain(`--head=${MERGE}`);
    expect(f.calls).toEqual([]);
  });
  it.each(['invalid', '', null, false, 0, {}, { nested: {} }, { nested: 'warn' }, [], ['warn']].map(mode => [mode]))('unknown mode %j is treated as refuse', async mode => {
    const f = auditedFixture(mode);
    const out = await f.run();
    expect(out).toMatchObject({ ok: false, stopReason: 'no-canonical-audit',
      canonicalAudit: { mode: 'refuse', ok: false, reason: 'no-record' } });
    expect(out.fallback).toContain(`node scripts/operations/run.mjs codex-audit --base=origin/main --head=${SHA}`);
    expect(f.calls).toEqual([]);
  });
  it.each([
    ['platform empty object', {}, undefined, 'refuse'],
    ['platform nested empty object', { nested: {} }, undefined, 'refuse'],
    ['platform nested warn', { nested: 'warn' }, undefined, 'refuse'],
    ['platform array', [], undefined, 'refuse'],
    ['platform refuse', 'refuse', undefined, 'refuse'],
    ['tool empty object over platform warn', 'warn', {}, 'refuse'],
    ['tool empty object over platform refuse', 'refuse', {}, 'refuse'],
    ['explicit tool warn over invalid platform', {}, 'warn', 'refuse'],
    ['explicit tool refuse over invalid platform', {}, 'refuse', 'refuse'],
  ])('%s preserves scalar mode precedence', async (_, platformMode, toolMode, expectedMode) => {
    const f = auditedFixture(toolMode, {
      env: { WE_PLATFORM_PREFERENCES_FILE: '/home/test/platform-preferences.json' },
      platformSettings: { canonicalAuditMode: platformMode },
    });
    const out = await f.run();
    expect(out.canonicalAudit).toMatchObject({ mode: expectedMode, ok: false, reason: 'no-record' });
    if (expectedMode === 'refuse') {
      expect(out).toMatchObject({ ok: false, registered: false, stopReason: 'no-canonical-audit' });
      expect(f.calls).toEqual([]);
    } else {
      expect(out).toMatchObject({ ok: true, registered: true });
    }
  });
});
describe('default combined-tree test proof', () => {
  const limits = { waitMs: 1234, timeoutMs: 5678, maxBuffer: 4096 };
  const report = { success: true, numFailedTests: 0, numFailedTestSuites: 0,
    numPassedTests: 3, numPendingTests: 2, numTodoTests: 1, numTotalTests: 5, testResults: [
      { name: 'one.test.mjs', status: 'passed', assertionResults: [{ status: 'passed' }, { status: 'skipped' }, { status: 'todo' }] },
      { name: 'two.test.mjs', status: 'passed', assertionResults: [{ status: 'passed' }, { status: 'passed' }] },
    ] };
  async function runReport(value, { missing = false, failure, cleanupRemains = false, env = {}, sourceFiles, changedFiles, runTests, mergeConflict = false, unreadable = false } = {}) {
    const worktree = '/tmp/prototype-combined-proof';
    const sources = new Map(sourceFiles || [['one.test.mjs', ''], ['two.test.mjs', '']]);
    let reportPath;
    let selectedTests = [];
    const fs = {
      mkdtempSync: () => worktree, existsSync: vi.fn((path) => path === worktree && cleanupRemains), rmSync: vi.fn(),
      readFileSync: vi.fn((path) => {
        if (path === reportPath) {
          if (missing) throw new Error('missing report');
          const reported = typeof value === 'function' ? value(selectedTests) : value;
          return typeof reported === 'string' ? reported : JSON.stringify(reported);
        }
        if (unreadable) throw new Error('permission denied');
        const source = sources.get(path.slice(worktree.length + 1));
        if (source === undefined) throw new Error('unexpected read');
        return source;
      }),
    };
    const exec = vi.fn((command, args) => {
      if (command === 'node') {
        selectedTests = args.filter(arg => sources.has(arg));
        reportPath = args.find(arg => arg.startsWith('--outputFile='))?.slice('--outputFile='.length);
        if (failure) throw failure;
        runTests?.(selectedTests);
        return ''; // Exit zero alone proves nothing.
      }
      if (args[0] === '-C' || args[0] === 'rev-parse') return SHA;
      if (['fetch', 'merge-base', 'worktree'].includes(args[0])) return '';
      if (args[0] === 'merge-tree') {
        if (mergeConflict) throw Object.assign(new Error('merge conflict'), { status: 1 });
        return TREE;
      }
      if (args[0] === 'commit-tree') return MERGE;
      if (args[0] === 'ls-files') return [...sources.keys()].join('\0') + '\0';
      throw new Error('unexpected command');
    });
    const result = await defaultDeps().combinedTest({ clone: '/fixture/clone', candidateSha: SHA,
      changedFiles: changedFiles ?? [...sources.keys()], refs: ['lane/old'] }, { exec, fs, env, settings: { combinedTest: limits } });
    return { result, exec, fs, worktree, reportPath };
  }
  it.each(Object.keys(limits).flatMap(key => [0, -1, 1.5].map(value => [key, value])))(
    'rejects invalid %s=%s before spawning anything', async (key, value) => {
      const exec = vi.fn();
      await expect(defaultDeps().combinedTest({}, { exec, fs: {}, env: {},
        settings: { combinedTest: { ...limits, [key]: value } } })).rejects.toThrow(`invalid combinedTest.${key}`);
      expect(exec).not.toHaveBeenCalled();
    });
  it('refuses a real combined-tree merge conflict without spawning tests', async () => {
    const { result, exec } = await runReport(report, { mergeConflict: true });
    expect(result).toEqual({ ok: false, reason: 'combined-merge-conflict' });
    expect(exec.mock.calls.some(([command]) => command === 'node')).toBe(false);
  });
  it('refuses zero related tests without spawning tests', async () => {
    const { result, exec } = await runReport(report, { sourceFiles: [['source.mjs', '']] });
    expect(result).toMatchObject({ ok: false, reason: 'no-related-tests', testCount: 0 });
    expect(exec.mock.calls.some(([command]) => command === 'node')).toBe(false);
  });
  it('throws sources incomplete for unreadable tracked sources before spawning tests', async () => {
    await expect(runReport(report, { unreadable: true })).rejects.toThrow('sources incomplete');
  });
  it.each(['file', 'symlink', 'directory', 'fresh'])('requires a report from this invocation (report fixture: %s)', async (kind) => {
    const fs = defaultDeps().fs;
    const root = fs.mkdtempSync(join(tmpdir(), 'prototype-report-freshness-'));
    const worktree = join(root, 'worktree');
    const reportPath = join(worktree, '.prototype-vitest-results.json');
    const oldReport = join(root, 'old-report.json');
    const passingReport = JSON.stringify({ success: true, numFailedTests: 0, numFailedTestSuites: 0,
      numPassedTests: 1, numPendingTests: 0, numTodoTests: 0, numTotalTests: 1,
      testResults: [{ name: 'one.test.mjs', status: 'passed', assertionResults: [{ status: 'passed' }] }] });
    fs.mkdirSync(worktree);
    fs.writeFileSync(oldReport, passingReport);
    const exec = vi.fn((command, args) => {
      if (command === 'node') {
        if (kind === 'fresh') fs.writeFileSync(reportPath, passingReport);
        return ''; // Other cases model config exiting zero without writing a report.
      }
      if (args[0] === 'worktree' && args[1] === 'add') {
        fs.writeFileSync(join(worktree, 'one.test.mjs'), kind === 'fresh' ? '' : "throw new Error('test must fail');");
        fs.writeFileSync(join(worktree, 'vitest.config.mjs'), kind === 'fresh' ? '' : 'process.exit(0);');
        if (kind === 'symlink') fs.symlinkSync(oldReport, reportPath);
        else if (kind === 'directory') fs.mkdirSync(reportPath);
        else fs.writeFileSync(reportPath, passingReport);
        return '';
      }
      if (args[0] === '-C' || args[0] === 'rev-parse') return SHA;
      if (['fetch', 'merge-base', 'worktree'].includes(args[0])) return '';
      if (args[0] === 'merge-tree') return TREE;
      if (args[0] === 'commit-tree') return MERGE;
      if (args[0] === 'ls-files') return 'one.test.mjs\0vitest.config.mjs\0.prototype-vitest-results.json\0';
      throw new Error('unexpected command');
    });
    try {
      const result = await defaultDeps().combinedTest({ clone: '/fixture/clone', candidateSha: SHA,
        refs: ['lane/old'] }, { exec, fs: { ...fs, mkdtempSync: () => worktree }, env: {},
        settings: { combinedTest: limits } });
      expect(result).toMatchObject(kind === 'fresh' ? { ok: true, result: '1 passed, 0 skipped' }
        : { ok: false, reason: kind === 'directory' ? 'tests-failed' : 'tests-unproven' });
      if (kind === 'directory') expect(exec.mock.calls.some(([command]) => command === 'node')).toBe(false);
      const loader = fixture({ list: ['lane/old'], conflicts: ['lane/old'], combinedTest: result });
      expect((await loader.run()).ok).toBe(kind === 'fresh');
      if (kind !== 'fresh') {
        expect(mutations(loader, 'add')).toEqual([]);
        expect(mutations(loader, 'remove')).toEqual([]);
      }
      expect(fs.existsSync(worktree)).toBe(false);
      expect(fs.readFileSync(oldReport, 'utf8')).toBe(passingReport);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
  it('refuses combined evidence when an unimported filesystem-dependent test fails', async () => {
    const root = mkdtempSync(join(tmpdir(), 'prototype-fs-dependency-'));
    const combination = `const { readFileSync } = require('node:fs');
      const enabled = name => JSON.parse(readFileSync(require('node:path').join(root, name), 'utf8')).enabled;
      if (enabled('a.json') && enabled('b.json')) throw new Error('both enabled');`;
    const runCombination = () => runInNewContext(combination, { root, require: createRequire(import.meta.url) }, { timeout: 1000 });
    const writeConfig = (a, b) => {
      writeFileSync(join(root, 'a.json'), JSON.stringify({ enabled: a }));
      writeFileSync(join(root, 'b.json'), JSON.stringify({ enabled: b }));
    };
    try {
      for (const [a, b] of [[true, false], [false, true]]) {
        writeConfig(a, b);
        expect(runCombination).not.toThrow(); // Each branch alone passes.
      }
      writeConfig(true, true);
      expect(runCombination).toThrow('both enabled');
      const { result, exec } = await runReport({ success: true, numFailedTests: 0, numFailedTestSuites: 0,
        numPassedTests: 1, numPendingTests: 0, numTodoTests: 0, numTotalTests: 1,
        testResults: [{ name: 'shared.test.mjs', status: 'passed', assertionResults: [{ status: 'passed' }] }] }, {
        sourceFiles: [['shared.mjs', 'export const shared = true;'], ['shared.test.mjs', "import './shared.mjs';"],
          ['a.json', '{"enabled":true}'], ['b.json', '{"enabled":true}'], ['combination.test.mjs', combination]],
        changedFiles: ['shared.mjs', 'a.json', 'b.json'],
        runTests: tests => {
          if (tests.includes('combination.test.mjs')) {
            try { runCombination(); }
            catch (error) { throw Object.assign(error, { status: 1, stderr: error.message }); }
          }
        },
      });
      expect(result).toMatchObject({ ok: false, reason: 'tests-failed' });
      expect(exec.mock.calls.find(([command]) => command === 'node')[1]).toContain('combination.test.mjs');
      const loader = fixture({ list: ['lane/old'], conflicts: ['lane/old'], combinedTest: result });
      expect(await loader.run()).toMatchObject({ ok: false, stopReason: 'stale-registration', staleTolerated: [] });
      expect(mutations(loader, 'add')).toEqual([]);
      expect(mutations(loader, 'remove')).toEqual([]);
      expect(loader.records[0]).toMatchObject({ ok: false, stopReason: 'stale-registration' });
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  const passingReport = tests => ({ success: true, numFailedTests: 0, numFailedTestSuites: 0,
    numPassedTests: tests.length, numPendingTests: 0, numTodoTests: 0, numTotalTests: tests.length,
    testResults: tests.map(name => ({ name, status: 'passed', assertionResults: [{ status: 'passed' }] })) });
  it('requires all tracked test suffixes even with no static import edges or changed tests', async () => {
    const tests = ['mjs', 'cjs', 'js', 'jsx', 'ts', 'tsx', 'mts', 'cts'].map(ext => `indirect.test.${ext}`).sort();
    const { result, exec } = await runReport(passingReport, {
      sourceFiles: [['source.mjs', ''], ...tests.map(file => [file, ''])], changedFiles: ['source.mjs'],
    });
    expect(result).toMatchObject({ ok: true, testCount: tests.length });
    expect(exec.mock.calls.find(([command]) => command === 'node')[1].slice(-tests.length)).toEqual(tests);
  });
  it('refuses a passing report that omits an unimported tracked test', async () => {
    const { result } = await runReport(passingReport(['one.test.mjs']), { changedFiles: ['one.test.mjs'] });
    expect(result).toMatchObject({ ok: false, reason: 'tests-unproven', testCount: 2 });
  });
  it.each([0, 1])('bounds the complete inventory even when no imports reveal its tests (over limit: %s)', async extra => {
    const { MAX_RELATED_TARGETS } = await import('../../lib/verify-lane-gate.mjs');
    const tests = Array.from({ length: MAX_RELATED_TARGETS + extra }, (_, i) => `indirect-${i}.test.mjs`);
    const { result, exec, fs, worktree } = await runReport(passingReport, {
      sourceFiles: [['source.mjs', ''], ...tests.map(file => [file, ''])], changedFiles: ['source.mjs'],
    });
    if (extra) {
      expect(result).toMatchObject({ ok: false, reason: 'related-tests-truncated', testCount: 0,
        result: expect.stringContaining('Rebase and retest the overlapping refs') });
      expect(exec.mock.calls.some(([command]) => command === 'node')).toBe(false);
    } else expect(result).toMatchObject({ ok: true, testCount: MAX_RELATED_TARGETS });
    expect(fs.rmSync).toHaveBeenCalledWith(worktree, { recursive: true, force: true });
  });
  it('drops credentials only from the tests child and preserves ordinary and NODE_* variables', async () => {
    const safe = { PATH: '/bin', HOME: '/home/test', TMPDIR: '/tmp', USER: 'tester', NODE_OPTIONS: '--no-warnings', NODE_ENV: 'test' };
    const secrets = { SSH_AUTH_SOCK: '/agent', GIT_ASKPASS: '/askpass', GIT_SSH_COMMAND: 'ssh', GH_TOKEN: 'gh',
      GITHUB_TOKEN: 'github', SERVICE_TOKEN: 'token', SERVICE_SECRET: 'secret', SERVICE_KEY: 'key', NODE_API_KEY: 'key' };
    const env = { ...safe, ...secrets };
    const { exec } = await runReport(report, { env });
    expect(exec.mock.calls.find(([command]) => command === 'node')[2].env).toEqual(safe);
    for (const [command, , options] of exec.mock.calls) if (command === 'git') expect(options.env).toEqual(env);
  });
  it('requires positive JSON proof and reports passed and skipped test counts', async () => {
    const { result, exec, fs, worktree, reportPath } = await runReport(report);
    expect(result).toMatchObject({ ok: true, testCount: 2, result: '3 passed, 2 skipped' });
    const [, args, options] = exec.mock.calls.find(([command]) => command === 'node');
    expect(args.slice(args.indexOf('vitest'))).toEqual(['vitest', 'run', '--reporter=json',
      `--outputFile=${reportPath}`, '--testTimeout=30000', '--hookTimeout=60000', '--teardownTimeout=10000',
      'one.test.mjs', 'two.test.mjs']);
    expect(reportPath.startsWith(worktree + '/')).toBe(true);
    expect(fs.readFileSync).toHaveBeenCalledWith(reportPath, 'utf8');
    expect(args.slice(0, args.indexOf('--'))).toContain(`--ceiling-ms=${limits.timeoutMs}`);
    expect(options).toMatchObject({ cwd: worktree, timeout: limits.timeoutMs, maxBuffer: limits.maxBuffer, shell: false,
      killSignal: 'SIGTERM' });
    expect(fs.rmSync).toHaveBeenCalledWith(worktree, { recursive: true, force: true });
  });
  it('accepts actual Vitest JSON containing skipped and todo tests', async () => {
    // Serialized by Vitest 3.2.4 JsonReporter.onFinished with pass/skip/todo task
    // records (the todo has result.state=skip). No test runner is spawned here.
    // Source: https://github.com/vitest-dev/vitest/blob/v3.2.4/packages/vitest/src/node/reporters/json.ts
    const json = `{
      "numTotalTestSuites": 2, "numPassedTestSuites": 2, "numFailedTestSuites": 0, "numPendingTestSuites": 0,
      "numTotalTests": 5, "numPassedTests": 3, "numFailedTests": 0, "numPendingTests": 2, "numTodoTests": 1,
      "snapshot": {}, "startTime": 0, "success": true,
      "testResults": [
        {"assertionResults": [
          {"ancestorTitles": [],"fullName": "case 0","status": "passed","title": "case 0","duration": 0,"failureMessages": [],"meta": {}},
          {"ancestorTitles": [],"fullName": "case 1","status": "skipped","title": "case 1","duration": 0,"failureMessages": [],"meta": {}},
          {"ancestorTitles": [],"fullName": "case 2","status": "skipped","title": "case 2","duration": 0,"failureMessages": [],"meta": {}}
        ], "startTime": 0, "endTime": 0, "status": "passed", "message": "", "name": "one.test.mjs"},
        {"assertionResults": [
          {"ancestorTitles": [],"fullName": "case 0","status": "passed","title": "case 0","duration": 0,"failureMessages": [],"meta": {}},
          {"ancestorTitles": [],"fullName": "case 1","status": "passed","title": "case 1","duration": 0,"failureMessages": [],"meta": {}}
        ], "startTime": 0, "endTime": 0, "status": "passed", "message": "", "name": "two.test.mjs"}
      ]
    }`;
    expect(JSON.parse(json)).toMatchObject({ numPendingTests: 2, numTodoTests: 1, numTotalTests: 5 });
    expect((await runReport(json)).result).toMatchObject({ ok: true, testCount: 2, result: '3 passed, 2 skipped' });
  });
  it('accepts separately reported todo assertions without double-counting the summary', async () => {
    expect((await runReport({ ...report, numPendingTests: 1 })).result)
      .toMatchObject({ ok: true, testCount: 2, result: '3 passed, 2 skipped' });
  });
  it('rejects a todo count larger than all skipped assertions in reporter output', async () => {
    const value = structuredClone(report);
    value.testResults[0].assertionResults[2].status = 'skipped';
    value.numTodoTests = 3;
    expect((await runReport(value)).result).toMatchObject({ ok: false, reason: 'tests-unproven' });
  });
  it('accepts absolute worktree file names and reordered results', async () => {
    const value = { ...report, testResults: [...report.testResults].reverse().map(file => ({
      ...file, name: `/tmp/prototype-combined-proof/${file.name}`,
    })) };
    expect((await runReport(value)).result.ok).toBe(true);
  });
  it.each([
    ['wrong file', files => { files[1].name = 'other.test.mjs'; }],
    ['duplicate file', files => { files[1].name = files[0].name; }],
    ['outside worktree', files => { files[1].name = '../two.test.mjs'; }],
    ['missing name', files => { delete files[1].name; }],
    ['missing file status', files => { delete files[1].status; }],
    ['failed file status', files => { files[1].status = 'failed'; }],
    ['skipped file status', files => { files[1].status = 'skipped'; }],
    ['missing assertions', files => { delete files[1].assertionResults; }],
    ['empty assertions', files => { files[1].assertionResults = []; }],
    ['failed assertion with green counts', files => { files[1].assertionResults.push({ status: 'failed' }); }],
    ['unknown assertion status', files => { files[1].assertionResults.push({ status: 'unknown' }); }],
    ['null assertion', files => { files[1].assertionResults.push(null); }],
    ['skipped-only file despite overall passes', files => { files[1].assertionResults = [{ status: 'skipped' }, { status: 'todo' }]; }],
    ['null file', files => { files[1] = null; }],
  ])('rejects %s in fake JSON despite green aggregate counts', async (_name, mutate) => {
    const value = structuredClone(report);
    mutate(value.testResults);
    const { result, fs, worktree } = await runReport(value);
    expect(result).toMatchObject({ ok: false, reason: 'tests-unproven' });
    expect(fs.existsSync).toHaveBeenCalledWith(worktree);
    expect(result.result).toContain('temp worktree removed');
  });
  it.each(['numPassedTests', 'numFailedTests', 'numPendingTests', 'numTodoTests', 'numTotalTests'])(
    'fails closed on missing or invalid %s without unknown counts', async (key) => {
      for (const invalid of [undefined, null, '0', -1, 0.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1]) {
        const value = { ...report, [key]: invalid };
        const { result } = await runReport(value);
        expect(result).toMatchObject({ ok: false, reason: 'tests-unproven' });
        expect(result.result).not.toContain('unknown');
      }
    },
  );
  it.each([
    ['passed', { numPassedTests: 4, numTotalTests: 6 }],
    ['pending', { numPendingTests: 3, numTotalTests: 6 }],
    ['todo', { numTodoTests: 2, numTotalTests: 6 }],
    ['total', { numTotalTests: 6 }],
    ['balanced pending/todo', { numPendingTests: 0, numTodoTests: 2 }],
  ])('rejects %s counts inconsistent with individual assertions', async (_name, counts) => {
    const { result } = await runReport({ ...report, ...counts });
    expect(result).toMatchObject({ ok: false, reason: 'tests-unproven' });
    expect(result.result).toContain('counts mismatch');
  });
  it.each(['', ' ', '\n', '"', "'", '(', ')', ':', '='])(
    'redacts arbitrary absolute paths from failed-run output after %j', async (prefix) => {
      const { result } = await runReport(report, { failure: Object.assign(new Error('runner failed'), {
        status: 1, stderr: `${prefix}/srv/x/y ${prefix}/mnt/a/b`,
      }) });
      expect(result).toMatchObject({ ok: false, reason: 'tests-failed' });
      expect(result.result).not.toMatch(/\/srv\/x\/y|\/mnt\/a\/b/);
      expect(result.result).toContain(`${prefix}<path> ${prefix}<path>`);
    },
  );
  it.each(['[', ']', ',', '{', '}', ';', '!', '?', '+', '-', '@', '#', '$', '%', '&', '*', '/', '\\', '|', '~', '`'])(
    'preserves legacy delimiter %j redaction in persisted failed-run output', async (prefix) => {
      const raw = `${prefix}/home/fixture/secret.txt] ${prefix}/srv/x/y ${prefix}/mnt/a/b`;
      const { result } = await runReport(report, { failure: Object.assign(new Error('runner failed'), {
        status: 1, stderr: raw,
      }) });
      expect(result).toMatchObject({ ok: false, reason: 'tests-failed' });
      expect(result.result.match(/<path>/g)).toHaveLength(3);
      const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'], combinedTest: result });
      const loaded = await f.run();
      expect(loaded).toMatchObject({ ok: false, stopReason: 'stale-registration', staleTolerated: [] });
      for (const output of [result, loaded, ...f.records]) {
        expect(JSON.stringify(output)).not.toMatch(/\/home\/fixture\/secret\.txt|\/srv\/x\/y|\/mnt\/a\/b/);
      }
      expect(mutations(f, 'add')).toEqual([]);
      expect(mutations(f, 'remove')).toEqual([]);
    },
  );
  it('redacts ANSI-prefixed and single-component absolute paths from failed-run output', async () => {
    const { result } = await runReport(report, { failure: Object.assign(new Error('runner failed'), { status: 1, stderr: '\u001b[31m/srv/private/file and /secret end' }) });
    expect(result.result).not.toMatch(/srv|private\/file|\/secret/);
    expect(result.result).not.toMatch(/\u001b/);
  });
  it('redacts home and other absolute paths from failed-run output', async () => {
    const { result } = await runReport(report, { failure: Object.assign(new Error('runner failed'), { status: 1, stderr: 'at /Users/fixture/secret/dir/file.mjs:3 and /private/var/x/y' }) });
    expect(result.result).not.toMatch(/\/Users\/fixture|\/private\/var/);
    expect(result.result).toContain('<path>');
  });
  it.each([
    ['timeout', { code: 'ETIMEDOUT', status: null, signal: 'SIGTERM' }],
    ['nonzero exit', { status: 1, stderr: 'failed' }],
    ['output overflow', { code: 'ENOBUFS', status: null }],
    ['spawn failure', { code: 'ENOENT' }],
  ])('verifies cleanup after %s and reports descendant ownership only as information', async (_name, failure) => {
    const { result, fs, exec, worktree } = await runReport(report, { failure: Object.assign(new Error('runner failed'), failure) });
    expect(result).toMatchObject({ ok: false, reason: 'tests-failed' });
    expect(exec.mock.calls.some(([cmd, args]) => cmd === 'git' && args.join(' ') === `worktree remove --force ${worktree}`)).toBe(true);
    expect(fs.rmSync).toHaveBeenCalledWith(worktree, { recursive: true, force: true });
    expect(fs.existsSync).toHaveBeenCalledWith(worktree);
    expect(result.result).toContain('temp worktree removed');
    expect(result.result).toContain('child processes may outlive the timeout; heavy-admission owns them');
  });
  it('refuses unverifiable cleanup with an operator recovery instruction', async () => {
    await expect(runReport(report, { failure: Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }), cleanupRemains: true }))
      .rejects.toThrow('cleanup unproven; remove the temporary worktree and retry');
  });
  it.each([
    ['missing JSON', report, { missing: true }], ['unparseable JSON', '{bad'],
    ['null JSON', 'null'], ['skipped-only', { ...report, numPassedTests: 0 }],
    ['unsuccessful run', { ...report, success: false }], ['missing success', { ...report, success: undefined }],
    ['failed tests', { ...report, numFailedTests: 1 }], ['failed suites', { ...report, numFailedTestSuites: 1 }],
    ['missing counts', { success: true, testResults: [{}, {}] }],
    ['missing results', { ...report, testResults: undefined }],
    ['too few files', { ...report, testResults: [{}] }], ['too many files', { ...report, testResults: [{}, {}, {}] }],
  ])('fails closed on exit zero with %s', async (_name, value, options) => {
    const { result, fs, worktree } = await runReport(value, options);
    expect(result).toMatchObject({ ok: false, reason: 'tests-unproven', testCount: 2 });
    expect(result.result).toMatch(/passed.*skipped/);
    expect(result.result).not.toContain('unknown');
    expect(result.result.length).toBeLessThanOrEqual(300);
    expect(fs.rmSync).toHaveBeenCalledWith(worktree, { recursive: true, force: true });
  });
});

describe('prototype-load', () => {
  it.each([
    ['missing', ''],
    ['weakened', JSON.stringify({ ref: BASE.branch, sha: SHA, tests: 'green', audit: 'WEAKENED' })],
  ])('no-ready: %s stops before git and records', async (_, ready) => {
    const f = fixture({ ready, testCheck: async () => null }); expect((await f.run()).stopReason).toBe('no-ready');
    expect(f.calls).toHaveLength(ready ? 0 : 2); expect(f.records[0].stopReason).toBe('no-ready');
  });
  it('reports sha-not-branch-tip for the waiver-store SHA after passing CI and audit', async () => {
    const sha = '71e7a2a4cca30e5d2980a39657e33431d10f4c26';
    const tip = '9e4265deac224fa579703f2c8c76324c0d114e3a';
    const f = fixture({ sha, tip });
    expect(await f.run({ branch: 'lane/waiver-store', dryRun: true })).toMatchObject({
      ok: false, stopReason: 'no-ready', detail: 'sha-not-branch-tip',
      canonicalAudit: { ok: true }, gate: { reason: 'sha-not-branch-tip', tip },
      fallback: expect.stringContaining(tip),
    });
    expect(f.readyWrites).toEqual([]);
    expect(mutations(f, 'add')).toHaveLength(0);
  });
  it('names an unreadable branch-tip refresh after passing CI', async () => {
    const f = fixture({ staleFetchFails: BASE.branch });
    expect(await f.run()).toMatchObject({ stopReason: 'no-ready', detail: 'branch-tip-unreadable', fallback: expect.any(String) });
    expect(f.readyWrites).toEqual([]);
    expect(mutations(f, 'add')).toHaveLength(0);
  });
  it('no-ready: a record for another sha is not evidence about this head, so the check-run path decides', async () => {
    // Was pinned as a zero-call refusal (PR #6610 review): that stranded every iterated branch after its first load.
    const stale = JSON.stringify({ ref: BASE.branch, sha: TREE, tests: 'green', audit: 'NOT WEAKENED' });
    const f = fixture({ ready: stale, testCheck: async () => null });
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'no-ready', detail: 'no-passing-test-check' });
    expect(f.calls).toHaveLength(2); expect(f.readyWrites).toEqual([]);
  });
  it('refuses explicit tests-run and NOT WEAKENED without a passing check-run', async () => {
    const f = fixture({ ready: '', testCheck: async () => null }); expect((await f.run({ testsRun: 'test-1', audit: 'not weakened' })).ok).toBe(false);
  });
  it('refuses a branch tip mismatch before main checks', async () => {
    const f = fixture({ tip: TREE }); const r = await f.run(); expect(r.gate.reason).toBe('sha-not-branch-tip'); expect(r).toMatchObject({ stopReason: 'no-ready', detail: 'sha-not-branch-tip', fallback: expect.stringContaining('branch tip') }); expect(f.calls).toHaveLength(4);
  });
  it.each(['lane/../x', '-danger', 'lane/x.lock', 'main'])('bad-input: refuses unsafe ref %s', async (branch) => {
    const f = fixture(); expect((await f.run({ branch })).stopReason).toBe('bad-input'); expect(f.calls).toHaveLength(0);
  });
  it('bad-input: malformed sha records refusal', async () => { const f = fixture(); expect((await f.run({ sha: 'short' })).stopReason).toBe('bad-input'); expect(f.records).toHaveLength(1); });
  it.each([[null, 'lane/new-m1'], [`${SHA}\trefs/heads/lane/new-m1\n`, 'lane/new-m2']])('clean behind-main merge publishes next suffix', async (remote, ref) => {
    const f = fixture({ behind: true, remote }); const r = await f.run(); expect(r.ok).toBe(true); expect(r.effectiveRef).toBe(ref); expect(r.effectiveSha).toBe(MERGE);
    expect(f.calls.find((c) => c.args[0] === 'push').args).toEqual(['push', 'origin', `${MERGE}:refs/heads/${ref}`]);
  });
  it('behind-main-conflict names paths and never registers', async () => {
    const f = fixture({ behind: true, mergeConflict: true }); const r = await f.run(); expect(r.stopReason).toBe('behind-main-conflict'); expect(r.mainCheck.files).toEqual(['x']); expect(mutations(f, 'add')).toHaveLength(0);
  });
  it('reverts-main catches outside paths before push or check', async () => {
    const f = fixture({ behind: true, diff: 'M\0x\0D\0main-fix\0' }); const r = await f.run(); expect(r.stopReason).toBe('reverts-main'); expect(r.offendingPaths).toEqual(['main-fix']); expect(f.calls.some((c) => c.cmd === 'node' || c.args[0] === 'push')).toBe(false);
  });
  it.each([false, true])('stale-registration names blocker and stops before add (candidate conflict: %s)', async (candidateConflict) => {
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old', ...(candidateConflict ? [BASE.branch] : [])] }); const r = await f.run(); expect(r.stopReason).toBe('stale-registration'); expect(r.message).toBe(`stale-registration: lane/old (${candidateConflict ? 'candidate-not-clean' : 'overlap-with-candidate: x; combined-tests-failed: tests-failed'})`); expect(mutations(f, 'add')).toHaveLength(0);
  });
  it('tolerates a pre-existing stale ref when the candidate is clean and file-disjoint', async () => {
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'], checkFiles: { 'lane/old': ['old-only.mjs'] }, staleChanged: { 'lane/old': 'M\0old-only.mjs\0' } });
    const r = await f.run();
    expect(r.check).toMatchObject({ ok: true, clean: true });
    expect(r.mainCheck.effectivePaths).toEqual(['x']);
    expect(r.staleChecks['lane/old']).toMatchObject({ ok: true, clean: false, files: ['old-only.mjs'] });
    expect(r).toMatchObject({ ok: true, registered: true, adopted: true, stopReason: null, stale: ['lane/old'], contained: [] });
    expect(r.staleTolerated).toEqual([{ ref: 'lane/old', landedByContent: false, why: expect.stringMatching(/\S/) }]);
    expect(mutations(f, 'add')).toHaveLength(1);
    expect(mutations(f, 'remove')).toEqual([]);
    expect(f.records).toHaveLength(1);
    expect(f.records[0]).toMatchObject({ ok: true, staleTolerated: r.staleTolerated });
  });
  it('refuses a stale ref whose changed files overlap the candidate files', async () => {
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'], checkFiles: { 'lane/old': ['old-only.mjs', 'x'] }, staleChanged: { 'lane/old': 'M\0old-only.mjs\0' } });
    const r = await f.run();
    expect(r).toMatchObject({ ok: false, stopReason: 'stale-registration', blocking: ['lane/old'], blockingReasons: { 'lane/old': 'overlap-with-candidate: x; combined-tests-failed: tests-failed' } });
    expect(r.message).toMatch(/^stale-registration: lane\/old/);
    expect(r.message).toContain('overlap-with-candidate: x; combined-tests-failed: tests-failed');
    expect(mutations(f, 'add')).toEqual([]);
  });
  it('refuses a stale ref whose non-conflicting changed file overlaps the candidate', async () => {
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'], checkFiles: { 'lane/old': ['old-only.mjs'] },
      staleChanged: { 'lane/old': 'M\0old-only.mjs\0M\0x\0' } });
    const r = await f.run();
    expect(r.staleChecks['lane/old'].files).toEqual(['old-only.mjs']);
    expect(r).toMatchObject({ ok: false, stopReason: 'stale-registration', blocking: ['lane/old'], blockingReasons: { 'lane/old': 'overlap-with-candidate: x; combined-tests-failed: tests-failed' } });
    expect(r.message).toContain('overlap-with-candidate: x; combined-tests-failed: tests-failed');
    expect(mutations(f, 'add')).toEqual([]);
    expect(mutations(f, 'remove')).toEqual([]);
  });
  it('allows an overlapping stale ref when combined-tree tests pass', async () => {
    const combinedTests = { command: 'fixture-related-tests', result: '2 passed', testCount: 2 };
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'],
      staleChanged: { 'lane/old': 'M\0z-old.mjs\0M\0x\0M\0a-old.mjs\0' },
      combinedTest: { ok: true, ...combinedTests } });
    const r = await f.run();
    expect(f.combinedTest).toHaveBeenCalledTimes(1);
    expect(f.combinedTest).toHaveBeenCalledWith({ clone: '/home/test/workspace/wev-control', candidateSha: SHA,
      changedFiles: ['a-old.mjs', 'x', 'z-old.mjs'], refs: ['lane/old'] });
    expect(r).toMatchObject({ ok: true, registered: true, adopted: true, stopReason: null, contained: [] });
    expect(r.combinedTests).toEqual(combinedTests);
    expect(r.staleTolerated).toEqual([{ ref: 'lane/old', landedByContent: false,
      why: expect.stringMatching(/combined/i), combinedTests }]);
    expect(mutations(f, 'add')).toHaveLength(1);
    expect(mutations(f, 'remove')).toEqual([]);
    expect(f.registrations.has('lane/old')).toBe(true);
    expect(f.records).toHaveLength(1);
    expect(f.records[0]).toMatchObject({ ok: true, combinedTests, staleTolerated: r.staleTolerated });
  });
  it('refuses an overlapping stale ref when combined-tree tests fail', async () => {
    for (const reason of ['tests-failed', 'combined-merge-conflict', 'no-related-tests', 'unrunnable']) {
      const combinedTests = { command: 'fixture-related-tests', result: 'no passing evidence', testCount: 0 };
      const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'],
        combinedTest: { ok: false, reason, ...combinedTests } });
      const r = await f.run();
      expect(f.combinedTest).toHaveBeenCalledTimes(1);
      expect(r).toMatchObject({ ok: false, registered: false, adopted: false, stopReason: 'stale-registration',
        blocking: ['lane/old'], blockingReasons: { 'lane/old': `overlap-with-candidate: x; combined-tests-failed: ${reason}` },
        combinedTests });
      expect(r.message).toBe(`stale-registration: lane/old (overlap-with-candidate: x; combined-tests-failed: ${reason})`);
      expect(r.staleTolerated).toEqual([]);
      expect(mutations(f, 'add')).toEqual([]);
      expect(mutations(f, 'remove')).toEqual([]);
      expect(f.records).toHaveLength(1);
      expect(f.records[0]).toMatchObject({ stopReason: 'stale-registration', combinedTests: r.combinedTests, staleTolerated: [] });
    }
  });
  it('blocks admission for truncated combined evidence when selected tests pass but an omitted related test fails', async () => {
    const { MAX_RELATED_TARGETS } = await import('../../lib/verify-lane-gate.mjs');
    const { buildReverseImportGraph, selectRelatedTests } = await import('../../lib/related-test-selection.mjs');
    const sources = new Map([
      ['x', ''], ['bridge.mjs', "import './x';"], ['deep.mjs', "import './bridge.mjs';"],
      ['omitted.test.mjs', "import './deep.mjs';"],
      ...Array.from({ length: MAX_RELATED_TARGETS }, (_, i) => [`passing-${i}.test.mjs`, "import './x';"]),
    ]);
    const reverse = buildReverseImportGraph({ files: [...sources.keys()], readFile: (file) => sources.get(file) });
    const selection = selectRelatedTests({ changedFiles: ['x'], reverse, maxTests: MAX_RELATED_TARGETS, maxDepth: 2 });
    expect(selection.status).toBe('selection-truncated');
    expect(selection.tests).toHaveLength(MAX_RELATED_TARGETS);
    expect(selection.tests).not.toContain('omitted.test.mjs');
    // Model the regression: the bounded subset passes, but complete evidence would fail.
    const testRunner = (tests) => {
      if (tests.includes('omitted.test.mjs')) throw Object.assign(new Error('omitted related regression'), { status: 1, stderr: 'omitted related regression' });
      return '';
    };
    expect(testRunner(selection.tests)).toBe('');
    expect(() => testRunner([...selection.tests, 'omitted.test.mjs'])).toThrow('omitted related regression');
    const queuedRun = vi.fn((args) => testRunner(args));
    const commands = [];
    const worktree = '/tmp/prototype-combined-fixture';
    const fs = {
      mkdtempSync: vi.fn(() => worktree), existsSync: () => false,
      readFileSync: (path) => {
        const file = path.slice(worktree.length + 1);
        if (!sources.has(file)) throw new Error(`unexpected read: ${file}`);
        return sources.get(file);
      },
      rmSync: vi.fn(),
    };
    const exec = (command, args) => {
      commands.push({ command, args });
      if (command === 'node') return queuedRun(args);
      if (args[0] === '-C') return SHA;
      if (args[0] === 'rev-parse') return SHA;
      if (args[0] === 'merge-base') return '';
      if (args[0] === 'fetch' || args[0] === 'worktree') return '';
      if (args[0] === 'merge-tree') return TREE;
      if (args[0] === 'commit-tree') return MERGE;
      if (args[0] === 'ls-files') return [...sources.keys()].join('\0') + '\0';
      throw new Error(`unexpected command: ${command} ${args}`);
    };
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'],
      combinedTest: (input) => defaultDeps().combinedTest(input, { exec, fs, env: {},
        settings: { combinedTest: { waitMs: 600000, timeoutMs: 1200000, maxBuffer: 16 * 1024 * 1024 } } }) });
    const result = await f.run();
    expect(result).toMatchObject({ ok: false, registered: false, adopted: false, stopReason: 'stale-registration',
      blocking: ['lane/old'], blockingReasons: { 'lane/old': 'overlap-with-candidate: x; combined-tests-failed: related-tests-truncated' },
      combinedTests: { testCount: 0, result: expect.stringContaining('Rebase and retest the overlapping refs') }, staleTolerated: [] });
    expect(queuedRun).not.toHaveBeenCalled();
    expect(commands).toContainEqual({ command: 'git', args: ['worktree', 'remove', '--force', worktree] });
    expect(fs.rmSync).toHaveBeenCalledWith(worktree, { recursive: true, force: true });
    expect(mutations(f, 'add')).toEqual([]);
    expect(mutations(f, 'remove')).toEqual([]);
    expect(f.registrations.has('lane/old')).toBe(true);
    expect(f.records[0]).toMatchObject({ ok: false, combinedTests: result.combinedTests });
  });
  it('blocks an overlapping ref absent from HEAD and candidate when its inclusion cannot be proved', async () => {
    const head = 'd'.repeat(40), staleTip = 'e'.repeat(40);
    const commands = [];
    // Even a passing runner cannot rescue a tree that excludes the registered work.
    const queuedRun = vi.fn(() => 'passed');
    const mkdtempSync = vi.fn();
    const exec = (command, args) => {
      commands.push({ command, args });
      if (command === 'node') return queuedRun(args);
      if (args[0] === '-C') return head;
      if (args[0] === 'fetch') return '';
      if (args[0] === 'rev-parse') return staleTip;
      if (args[0] === 'merge-base') throw Object.assign(new Error('registered work absent'), { status: 1 });
      // Without the containment guard, a conflicting inclusion would never be attempted.
      if (args[0] === 'merge-tree' && args.includes(staleTip)) throw Object.assign(new Error('registered changes conflict'), { status: 1 });
      if (args[0] === 'merge-tree') return TREE;
      throw new Error(`unexpected command: ${command} ${args}`);
    };
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'],
      combinedTest: (input) => defaultDeps().combinedTest(input, { exec, fs: { mkdtempSync }, env: {},
        settings: { combinedTest: { waitMs: 600000, timeoutMs: 1200000, maxBuffer: 16 * 1024 * 1024 } } }) });
    const result = await f.run();
    expect(result).toMatchObject({ ok: false, registered: false, adopted: false, stopReason: 'stale-registration',
      blocking: ['lane/old'], blockingReasons: { 'lane/old': 'overlap-with-candidate: x; combined-tests-failed: combined-ref-not-contained' },
      combinedTests: { testCount: 0, result: expect.stringContaining('Include its current tip in a tested replacement') }, staleTolerated: [] });
    expect(commands).toContainEqual({ command: 'git', args: ['fetch', 'origin', 'refs/heads/lane/old'] });
    expect(commands).toContainEqual({ command: 'git', args: ['rev-parse', '--verify', 'FETCH_HEAD^{commit}'] });
    expect(commands.filter(({ args }) => args[0] === 'merge-base').map(({ args }) => args)).toEqual([
      ['merge-base', '--is-ancestor', staleTip, head], ['merge-base', '--is-ancestor', staleTip, SHA],
    ]);
    expect(commands.filter(({ args }) => args[0] === '-C')).toEqual([
      { command: 'git', args: ['-C', '/home/test/workspace/wev-control', 'rev-parse', 'HEAD'] },
    ]);
    expect(mkdtempSync).not.toHaveBeenCalled();
    expect(queuedRun).not.toHaveBeenCalled();
    expect(mutations(f, 'add')).toEqual([]);
    expect(mutations(f, 'remove')).toEqual([]);
    expect(f.registrations.has('lane/old')).toBe(true);
    expect(f.records[0]).toMatchObject({ ok: false, combinedTests: result.combinedTests });
  });
  it('refuses an overlapping stale ref when combined-tree tests are unrunnable (throws)', async () => {
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'],
      combinedTest: () => { throw new Error('test runner unavailable'); } });
    const r = await f.run();
    expect(f.combinedTest).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ ok: false, registered: false, adopted: false, stopReason: 'stale-registration',
      blocking: ['lane/old'], blockingReasons: { 'lane/old': 'overlap-with-candidate: x; combined-tests-unrunnable: test runner unavailable' } });
    expect(r.message).toBe('stale-registration: lane/old (overlap-with-candidate: x; combined-tests-unrunnable: test runner unavailable)');
    expect(r.combinedTests).toEqual(expect.any(Object));
    expect(r.staleTolerated).toEqual([]);
    expect(mutations(f, 'add')).toEqual([]);
    expect(mutations(f, 'remove')).toEqual([]);
    expect(f.records).toHaveLength(1);
    expect(f.records[0]).toMatchObject({ stopReason: 'stale-registration', combinedTests: r.combinedTests, staleTolerated: [] });
  });
  it.each(['', ' ', '\n', '"', "'", '(', ')', ':', '='])(
    'redacts arbitrary absolute paths from thrown errors after %j in every persisted field', async (prefix) => {
      const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'],
        combinedTest: () => { throw new Error(`${prefix}/srv/x/y ${prefix}/mnt/a/b`); } });
      const result = await f.run();
      expect(result).toMatchObject({ ok: false, stopReason: 'stale-registration', staleTolerated: [] });
      expect(result.combinedTests.result.match(/<path>/g)).toHaveLength(2);
      for (const output of [result, ...f.records]) {
        expect(JSON.stringify(output)).not.toMatch(/\/srv\/x\/y|\/mnt\/a\/b/);
      }
      expect(mutations(f, 'add')).toEqual([]);
      expect(mutations(f, 'remove')).toEqual([]);
    },
  );
  it.each(['[', ']', ',', '{', '}', ';', '!', '?', '+', '-', '@', '#', '$', '%', '&', '*', '/', '\\', '|', '~', '`'])(
    'preserves legacy delimiter %j redaction in persisted thrown-error output', async (prefix) => {
      const raw = `${prefix}/home/fixture/secret.txt] ${prefix}/srv/x/y ${prefix}/mnt/a/b`;
      const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'],
        combinedTest: () => { throw new Error(raw); } });
      const result = await f.run();
      expect(result).toMatchObject({ ok: false, stopReason: 'stale-registration', staleTolerated: [] });
      expect(result.combinedTests.result.match(/<path>/g)).toHaveLength(3);
      for (const output of [result, ...f.records]) {
        expect(JSON.stringify(output)).not.toMatch(/\/home\/fixture\/secret\.txt|\/srv\/x\/y|\/mnt\/a\/b/);
      }
      expect(mutations(f, 'add')).toEqual([]);
      expect(mutations(f, 'remove')).toEqual([]);
    },
  );
  it('sanitizes and bounds thrown combined-test errors in every persisted refusal field', async () => {
    const repoPath = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
    const raw = `unavailable \u0000${repoPath}/private.mjs /home/test/secret /tmp/private-log \n` + 'x'.repeat(400);
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'],
      combinedTest: () => { throw new Error(raw); } });
    const r = await f.run();
    const message = r.combinedTests.result;
    expect(message).toContain('<repo>/private.mjs <home>/secret <tmp>/private-log');
    expect(message).not.toMatch(/[\x00-\x1f\x7f]/);
    expect(message).toHaveLength(300);
    expect(r).toMatchObject({ ok: false, stopReason: 'stale-registration', staleTolerated: [] });
    expect(r.blockingReasons['lane/old']).toBe(`overlap-with-candidate: x; combined-tests-unrunnable: ${message}`);
    for (const output of [r, ...f.records]) {
      const serialized = JSON.stringify(output);
      expect(serialized).not.toContain(repoPath);
      expect(serialized).not.toContain('/tmp/private-log');
      expect(serialized).not.toContain('/home/test/secret');
    }
    expect(mutations(f, 'add')).toEqual([]);
    expect(mutations(f, 'remove')).toEqual([]);
  });
  it.each([false, true])('does not run combined tests for overlapping paths plus another blocker (dirty candidate: %s)', async (dirty) => {
    const f = fixture({ list: ['lane/old', 'lane/also'],
      conflicts: ['lane/old', 'lane/also', ...(dirty ? [BASE.branch] : [])],
      ...(dirty ? {} : { staleChanged: { 'lane/also': '' } }), combinedTest: { ok: true } });
    const result = await f.run();
    expect(result).toMatchObject({ ok: false, stopReason: 'stale-registration', blocking: ['lane/old', 'lane/also'],
      blockingReasons: dirty ? { 'lane/old': 'candidate-not-clean', 'lane/also': 'candidate-not-clean' }
        : { 'lane/old': 'overlap-with-candidate: x', 'lane/also': 'stale-files-unknown' } });
    expect(f.combinedTest).not.toHaveBeenCalled();
    expect(mutations(f, 'add')).toEqual([]);
  });
  it('wires the default runner with cascade defaults and a credential-free tests environment', async () => {
    const worktree = '/tmp/prototype-default-wiring';
    const gitEnv = { SSH_AUTH_SOCK: '/agent', GIT_ASKPASS: '/askpass', GIT_SSH_COMMAND: 'ssh' };
    const combinedExec = vi.fn((cmd, args) => {
      if (cmd === 'node') throw Object.assign(new Error('fixture stops runner'), { status: 1 });
      if (args[0] === '-C' || args[0] === 'rev-parse') return SHA;
      if (args[0] === 'merge-tree') return TREE;
      if (args[0] === 'commit-tree') return MERGE;
      if (args[0] === 'ls-files') return 'one.test.mjs\0';
      return '';
    });
    const f = fixture({ defaultCombined: true, env: gitEnv, gitEnv,
      list: ['lane/old'], conflicts: ['lane/old'], checkFiles: { 'lane/old': ['one.test.mjs'] },
      combinedIO: { exec: combinedExec,
        handles: (cmd, args) => cmd === 'node' && args[1] === 'run' || cmd === 'git' &&
          (args[0] === '-C' || ['worktree', 'ls-files'].includes(args[0]) || args.includes('FETCH_HEAD^{commit}') ||
            args[0] === 'fetch' && args[1] !== 'origin' || args[0] === 'fetch' && args[2]?.startsWith('refs/heads/') ||
            args[0] === 'merge-base' && args[2] === SHA || args[0] === 'merge-tree' || args[0] === 'commit-tree'),
        fs: { mkdtempSync: () => worktree, existsSync: () => false, rmSync: vi.fn(),
          readFileSync: (path) => {
            if (path === worktree + '/one.test.mjs') return '';
            if (path === '/home/test/canonical-audits.jsonl') return auditLines([auditRecord({ base: 'e'.repeat(40) })]);
            if (path === '/home/test/ready') return JSON.stringify({ ref: BASE.branch, sha: SHA, tests: 'green', audit: 'NOT WEAKENED' });
            throw Object.assign(new Error('missing'), { code: 'ENOENT' });
          } } } });
    const result = await f.run();
    expect(result).toMatchObject({ stopReason: 'stale-registration', combinedTests: { testCount: 1 } });
    const [, args, config] = combinedExec.mock.calls.find(([cmd]) => cmd === 'node');
    expect(args).toContain('--wait-ms=600000');
    expect(args).toContain('--ceiling-ms=1200000');
    expect(config).toMatchObject({ timeout: 1200000, maxBuffer: 16 * 1024 * 1024,
      env: { HOME: '/home/test', PATH: '/bin', USER: 'tester' } });
    expect(config.env).toEqual({ HOME: '/home/test', PATH: '/bin', USER: 'tester' });
    for (const [cmd, , options] of combinedExec.mock.calls) if (cmd === 'git') expect(options.env).toMatchObject(gitEnv);
    expect(f.combinedTest).not.toHaveBeenCalled();
  });
  it('does not run combined tests when the candidate is not clean or the stale files are unknown', async () => {
    for (const options of [
      { conflicts: ['lane/old', BASE.branch], reason: 'candidate-not-clean' },
      { unverifiable: BASE.branch, reason: 'candidate-not-clean' },
      { staleDiffFails: 'lane/old', reason: 'stale-files-unknown' },
      { staleChanged: { 'lane/old': '' }, reason: 'stale-files-unknown' },
      { staleChanged: { 'lane/old': 'M\0' }, reason: 'stale-files-unknown' },
    ]) {
      const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'],
        combinedTest: { ok: true, command: 'fixture-related-tests', result: 'passed' }, ...options });
      const r = await f.run();
      expect(f.combinedTest).not.toHaveBeenCalled();
      expect(r).toMatchObject({ ok: false, stopReason: 'stale-registration', blocking: ['lane/old'],
        blockingReasons: { 'lane/old': options.reason } });
      expect(mutations(f, 'add')).toEqual([]);
      expect(mutations(f, 'remove')).toEqual([]);
    }
  });
  it('runs combined tests once for several overlapping stale refs', async () => {
    const combinedTests = { command: 'fixture-related-tests', result: '3 passed', testCount: 3 };
    const f = fixture({ list: ['lane/old', 'lane/also'], conflicts: ['lane/old', 'lane/also'],
      staleChanged: { 'lane/old': 'M\0z-old.mjs\0M\0x\0', 'lane/also': 'M\0x\0M\0a-also.mjs\0' },
      combinedTest: { ok: true, ...combinedTests } });
    const r = await f.run();
    expect(f.combinedTest).toHaveBeenCalledTimes(1);
    expect(f.combinedTest).toHaveBeenCalledWith({ clone: '/home/test/workspace/wev-control', candidateSha: SHA,
      changedFiles: ['a-also.mjs', 'x', 'z-old.mjs'], refs: ['lane/old', 'lane/also'] });
    expect(r).toMatchObject({ ok: true, registered: true, adopted: true, stopReason: null });
    expect(r.combinedTests).toEqual(combinedTests);
    expect(r.staleTolerated).toEqual([
      { ref: 'lane/old', landedByContent: false, why: expect.stringMatching(/combined/i), combinedTests },
      { ref: 'lane/also', landedByContent: false, why: expect.stringMatching(/combined/i), combinedTests },
    ]);
    expect(mutations(f, 'add')).toHaveLength(1);
    expect(mutations(f, 'remove')).toEqual([]);
    expect([...f.registrations.keys()]).toEqual(['lane/old', 'lane/also']);
    expect(f.records[0]).toMatchObject({ combinedTests, staleTolerated: r.staleTolerated });
  });
  it('runs combined-tree tests during dry-run without adding or removing registrations', async () => {
    for (const ok of [true, false]) {
      const combinedTests = { command: 'fixture-related-tests', result: ok ? 'passed' : 'failed', testCount: 1 };
      const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'],
        combinedTest: { ok, ...combinedTests, ...(ok ? {} : { reason: 'tests-failed' }) } });
      const r = await f.run({ dryRun: true });
      expect(f.combinedTest).toHaveBeenCalledTimes(1);
      expect(f.combinedTest).toHaveBeenCalledWith({ clone: '/home/test/workspace/wev-control', candidateSha: SHA,
        changedFiles: ['x'], refs: ['lane/old'] });
      expect(r).toMatchObject({ ok, dryRun: true, registered: false, adopted: false,
        stopReason: ok ? null : 'stale-registration', combinedTests });
      if (ok) expect(r.wouldRegister).toBe(true);
      else expect(r.blockingReasons).toEqual({ 'lane/old': 'overlap-with-candidate: x; combined-tests-failed: tests-failed' });
      expect(mutations(f, 'add')).toEqual([]);
      expect(mutations(f, 'remove')).toEqual([]);
      expect(f.records[0]).toMatchObject({ ok, combinedTests, staleTolerated: r.staleTolerated });
    }
  });
  it('fails closed when the stale ref changed-file diff is unterminated (partial evidence)', async () => {
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'], checkFiles: { 'lane/old': ['old-only.mjs'] }, staleChanged: { 'lane/old': 'M\0old-only' } });
    const r = await f.run();
    expect(r).toMatchObject({ ok: false, stopReason: 'stale-registration', blockingReasons: { 'lane/old': expect.stringContaining('stale-files-unknown') } });
    expect(mutations(f, 'add')).toEqual([]);
  });
  it('fails closed when the stale ref changed-file diff is unreadable', async () => {
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'], checkFiles: { 'lane/old': ['old-only.mjs'] }, staleDiffFails: 'lane/old' });
    const r = await f.run();
    expect(r).toMatchObject({ ok: false, stopReason: 'stale-registration', blocking: ['lane/old'], blockingReasons: { 'lane/old': 'stale-files-unknown' } });
    expect(r.message).toContain('stale-files-unknown');
    expect(mutations(f, 'add')).toEqual([]);
    expect(mutations(f, 'remove')).toEqual([]);
  });
  it.each(['', 'M\0'])('fails closed when the stale ref changed-file diff is empty or malformed (%j)', async (diff) => {
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'], staleChanged: { 'lane/old': diff } });
    const r = await f.run();
    expect(r).toMatchObject({ ok: false, stopReason: 'stale-registration', blocking: ['lane/old'], blockingReasons: { 'lane/old': 'stale-files-unknown' } });
    expect(mutations(f, 'add')).toEqual([]);
    expect(mutations(f, 'remove')).toEqual([]);
  });
  it('refuses a stale ref when the candidate is not clean', async () => {
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old', BASE.branch], checkFiles: { 'lane/old': ['old-only.mjs'] }, staleChanged: { 'lane/old': 'M\0old-only.mjs\0' } });
    const r = await f.run();
    expect(r.check).toMatchObject({ ok: true, clean: false });
    expect(r.ok).toBe(false);
    expect(['stale-registration', 'check-conflict']).toContain(r.stopReason);
    expect(r.blockingReasons).toEqual({ 'lane/old': 'candidate-not-clean' });
    expect(r.message).toMatch(/^stale-registration: lane\/old/);
    expect(r.message).toContain('candidate-not-clean');
    expect(mutations(f, 'add')).toEqual([]);
  });
  it.each([
    ['main differs', { 'origin/main': { code: 1 } }],
    ['candidate differs', { [SHA]: { code: 1 } }],
    ['unreadable proof', { 'origin/main': { code: 128 } }],
    ['spawn or buffer failure', { 'origin/main': { code: -1 } }],
    ['partial proof with diagnostics', { 'origin/main': `${TREE}\npartial` }],
  ])('does not waive a patch-id match without exact content containment: %s', async (_, landedProof) => {
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'],
      cherry: { 'lane/old': `- ${SHA}\n` }, landedProof });
    const r = await f.run();
    expect(r).toMatchObject({ ok: false, registered: false, adopted: false,
      stopReason: 'stale-registration', blocking: ['lane/old'] });
    expect(r.staleChecks['lane/old']).toMatchObject({ ok: true, clean: false });
    expect(mutations(f, 'add')).toEqual([]);
    expect(mutations(f, 'remove')).toEqual([]);
  });
  it.each([{ landedPaths: '' }, { landedPaths: 'x' }, { landedPaths: 'x\0\0' }, { landedPaths: 'x\uFFFD.mjs\0' }, { landedPathsError: true }])('does not waive a patch-id match with incomplete or lossy path evidence: %j', async (options) => {
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'], cherry: { 'lane/old': `- ${SHA}\n` }, ...options });
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'stale-registration', registered: false, adopted: false });
    expect(mutations(f, 'add')).toEqual([]);
    expect(mutations(f, 'remove')).toEqual([]);
  });
  it('compares exact tree entries including gitlinks with literal paths and ignores merge-driver results', async () => {
    const paths = ['module', 'x[1].mjs', ':(exclude)x', '--option', 'line\nbreak', 'quote"`', 'a\rb', 'a\u2028b', 'e\u0301.mjs'];
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'], cherry: { 'lane/old': `- ${SHA}\n` },
      landedPaths: paths.join('\0') + '\0', landedProof: { 'origin/main': { code: 1 } } });
    // The fixture's merge-tree returns a clean unchanged tree, as a keep-ours
    // merge driver would. It cannot substitute for exact tree-entry comparison.
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'stale-registration', registered: false, adopted: false });
    expect(f.calls.find(c => c.cmd === 'git' && c.args[0] === '--literal-pathspecs')?.args).toEqual([
      '--literal-pathspecs', 'diff', '--quiet', '--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=none',
      'origin/main', 'origin/lane/old', '--', ...paths,
    ]);
    expect(f.calls.some(c => c.cmd === 'git' && c.args[0] === 'merge-tree')).toBe(false);
    expect(mutations(f, 'add')).toEqual([]);
  });
  it.each(['ab', 'a\tb'])('protects conflicting live string content ignored by Git patch-id: %j', async (oldValue) => {
    const root = mkdtempSync(join(tmpdir(), 'prototype-patch-id-'));
    try {
      const base = join(root, 'base'), old = join(root, 'old'), main = join(root, 'main'), candidate = join(root, 'candidate');
      for (const [path, value] of [[base, 'a'], [old, oldValue], [main, 'a b'], [candidate, 'a b c']]) {
        writeFileSync(path, `export const s = "${value}";\n`);
      }
      const patchId = (path) => {
        let patch;
        try { execFileSync('git', ['diff', '--no-index', '--', base, path], { encoding: 'utf8', stdio: 'pipe' }); }
        catch (e) { expect(e.status).toBe(1); patch = e.stdout; }
        // Use the same file names: only the content difference participates in this probe.
        patch = String(patch).replaceAll(path, old);
        return execFileSync('git', ['patch-id', '--stable'], { input: patch, encoding: 'utf8' }).split(' ')[0];
      };
      expect(patchId(old)).toMatch(/^[a-f0-9]{40}$/);
      expect(patchId(old)).toBe(patchId(main));
      const landedProof = {};
      for (const [target, path] of [['origin/main', main], [SHA, candidate]]) {
        try { execFileSync('git', ['merge-file', '-p', path, base, old], { encoding: 'utf8', stdio: 'pipe' }); }
        catch (e) { expect(e.status).toBe(1); landedProof[target] = { code: e.status, stdout: e.stdout }; }
        expect(landedProof[target]).toBeDefined();
        let comparisonCode = 0;
        try { execFileSync('git', ['diff', '--no-index', '--quiet', '--no-ext-diff', '--no-textconv', '--', path, old], { encoding: 'utf8', stdio: 'pipe' }); }
        catch (e) { expect(e.status).toBe(1); comparisonCode = e.status; landedProof[target] = { code: e.status }; }
        expect(comparisonCode).toBe(1);
      }
      const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'], cherry: { 'lane/old': `- ${SHA}\n` }, landedProof });
      expect(await f.run()).toMatchObject({ ok: false, registered: false, adopted: false,
        stopReason: 'stale-registration', blocking: ['lane/old'] });
      expect(mutations(f, 'add')).toEqual([]);
      expect(mutations(f, 'remove')).toEqual([]);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it('adopts with a content-landed stale ref without pairwise checks or ancestry-only swap', async () => {
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'], checkFiles: { 'lane/old': ['old-only.mjs'] }, staleChanged: { 'lane/old': 'M\0old-only.mjs\0' }, landedPaths: 'old-only.mjs\0', cherry: { 'lane/old': `- ${SHA}\n- ${TREE}\n` } });
    const r = await f.run();
    expect(r).toMatchObject({ ok: true, registered: true, adopted: true, stopReason: null, contained: [],
      swap: { contained: [], removed: [] }, staleChecks: { 'lane/old': { skipped: 'landed', included: false, landed: true } } });
    expect(r.swap.failed).toBeUndefined();
    expect(r.staleTolerated).toEqual([{ ref: 'lane/old', landedByContent: true, why: expect.stringMatching(/exact.*main.*candidate/) }]);
    expect(mutations(f, 'remove')).toEqual([]);
    expect([...f.registrations.keys()]).toEqual(['lane/old']);
    expect(f.calls.filter(c => c.cmd === 'node' && c.args.includes('--check'))).toHaveLength(1);
    expect(f.calls.some(c => c.cmd === 'git' && c.args.join(' ') === 'cherry origin/main origin/lane/old')).toBe(true);
    for (const target of ['origin/main', SHA]) {
      expect(f.calls.some(c => c.cmd === 'git' && c.args.join(' ') === `--literal-pathspecs diff --quiet --no-ext-diff --no-textconv --no-renames --ignore-submodules=none ${target} origin/lane/old -- old-only.mjs`)).toBe(true);
    }
    expect(f.records[0].staleTolerated).toEqual(r.staleTolerated);
    expect(mutations(f, 'add')).toHaveLength(1);
  });
  it.each([
    ['overlapping paths', { staleChanged: { 'lane/old': 'M\0x\0' } }],
    ['unresolved pairwise preview', { unverifiable: 'lane/old' }],
    ['already registered candidate', { list: [BASE.branch, 'lane/old'] }],
  ])('retains a landed-only registration without a swap failure: %s', async (_, options) => {
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'], cherry: { 'lane/old': `- ${SHA}\n` }, ...options });
    const r = await f.run();
    expect(r).toMatchObject({ ok: true, adopted: true, stopReason: null, contained: [], swap: { contained: [], removed: [] } });
    expect(r.swap.failed).toBeUndefined();
    expect(f.calls.filter(c => c.cmd === 'node' && c.args.includes('--check'))).toHaveLength(1);
    expect(mutations(f, 'remove')).toEqual([]);
    expect(f.registrations.has('lane/old')).toBe(true);
  });
  it('a stale ref with unlanded commits is tolerated but flagged landedByContent=false', async () => {
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'], checkFiles: { 'lane/old': ['old-only.mjs'] }, staleChanged: { 'lane/old': 'M\0old-only.mjs\0' }, cherry: { 'lane/old': `- ${SHA}\n+ ${TREE}\n` } });
    const r = await f.run();
    expect(r.ok).toBe(true);
    expect(r.staleTolerated).toEqual([{ ref: 'lane/old', landedByContent: false, why: expect.stringMatching(/\S/) }]);
    expect(f.calls.some(c => c.cmd === 'git' && c.args.join(' ') === 'cherry origin/main origin/lane/old')).toBe(true);
    expect(f.records[0].staleTolerated).toEqual(r.staleTolerated);
    expect(mutations(f, 'add')).toHaveLength(1);
  });
  it('never removes a tolerated stale registration', async () => {
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'], checkFiles: { 'lane/old': ['old-only.mjs'] }, staleChanged: { 'lane/old': 'M\0old-only.mjs\0' } });
    const r = await f.run();
    expect(r.ok).toBe(true);
    expect(r.staleTolerated).toEqual([{ ref: 'lane/old', landedByContent: false, why: expect.stringMatching(/\S/) }]);
    expect(mutations(f, 'add')).toHaveLength(1);
    expect(mutations(f, 'remove')).toEqual([]);
    expect(r.removed).toEqual([]);
    expect(r.removedTips).toEqual({});
    expect([...f.registrations.keys()]).toEqual(['lane/old']);
  });
  it('adopts a candidate containing two mutually conflicting stale refs without pairwise checks', async () => {
    const refs = ['lane/old', 'lane/also'];
    const f = fixture({ list: refs, contained: refs, conflicts: refs, checkBeforeFetch: 'lane/old' });
    const r = await f.run();
    expect(r).toMatchObject({ registered: true, adopted: true, stopReason: 'swap-remove-failed', contained: refs, swap: { contained: refs } });
    expect(r.staleChecks).toEqual(Object.fromEntries(refs.map(ref => [ref, { skipped: 'contained', included: true, landed: false }])));
    expect(f.calls.filter(c => c.cmd === 'node' && c.args.includes('--check')).map(c => c.args.find(a => a.startsWith('--ref=')))).toEqual([`--ref=${BASE.branch}`]);
  });
  it('fetches a non-contained stale ref before checking it', async () => {
    const f = fixture({ list: ['lane/old'], checkBeforeFetch: 'lane/old' });
    expect(await f.run()).toMatchObject({ ok: true, contained: [] });
  });
  it('fails closed on a genuinely unresolved non-contained stale ref despite a no-PR warning', async () => {
    const f = fixture({ list: ['lane/old'], unverifiable: 'lane/old' });
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'check-unverifiable', staleChecks: { 'lane/old': { ok: false, reason: 'ref-unresolved' } } });
    expect(mutations(f, 'add')).toEqual([]);
  });
  it.each([BASE.branch, 'lane/old'])('accepts a clean JSON check with a nonzero no-PR warning: %s', async (noPrWarning) => {
    const f = fixture({ list: ['lane/old'], noPrWarning, safetySettings: { overlaySafety: { noPr: 'warn' } } });
    expect(await f.run()).toMatchObject({ ok: true, registered: true, adopted: true, stopReason: null });
  });
  it.each([BASE.branch, 'lane/old'].flatMap(ref => [0, 1, 2, 70, 128, -1].flatMap(code =>
    ['', 'daemon-overlay: WARNING — lane/new is being added with NO PR.'].map(stderr => ({ ref, code, stderr })),
  )))('bounds clean check exits: $ref code=$code stderr=$stderr', async (checkExit) => {
    const f = fixture({ list: ['lane/old'], checkExit });
    const accepted = checkExit.code === 0 || (checkExit.code === 1 && checkExit.stderr.includes('WARNING'));
    expect(await f.run()).toMatchObject({ ok: accepted, registered: accepted, adopted: accepted,
      stopReason: accepted ? null : 'check-unverifiable' });
    expect(mutations(f, 'add')).toHaveLength(accepted ? 1 : 0);
  });
  it.each([BASE.branch, 'lane/old'].flatMap(ref => [
    { ref, code: 1, stderr: '', message: 'WARNING overlay NO PR' },
    { ref, code: 1, stderr: 'WARNING unrelated error' },
    { ref, code: 1, stderr: 'NO PR' },
    { ref, code: 1, stderr: 'WARNING unrelated error\nNO PR' },
  ]))('rejects incomplete warning evidence: $ref stderr=$stderr message=$message', async (checkExit) => {
    const f = fixture({ list: ['lane/old'], checkExit });
    expect(await f.run()).toMatchObject({ ok: false, registered: false, adopted: false, stopReason: 'check-unverifiable' });
    expect(mutations(f, 'add')).toEqual([]);
  });
  it.each([
    ['included in the candidate', { contained: ['lane/old'] }],
    ['landed by content', { cherry: { 'lane/old': `- ${SHA}\n` } }],
  ])('fails closed when a deleted remote ref has only cached evidence %s', async (_, evidence) => {
    const f = fixture({ list: ['lane/old'], staleFetchFails: 'lane/old', staleRemoteCode: 2, ...evidence });
    expect(await f.run()).toMatchObject({ ok: false, registered: false, adopted: false,
      staleChecks: {}, stopReason: 'check-unverifiable', fallback: expect.stringContaining('authoritative registered tip is unavailable') });
    expect(f.calls.filter(c => c.cmd === 'git' && c.args[0] === 'ls-remote' && c.args[1] === '--exit-code')).toHaveLength(1);
    expect(f.calls.filter(c => c.cmd === 'node' && c.args.includes('--check')).map(c => c.args.find(a => a.startsWith('--ref=')))).toEqual([`--ref=${BASE.branch}`]);
    expect(mutations(f, 'add')).toEqual([]);
    expect(mutations(f, 'remove')).toEqual([]);
  });
  it('fails closed when a deleted remote ref has unlanded changes absent from the candidate', async () => {
    const f = fixture({ list: ['lane/old'], staleFetchFails: 'lane/old', staleRemoteCode: 2 });
    expect(await f.run()).toMatchObject({ ok: false, registered: false, adopted: false,
      stopReason: 'check-unverifiable', detail: 'could not fetch registered ref lane/old', staleChecks: {} });
    expect(mutations(f, 'add')).toEqual([]);
    expect(mutations(f, 'remove')).toEqual([]);
  });
  it('rejects deleted remote ref when cached tip predates registered tip', async () => {
    // The cached tip appears contained, but the listing claims a newer, uncontained
    // SHA. The registry has no authoritative tip contract; neither is safe evidence.
    const f = fixture({ list: ['lane/old'], contained: ['lane/old'], staleFetchFails: 'lane/old', staleRemoteCode: 2,
      listRaw: JSON.stringify({ list: [{ ref: 'lane/old', sha: TREE }] }) });
    expect(await f.run()).toMatchObject({ ok: false, registered: false, adopted: false, stopReason: 'check-unverifiable' });
    expect(mutations(f, 'add')).toEqual([]);
    expect(mutations(f, 'remove')).toEqual([]);
    expect(f.registrations.has('lane/old')).toBe(true);
    expect(f.calls.some(c => c.cmd === 'git' && ['cherry', 'rev-parse', 'merge-base'].includes(c.args[0])
      && c.args.some(arg => arg.includes('origin/lane/old')))).toBe(false);
  });
  it.each([0, 1, 128])('fails closed when fetching a registered ref fails and ls-remote exits %s even if containment would pass', async (staleRemoteCode) => {
    const f = fixture({ list: ['lane/old'], contained: ['lane/old'], staleFetchFails: 'lane/old', staleRemoteCode });
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'check-unverifiable', detail: 'could not fetch registered ref lane/old' });
    expect(f.calls.filter(c => c.cmd === 'git' && c.args[0] === 'ls-remote' && c.args[1] === '--exit-code')).toHaveLength(1);
    expect(mutations(f, 'add')).toEqual([]);
    expect(mutations(f, 'remove')).toEqual([]);
  });
  it('does not accept a conflicting JSON check with a no-PR warning exit', async () => {
    const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'], noPrWarning: 'lane/old' });
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'check-unverifiable' });
    expect(mutations(f, 'add')).toEqual([]);
  });
  it('contained stale and clean registrations remain after replacement adoption', async () => {
    const f = fixture({ list: ['lane/old', 'lane/also'], contained: ['lane/old', 'lane/also'], conflicts: ['lane/old'] }); const r = await f.run();
    expect(r).toMatchObject({ ok: false, adopted: true, stopReason: 'swap-remove-failed', detail: 'mutable-registration', removed: [], removedTips: {}, swap: { retained: ['lane/old', 'lane/also'] } });
    expect(r.stale).toEqual([]);
    const index = f.calls.findIndex((c) => c.cmd === 'node' && c.args[1] === 'add' && !c.args.includes('--check'));
    const adopted = f.calls.findLastIndex((c) => c.args[0] === '-C');
    expect(adopted).toBeGreaterThan(index);
    expect(mutations(f, 'remove')).toEqual([]);
    expect(r.fallback).toContain('until their changes land on main');
  });
  // Red-team (PR #5832 round 3): a replacement that fails live adoption must not have already
  // removed the working registrations it was meant to replace.
  const refusedAlert = JSON.stringify({ at: new Date(0).toISOString(), ref: BASE.branch, kind: 'overlay-dropped-smoke-failed' });
  it.each([
    ['refusal alert', { alerts: refusedAlert }, 'adoption-refused'],
    ['refusal event', { events: refusedAlert }, 'adoption-refused'],
    ['timeout', { timeout: true }, null],
    ['probe error 128', { adoptionError: 128 }, 'check-unverifiable'],
    ['probe error -1', { adoptionError: -1 }, 'check-unverifiable'],
    ['unreadable refusal trail', { alertsReadError: true }, 'check-unverifiable'],
  ])('retains every clean prior registration until the replacement is adopted: %s', async (_, options, stopReason) => {
    const f = fixture({ list: ['lane/old', 'lane/also'], contained: ['lane/old', 'lane/also'], ...options });
    const r = await f.run();
    expect(r).toMatchObject({ ok: stopReason === null, stopReason, registered: true, adopted: false, removed: [] });
    expect(mutations(f, 'remove')).toEqual([]);
    expect(r.fallback).toContain('Prior registrations retained: lane/old, lane/also.');
  });
  // A stale preview does not prove the prior live build is dispensable: adoption can still fail.
  it.each([
    ['refusal alert', { alerts: refusedAlert }, 'adoption-refused'],
    ['refusal event', { events: refusedAlert }, 'adoption-refused'],
    ['timeout', { timeout: true }, null],
    ['probe error', { adoptionError: 128 }, 'check-unverifiable'],
    ['unreadable refusal trail', { alertsReadError: true }, 'check-unverifiable'],
  ])('retains stale and clean registrations through failed adoption: %s', async (_, options, stopReason) => {
    const f = fixture({ list: ['lane/old', 'lane/also'], contained: ['lane/old', 'lane/also'], conflicts: ['lane/old'], ...options });
    const r = await f.run();
    expect(r).toMatchObject({ ok: stopReason === null, stopReason, registered: true, adopted: false, removed: [] });
    expect(mutations(f, 'remove')).toEqual([]);
    expect(r.fallback).toContain('Prior registrations retained: lane/old, lane/also.');
    expect(r.staleChecks['lane/old']).toEqual({ skipped: 'contained', included: true, landed: false });
    expect(r.fallback).not.toContain('If stale registrations block adoption');
  });
  it.each([false, true])('retains registrations while adoption is pending and if the wait is interrupted (already registered: %s)', async (already) => {
    const f = fixture({
      list: [...(already ? [BASE.branch] : []), 'lane/old'], contained: ['lane/old'], conflicts: ['lane/old'], timeout: true,
      onSleep() {
        expect(mutations(f, 'remove')).toEqual([]);
        throw new Error('adoption wait interrupted');
      },
    });
    const r = await f.run();
    expect(r).toMatchObject({ ok: false, stopReason: 'check-unverifiable', adopted: false, removed: [], error: 'adoption wait interrupted' });
    expect(mutations(f, 'remove')).toEqual([]);
    expect(r.fallback).toContain('Prior registrations retained: lane/old.');
  });
  it.each([false, true])('retains an established branch that advances beyond the replacement during add (merge: %s)', async (behind) => {
    const f = fixture({ behind, list: ['lane/old'], contained: ['lane/old'], advanceEstablishedDuringAdd: true });
    const r = await f.run();
    expect(mutations(f, 'remove')).toEqual([]);
    // Removal now waits for adoption, so the replacement is adopted before the refresh refuses removal.
    expect(r).toMatchObject({ ok: false, stopReason: 'swap-remove-failed', detail: 'replacement-not-contained', registered: true, adopted: true, removed: [] });
    expect(r.swap).toMatchObject({ failed: 'lane/old', tip: TREE });
    expect(r.fallback).toContain('Retain');
    expect(f.calls.some(c => c.args[0] === '-C')).toBe(true);
  });
  it('refreshes every registration for diagnosis without removing earlier entries', async () => {
    const f = fixture({ list: ['lane/first', 'lane/old'], contained: ['lane/first', 'lane/old'], advanceEstablishedAfterContainment: true });
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'swap-remove-failed', detail: 'replacement-not-contained', removed: [], swap: { failed: 'lane/old' } });
    expect(mutations(f, 'remove')).toEqual([]);
  });
  it.each([
    [false, false, 'tip advanced'], [true, false, 'tip advanced'],
    [false, true, 'tip advanced'], [false, false, 'registration replaced'],
  ])('retains registrations that change after final containment (merge: %s, already: %s, change: %s)', async (behind, already, changeAfterContainment) => {
    const f = fixture({ behind, list: [...(already ? [BASE.branch] : []), 'lane/old', 'lane/also'],
      contained: ['lane/old', 'lane/also'], changeAfterContainment });
    const r = await f.run();
    expect(f.lateChanges).toContain(changeAfterContainment);
    expect(r.adopted).toBe(true);
    expect(r.ok).toBe(false);
    expect(r.stopReason).toBe('swap-remove-failed');
    expect(r.detail).toBe('mutable-registration');
    expect(r.removed).toEqual([]);
    expect(r.removedTips).toEqual({});
    expect(mutations(f, 'remove')).toEqual([]);
    expect(r.fallback).toContain('Prior registrations retained: lane/old, lane/also.');
    expect(f.records[0]).toMatchObject({ ok: false, adopted: true, removed: [], removedTips: {} });
    expect([...f.registrations.keys()]).toContain('lane/old');
    if (changeAfterContainment === 'registration replaced') expect(f.registrations.get('lane/old').reason).toBe('concurrent writer');
  });
  it('refreshes containment when the replacement is already registered', async () => {
    const f = fixture({ list: [BASE.branch, 'lane/old'], contained: ['lane/old'], advanceEstablishedBeforeSwap: true });
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'swap-remove-failed', registered: 'already', removed: [] });
    expect(mutations(f, 'add')).toEqual([]);
    expect(mutations(f, 'remove')).toEqual([]);
  });
  it.each(['fetch', 'tip', 'invalid-tip', 'ancestry'])('retains prior registrations when fresh containment cannot be proved: %s', async (refreshError) => {
    const f = fixture({ list: ['lane/old'], contained: ['lane/old'], refreshError });
    // Adoption precedes removal; the unprovable containment still blocks every removal.
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'swap-remove-failed', registered: true, adopted: true, removed: [] });
    expect(mutations(f, 'remove')).toEqual([]);
  });
  it('retains even an advanced registration whose observed tip is still contained', async () => {
    const f = fixture({ list: ['lane/old'], contained: ['lane/old'], advanceEstablishedDuringAdd: true, advancedContained: true });
    expect(await f.run()).toMatchObject({ ok: false, adopted: true, removed: [], detail: 'mutable-registration' });
    expect(f.calls.some(c => c.args.join(' ') === `merge-base --is-ancestor ${TREE} ${SHA}`)).toBe(true);
  });
  it('check-conflict preserves files and conflicting registrations', async () => {
    const f = fixture({ conflicts: [BASE.branch] }); const r = await f.run(); expect(r.stopReason).toBe('check-conflict'); expect(r.check.files).toEqual(['x']); expect(r.check.conflicting).toEqual([{ ref: 'lane/other' }]);
  });
  it.each([BASE.branch, 'lane/old'])('check-unverifiable refuses incomplete candidate or established evidence: %s', async (unverifiable) => {
    const f = fixture({ unverifiable, list: ['lane/old'] }); expect((await f.run()).stopReason).toBe('check-unverifiable'); expect(mutations(f, 'add')).toHaveLength(0);
  });
  it('register-failed never removes anything', async () => {
    const f = fixture({ list: ['lane/old'], contained: ['lane/old'], addFails: true }); const r = await f.run(); expect(r.stopReason).toBe('register-failed'); expect(mutations(f, 'remove')).toHaveLength(0); expect(f.calls.some((c) => c.args[0] === '-C')).toBe(false);
  });
  it.each([false, true])('sha-moved stops before add or removal (generated merge: %s)', async (behind) => {
    const f = fixture({ behind, advanceAfterCheck: true, list: ['lane/old'], contained: ['lane/old'] });
    const r = await f.run();
    expect(r).toMatchObject({ stopReason: 'no-ready', detail: 'sha-moved', fallback: expect.any(String), registered: false, adopted: false });
    expect(mutations(f, 'add')).toEqual([]); expect(mutations(f, 'remove')).toEqual([]);
    expect(f.calls.some((c) => c.args[0] === '-C')).toBe(false);
    expect(f.records[0].detail).toBe('sha-moved');
  });
  it('unreadable tip before real add fails closed', async () => {
    const f = fixture({ tipReadFails: true });
    expect(await f.run()).toMatchObject({ stopReason: 'no-ready', detail: 'branch-tip-unreadable', fallback: expect.any(String) });
    expect(mutations(f, 'add')).toEqual([]);
  });
  it('swap-remove-failed never invokes the unsafe removal CLI or rolls back adoption', async () => {
    const f = fixture({ list: ['lane/a', 'lane/b', 'lane/c'], contained: ['lane/a', 'lane/b', 'lane/c'], removeFails: 'lane/b' });
    const r = await f.run(); expect(r.stopReason).toBe('swap-remove-failed'); expect(r.registered).toBe(true); expect(r.adopted).toBe(true); expect(r.removed).toEqual([]); expect(r.swap.retained).toEqual(['lane/a', 'lane/b', 'lane/c']); expect(mutations(f, 'remove')).toHaveLength(0);
  });
  it('adoption-timeout bounds injected polling and retains registration', async () => {
    const f = fixture({ timeout: true }); const r = await f.run(); expect(r.result).toBe('registered-pending'); expect(r.registered).toBe(true); expect(r.adopted).toBe(false); expect(f.sleeps).toEqual([10, 10, 10]);
  });
  it('returns registered-pending at once by default: ok, not adopted, no polling, no FAIL', async () => {
    const f = fixture({ timeout: true }); const r = await f.run({ waitAdoptionMs: undefined });
    expect(r).toMatchObject({ ok: true, result: 'registered-pending', registered: true, adopted: false, stopReason: null });
    expect(r.message).toContain('overlay-adopted');
    expect(f.sleeps).toEqual([]);
  });
  it.each([[false, undefined], [true, undefined], [false, 30]])('wires loader registration to a rebuild adoption event (generated merge: %s, wait: %s)', async (behind, waitAdoptionMs) => {
    const dir = mkdtempSync(join(tmpdir(), 'load-pending-'));
    const env = { WE_DAEMON_OVERLAY_DIR: dir };
    try {
      const f = fixture({ timeout: true, behind, pendingFs: nodeFs, env });
      const r = await f.run({ waitAdoptionMs });
      expect(r).toMatchObject({ ok: true, result: 'registered-pending', adoptionEventTracked: true,
        clone: '/home/test/workspace/wev-control', effectiveRef: behind ? 'lane/new-m1' : BASE.branch, effectiveSha: behind ? MERGE : SHA });
      expect(r.message).toContain('up to 7 days');
      expect(r.message).toContain('newest 128 registrations');
      expect(r.message).toContain('check the daemon rebuild state');
      expect(readPendingAdoptions(r.clone, { env })).toEqual([expect.objectContaining({ ref: r.effectiveRef, sha: r.effectiveSha, loadedBy: 'tester' })]);
      const events = [];
      const isAncestor = vi.fn(() => true);
      await checkPendingAdoptions({ root: r.clone, env, now: () => 0, daemon: BASE.daemon, isAncestor, emit: (e) => events.push(e) });
      expect(isAncestor).toHaveBeenCalledWith(r.clone, r.effectiveSha);
      expect(events).toEqual([expect.objectContaining({ kind: 'overlay-adopted', daemon: BASE.daemon,
        detail: expect.objectContaining({ ref: r.effectiveRef, sha: r.effectiveSha }) })]);
      expect(readPendingAdoptions(r.clone, { env })).toEqual([]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('warns when the pending-adoption tracking write fails', async () => {
    const r = await fixture({ timeout: true }).run({ waitAdoptionMs: undefined });
    expect(r.adoptionEventTracked).toBe(false);
    expect(r.message).toContain('pending-adoption record could not be written');
    expect(r.message).toContain('no overlay-adopted event will follow');
  });
  it.each([
    ['adoption-refused', { alerts: JSON.stringify({ at: new Date(0).toISOString(), ref: BASE.branch, kind: 'conflict-dropped' }) }, false],
    ['check-unverifiable', { adoptionError: 2 }, false],
    ['adopted immediately', {}, true],
    ['adopted in wait', { timeout: true }, true],
    ['adopted before swap refusal', { list: ['lane/old'], contained: ['lane/old'] }, true],
  ])('clears pending adoption on terminal outcome: %s', async (_, options, adopted) => {
    const dir = mkdtempSync(join(tmpdir(), 'load-terminal-'));
    const env = { WE_DAEMON_OVERLAY_DIR: dir };
    const clone = '/home/test/workspace/wev-control';
    try {
      recordPendingAdoption(clone, { ref: 'lane/unrelated', sha: TREE, at: new Date(0).toISOString() }, { env });
      const writes = vi.fn(nodeFs.renameSync);
      const loadOptions = { ...options, pendingFs: { ...nodeFs, renameSync: writes }, env };
      if (options.timeout) loadOptions.onSleep = () => {
        // Prove that this is adoption during the wait, with the registration already persisted.
        expect(readPendingAdoptions(clone, { env })).toEqual(expect.arrayContaining([
          expect.objectContaining({ ref: BASE.branch, sha: SHA }),
        ]));
        loadOptions.timeout = false;
      };
      const f = fixture(loadOptions);
      const r = await f.run();
      expect(r.registered).toBe(true);
      expect(r.adoptionEventTracked).toBe(true);
      expect(r.adopted).toBe(adopted);
      expect(f.sleeps).toEqual(options.timeout ? [10] : []);
      if (options.adoptionError) expect(r.stopReason).toBe('check-unverifiable');
      if (options.alerts) expect(r.stopReason).toBe('adoption-refused');
      expect(writes).toHaveBeenCalled();
      expect(readPendingAdoptions(clone, { env }).map((rec) => rec.ref)).toEqual(['lane/unrelated']);
      const events = [];
      await checkPendingAdoptions({ root: clone, env, now: () => 16 * 60000, isAncestor: () => true, emit: (e) => events.push(e) });
      expect(events.map((e) => e.detail.ref)).toEqual(['lane/unrelated']);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it.each([
    ['bad-sha', { sha: 'abc1234' }, {}, 'full 40-character sha'],
    ['bad-branch', { branch: 'main' }, {}, 'Pass --branch=lane/<name>'],
    ['bad-adoption-settings', {}, { adoption: { timeoutMs: -1, pollMs: 10 } }, 'adoption.timeoutMs and adoption.pollMs'],
    ['bad-adoption-settings', {}, { adoption: { timeoutMs: 30, pollMs: 0 } }, 'adoption.timeoutMs and adoption.pollMs'],
    ['bad-adoption-settings', {}, { adoption: { timeoutMs: Infinity, pollMs: 10 } }, 'adoption.timeoutMs and adoption.pollMs'],
    ['bad-adoption-settings', {}, { adoption: { timeoutMs: 30, pollMs: NaN } }, 'adoption.timeoutMs and adoption.pollMs'],
    ['bad-wait-adoption-ms', { waitAdoptionMs: -1 }, {}, 'number of milliseconds'],
    ['bad-wait-adoption-ms', { waitAdoptionMs: 'NaN' }, {}, 'number of milliseconds'],
    ['bad-wait-adoption-ms', { waitAdoptionMs: 'Infinity' }, {}, 'number of milliseconds'],
  ])('explains bad-input refusal %s (%j, %j)', async (detail, input, overrides, fallback) => {
    const f = fixture({ settings: overrides });
    expect(await f.run(input)).toMatchObject({ ok: false, stopReason: 'bad-input', detail, fallback: expect.stringContaining(fallback) });
    expect(f.calls).toEqual([]);
  });
  describe('adoption wait reporting', () => {
    let root, createLoader;
    beforeAll(async () => {
      root = mkdtempSync(join(tmpdir(), 'prototype-wait-report-'));
      // Inject the module's repository root as well as the IO ports. No host checkout
      // or launchd state supplies evidence, including when this suite runs from another cwd.
      vi.resetModules();
      const original = nodeUrl.fileURLToPath;
      const modulePath = vi.spyOn(nodeUrl, 'fileURLToPath').mockImplementation((url, ...args) =>
        String(url).includes('/scripts/operations/prototype-load-io.mjs')
          ? join(root, 'scripts/operations/prototype-load-io.mjs') : original(url, ...args));
      syncBuiltinESMExports();
      try { ({ createPrototypeLoader: createLoader } = await import('../prototype-load-io.mjs?wait-report')); }
      finally { modulePath.mockRestore(); syncBuiltinESMExports(); }
    });
    afterAll(() => { if (root) rmSync(root, { recursive: true, force: true }); });
    const waitFixture = (options = {}) => fixture({ ...options, root, createLoader,
      onAppend(p, record) {
        expect(p.startsWith(`${root}/`)).toBe(true);
        nodeFs.mkdirSync(dirname(p), { recursive: true });
        nodeFs.appendFileSync(p, `${JSON.stringify(record)}\n`, 'utf8');
      },
    });

    it('registered-pending reports the applied wait and its cap', async () => {
      const f = waitFixture({ timeout: true, registrationElapsedMs: 5000,
        settings: { adoption: { timeoutMs: 600000, pollMs: 50000 } } });
      const r = await f.run({ waitAdoptionMs: 1200000 });
      expect(r).toMatchObject({ ok: true, result: 'registered-pending', stopReason: null,
        adoption: { code: 1, at: new Date(160000).toISOString(), reason: 'rebuild-state-unreadable' } });
      expect(f.sleeps).toEqual([50000, 50000, 50000, 5000]);
      expect([...new Set(f.calls.map(({ config }) => config.cwd))]).toEqual([root]);
      expect(r.wait).toEqual({ requestedMs: 1200000, appliedMs: 160000,
        cappedBy: 'tool-cap', usedBeforeWaitMs: 5000 });
      expect(r.message).toContain('not adopted yet. Polled up to 160 s of the 1200 s asked (tool cap); registration used 5 s.');
      expect(f.records.at(-1).wait).toEqual(r.wait);
      const persisted = nodeFs.readFileSync(join(root, 'records'), 'utf8').trim().split('\n').map(JSON.parse);
      expect(persisted.at(-1).wait).toEqual(r.wait);
    });

    it.each([
      { name: 'settings timeout', requestedMs: 100000, timeoutMs: 60000, appliedMs: 60000, cappedBy: 'settings-timeout', sleeps: [50000, 10000] },
      { name: 'uncapped request', requestedMs: 100000, timeoutMs: 600000, appliedMs: 100000, cappedBy: 'none', sleeps: [50000, 50000] },
      { name: 'zero request', requestedMs: 0, timeoutMs: 600000, appliedMs: 0, cappedBy: 'none', sleeps: [] },
      { name: 'default request', requestedMs: undefined, timeoutMs: 600000, appliedMs: 0, cappedBy: 'none', sleeps: [] },
      { name: 'exact equality with both limits', requestedMs: 160000, timeoutMs: 160000, appliedMs: 160000, cappedBy: 'none', sleeps: [50000, 50000, 50000, 10000] },
      { name: 'tool cap wins a tie', requestedMs: 200000, timeoutMs: 160000, appliedMs: 160000, cappedBy: 'tool-cap', sleeps: [50000, 50000, 50000, 10000] },
      { name: 'zero settings timeout', requestedMs: 100000, timeoutMs: 0, appliedMs: 0, cappedBy: 'settings-timeout', sleeps: [] },
      { name: 'backward clock', requestedMs: 100000, timeoutMs: 600000, appliedMs: 100000, cappedBy: 'none', elapsed: -5000, sleeps: [50000, 50000, 5000] },
      { name: 'registration exhausts polling budget', requestedMs: 100000, timeoutMs: 600000, appliedMs: 100000, cappedBy: 'none', elapsed: 100001, sleeps: [] },
    ])('wait cap cases: $name', async ({ requestedMs, timeoutMs, appliedMs, cappedBy, elapsed = 0, sleeps }) => {
      const f = waitFixture({ timeout: true, registrationElapsedMs: elapsed,
        settings: { adoption: { timeoutMs, pollMs: 50000 } } });
      const r = await f.run({ waitAdoptionMs: requestedMs });
      expect(r).toMatchObject({ ok: true, result: 'registered-pending', stopReason: null,
        adoption: { code: 1, reason: 'rebuild-state-unreadable' } });
      expect(f.sleeps).toEqual(sleeps);
      expect(f.calls.filter(({ args }) => args[0] === '-C')).toHaveLength(sleeps.length + 1);
      expect(r.wait).toEqual({ requestedMs: requestedMs ?? 0, appliedMs, cappedBy, usedBeforeWaitMs: Math.max(0, elapsed) });
      const clause = cappedBy === 'none' ? `Polled up to ${appliedMs / 1000} s;`
        : `Polled up to ${appliedMs / 1000} s of the ${requestedMs / 1000} s asked (${cappedBy === 'tool-cap' ? 'tool cap' : 'settings timeout'});`;
      expect(r.message).toContain(`${clause} registration used ${Math.max(0, elapsed) / 1000} s.`);
    });

    const alert = { at: new Date(0).toISOString(), ref: BASE.branch, kind: 'overlay-dropped-smoke-failed' };
    it.each([
      ['adopted', {}, { ok: true, result: undefined, stopReason: null, adoption: { code: 0, at: new Date(0).toISOString() } }],
      ['refused', { alerts: JSON.stringify(alert) }, { ok: false, result: undefined, stopReason: 'adoption-refused', adoption: { refusal: alert } }],
      ['probe-error', { adoptionError: 2 }, { ok: false, result: undefined, stopReason: 'check-unverifiable', adoption: { code: 2, stdout: '', stderr: 'failed', error: 'failed' } }],
    ])('wait is reported on adopted, refused and probe-error results: %s', async (_, options, before) => {
      const f = waitFixture(options);
      const { wait, ...r } = await f.run();
      // Exact pre-change decision fields: reporting must not alter outcome or precedence.
      expect({ ok: r.ok, result: r.result, stopReason: r.stopReason, adoption: r.adoption }).toEqual(before);
      expect(f.sleeps).toEqual([]);
      expect(wait).toEqual({ requestedMs: 30, appliedMs: 30, cappedBy: 'none', usedBeforeWaitMs: 0 });
      expect(f.records.at(-1).wait).toEqual(wait);
    });

    it.each([
      ['swap cleanup refusal', { list: ['lane/old'], contained: ['lane/old'] }, 'swap-remove-failed'],
      ['thrown wait error', { timeout: true, onSleep: () => { throw new Error('interrupted'); } }, 'check-unverifiable'],
    ])('keeps the wait report after %s', async (_, options, stopReason) => {
      const f = waitFixture(options);
      const r = await f.run();
      expect(r).toMatchObject({ ok: false, stopReason });
      expect(r.wait).toEqual({ requestedMs: 30, appliedMs: 30, cappedBy: 'none', usedBeforeWaitMs: 0 });
      expect(f.records.at(-1).wait).toEqual(r.wait);
    });

    it.each([
      ['dry run', {}, { dryRun: true }, true, null],
      ['input refusal', {}, { sha: 'bad' }, false, 'bad-input'],
      ['unreadable readiness', { auditReadError: 'EACCES' }, {}, false, 'no-canonical-audit'],
    ])('omits wait before the adoption wait: %s', async (_, options, input, ok, stopReason) => {
      const f = waitFixture(options);
      const r = await f.run(input);
      expect(r).toMatchObject({ ok, stopReason });
      expect(r).not.toHaveProperty('wait');
      expect(f.records.at(-1)).not.toHaveProperty('wait');
      expect(f.sleeps).toEqual([]);
    });
  });

  it('--wait-adoption-ms opts into a bounded wait and is capped under 170 s', async () => {
    const f = fixture({ timeout: true, settings: { adoption: { timeoutMs: 600000, pollMs: 50000 } } });
    const r = await f.run({ waitAdoptionMs: 900000 });
    expect(r).toMatchObject({ ok: true, result: 'registered-pending' });
    expect(f.sleeps.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(160000);
    expect(f.sleeps.length).toBeGreaterThan(0);
  });
  it('explains refusals in plain words', async () => {
    expect(await fixture({}).run({ sha: 'abc1234' })).toMatchObject({ stopReason: 'bad-input', fallback: expect.stringContaining('full 40-character sha') });
    const noReady = await fixture({ ready: '', testCheck: async () => null }).run();
    expect(noReady.stopReason).toBe('no-ready'); expect(noReady.fallback).toMatch(/Complete the test check-run on this SHA.*labels only/);
    const moved = await fixture({ tip: 'e'.repeat(40) }).run();
    expect(moved).toMatchObject({ stopReason: 'no-ready', fallback: expect.stringContaining(`branch tip is ${'e'.repeat(40)}`) });
  });
  it.each([undefined, '/custom/rebuild-state'])('adoption timeout reports the active build from the daemon state directory: %s', async (directory) => {
    const target = 'd'.repeat(40), startedAt = '2026-10-26T11:59:00.000Z';
    const f = fixture({ timeout: true, env: directory ? { WE_DAEMON_STATE_DIR: directory } : {},
      rebuildState: { building: { target, startedAt, pid: 123 } } });
    const r = await f.run();
    expect(r).toMatchObject({ ok: true, result: 'registered-pending', registered: true, adopted: false,
      adoption: { reason: 'rebuild-building' } });
    expect(r.fallback).toContain(target.slice(0, 7));
    expect(r.fallback).toContain(startedAt);
    expect(r.fallback).toContain('building');
    expect(f.reads).toContain(`${directory || '/home/test/.claude/daemon-self-sync-state'}/test-clone-key.rebuild.json`);
    expect(f.sleeps).toEqual([10, 10, 10]);
  });
  it.each([{}, { building: null }])('adoption timeout names an idle daemon and suggests catch-up with the last adoption: %j', async (state) => {
    const adoptedAt = '2026-10-26T11:00:00.000Z';
    const f = fixture({ timeout: true, rebuildState: { ...state, adopted: { at: adoptedAt, head: TREE } } });
    const r = await f.run();
    expect(r).toMatchObject({ ok: true, result: 'registered-pending', registered: true, adopted: false,
      adoption: { reason: 'daemon-not-refreshing' } });
    expect(r.fallback).toContain('catch-up');
    expect(r.fallback).toContain(adoptedAt);
    expect(f.reads).toContain('/home/test/.claude/daemon-self-sync-state/test-clone-key.rebuild.json');
  });
  it.each([
    ['missing', {}],
    ['permission denied', { rebuildStateReadError: true }],
    ['malformed JSON', { rebuildStateRaw: '{broken' }],
  ])('adoption timeout reports unreadable rebuild evidence: %s', async (_, options) => {
    const f = fixture({ timeout: true, ...options });
    const r = await f.run();
    expect(r).toMatchObject({ ok: true, result: 'registered-pending', registered: true, adopted: false,
      adoption: { reason: 'rebuild-state-unreadable' } });
    expect(r.fallback).toMatch(/rebuild.state.*unreadable|unreadable.*rebuild.state/i);
    expect(f.reads).toContain('/home/test/.claude/daemon-self-sync-state/test-clone-key.rebuild.json');
  });
  it('waits for a missing daemon commit to become available before adoption', async () => {
    const f = fixture({ missingCandidate: true });
    expect(await f.run()).toMatchObject({ ok: true, registered: true, adopted: true });
    expect(f.sleeps).toEqual([10]);
  });
  it('a missing daemon commit remains pending until the adoption deadline', async () => {
    const f = fixture({ missingCandidate: true, missingForever: true });
    expect(await f.run()).toMatchObject({ ok: true, result: 'registered-pending', registered: true, adopted: false });
    expect(f.sleeps).toEqual([10, 10, 10]);
  });
  it.each([false, true])('real Git keeps a fresh origin commit pending until daemon fetch/adoption or deadline (adopts: %s)', async (adopts) => {
    await withBareOrigin(async ({ origin, clone, seedOriginBranch, git }) => {
      seedOriginBranch(BASE.branch, { 'fresh.txt': 'fresh fix\n' });
      const sha = git(['rev-parse', `refs/heads/${BASE.branch}`], { cwd: origin }).trim();
      const initial = () => execFileSync('git', ['-C', clone, 'merge-base', '--is-ancestor', sha, 'HEAD'], { encoding: 'utf8', stdio: 'pipe' });
      expect(initial).toThrow(/Command failed/);
      const f = fixture({ sha,
        adoptionExec: (args, config) => execFileSync('git', ['-C', clone, ...args.slice(2)], { ...config, env: { ...config.env, PATH: process.env.PATH } }),
        onSleep: () => { if (adopts) { git(['fetch', 'origin', BASE.branch]); git(['merge', '--ff-only', 'FETCH_HEAD']); } },
      });
      expect(await f.run()).toMatchObject(adopts
        ? { ok: true, registered: true, adopted: true }
        : { ok: true, registered: true, adopted: false, result: 'registered-pending' });
      expect(f.sleeps).toEqual(adopts ? [10] : [10, 10, 10]);
    });
  });
  it.each([{ adoptionError: 128 }, { adoptionError: -1 }, { missingCandidate: true, badHead: true }])('fails closed on unrelated adoption probe failures: %j', async (options) => {
    const f = fixture(options);
    expect((await f.run()).stopReason).toBe('check-unverifiable');
    expect(f.sleeps).toEqual([]);
  });
  it.each([0, 1])('retries ancestry when a daemon fetch completes during missing-object diagnosis (retry exit: %s)', async (retryCode) => {
    let probes = 0;
    const f = fixture({ adoptionExec: (args) => {
      if (args[2] === 'rev-parse') return SHA;
      probes++;
      if (probes === 1) throw Object.assign(new Error('missing before fetch'), { status: 128 });
      if (retryCode === 1) throw Object.assign(new Error('not adopted yet'), { status: 1 });
      return '';
    } });
    expect(await f.run()).toMatchObject(retryCode === 0
      ? { ok: true, registered: true, adopted: true }
      : { ok: true, result: 'registered-pending', registered: true, adopted: false });
    expect(probes).toBe(retryCode === 0 ? 2 : 5);
    expect(f.sleeps).toEqual(retryCode === 0 ? [] : [10, 10, 10]);
  });
  it.each([false, true])('binds add admission to the approved SHA despite a racing branch advance (merge: %s)', async (behind) => {
    const f = fixture({ behind, advanceDuringAdd: true, list: ['lane/old'], contained: ['lane/old'] });
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'register-failed', adopted: false });
    expect(f.admitted).toEqual([]);
    expect(mutations(f, 'remove')).toEqual([]);
    expect(f.calls.some((c) => c.args[0] === '-C')).toBe(false);
  });
  it.each(['{}', '{broken', JSON.stringify({ conflictCheck: { ok: true, clean: true, candSha: TREE } })])('refuses incomplete or mismatched add evidence before replacing prior registrations: %s', async (addRaw) => {
    const f = fixture({ addRaw, list: ['lane/old'], contained: ['lane/old'] });
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'register-failed', adopted: false });
    expect(mutations(f, 'remove')).toEqual([]);
  });
  it.each(['refuse', ' refuse '])('preserves restrictive no-PR policy through the real resolver: %s', async (value) => {
    const f = fixture({ env: { WE_OVERLAY_NO_PR: value } });
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'check-unverifiable', registered: false, adopted: false });
    expect(f.admitted).toEqual([]);
    expect(mutations(f, 'add')).toEqual([]);
    expect(f.calls.find((c) => c.cmd === 'node').config.env.WE_OVERLAY_NO_PR).toBe('refuse');
  });
  it.each(['warn', '', 'invalid'])('does not forward a weaker no-PR override over a restrictive file policy: %s', async (value) => {
    const f = fixture({ env: { WE_OVERLAY_NO_PR: value }, safetySettings: { overlaySafety: { noPr: 'refuse' } } });
    expect(await f.run()).toMatchObject({ ok: false, registered: false, adopted: false });
    expect(f.admitted).toEqual([]);
    expect(f.calls.every((call) => !Object.hasOwn(call.config.env, 'WE_OVERLAY_NO_PR'))).toBe(true);
  });
  it.each(['alerts', 'events'])('adoption-refused reads %s and stops even if HEAD contains candidate', async (file) => {
    const f = fixture({ [file]: JSON.stringify({ at: new Date(0).toISOString(), ref: BASE.branch, kind: 'conflict-dropped' }) }); expect((await f.run()).stopReason).toBe('adoption-refused');
  });
  it.each([undefined, '/custom/overlays', '~/custom-overlays'])('reads refusal files with injected clone key and overlay directory: %s', async (directory) => {
    const f = fixture({ env: directory ? { WE_DAEMON_OVERLAY_DIR: directory } : {} });
    expect((await f.run()).ok).toBe(true);
    expect(f.cloneRoots).toEqual(['/home/test/workspace/wev-control']);
    const root = directory === '~/custom-overlays' ? '/home/test/custom-overlays' : directory || '/home/test/.claude/daemon-overlays';
    expect(f.reads).toContain(`${root}/test-clone-key.alerts.jsonl`);
    expect(f.reads).toContain(`${root}/test-clone-key.events.jsonl`);
  });
  it('uses the loader argv contract for checks, list and add while refusing unsafe cleanup', async () => {
    const f = fixture({ list: ['lane/old'], contained: ['lane/old'] });
    expect(await f.run({ why: 'tested change' })).toMatchObject({ ok: false, adopted: true, detail: 'mutable-registration' });
    const calls = f.calls.filter((c) => c.cmd === 'node').map((c) => c.args.slice(1));
    const clone = '--clone=/home/test/workspace/wev-control';
    expect(calls).toEqual([
      ['add', clone, '--ref=lane/new', '--check', `--expected-sha=${SHA}`, '--json'],
      ['list', clone, '--json'],
      ['add', clone, '--ref=lane/new', `--expected-sha=${SHA}`, '--reason=tested change', '--by=tester', '--json'],
    ]);
    const addIndex = f.calls.findIndex((c) => c.cmd === 'node' && c.args.includes('--by=tester'));
    expect(f.calls.slice(addIndex - 2, addIndex).map((c) => c.args)).toEqual([
      ['fetch', 'origin', BASE.branch], ['rev-parse', `origin/${BASE.branch}`],
    ]);
  });
  it('ignores old refusals and unrelated events', async () => {
    const f = fixture({ events: JSON.stringify({ at: new Date(-1).toISOString(), ref: BASE.branch, event: 'removed' }), alerts: JSON.stringify({ at: new Date(0).toISOString(), ref: 'lane/else', event: 'refused' }) }); expect((await f.run()).ok).toBe(true);
  });
  // R310 (incident 2026-11-01): a superseded registration and old tops froze two daemons for hours.
  describe('auto-retire and replace (R310)', () => {
    const retireOld = (extra = {}) => ({ retirePlan: ({ rows }) => rows.map((row) => (row.ref === 'lane/old'
      ? { ref: 'lane/old', action: 'retire', reason: 'superseded', tip: TREE, pr: 6056, evidence: { supersededBy: 6132 }, ...extra }
      : { ref: row.ref, action: 'keep', reason: 'unique-commits-not-on-main' })) });
    it('retires a proved registration before staleness checks, so it no longer blocks the load', async () => {
      const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'], staleChanged: { 'lane/old': 'M\0x\0' }, ...retireOld() });
      const r = await f.run();
      expect(r).toMatchObject({ ok: true, adopted: true, retired: [{ ref: 'lane/old', reason: 'superseded', tip: TREE, pr: 6056 }], stale: [] });
      expect(f.retirePlanner).toHaveBeenCalledWith(expect.objectContaining({ rows: [{ ref: 'lane/old' }] }));
      const [call] = mutations(f, 'retire');
      expect(call.args).toEqual(expect.arrayContaining(['--ref=lane/old', `--expected-tip=${TREE}`, `--expected-entry=${JSON.stringify({ ref: 'lane/old' })}`, '--reason=superseded']));
      expect(r.staleChecks).toEqual({});
    });
    it('the same blocked load without a proved retirement still stops on the stale registration', async () => {
      const f = fixture({ list: ['lane/old'], conflicts: ['lane/old'], staleChanged: { 'lane/old': 'M\0x\0' } });
      expect(await f.run()).toMatchObject({ ok: false, stopReason: 'stale-registration', retired: [] });
      expect(mutations(f, 'retire')).toEqual([]);
    });
    it('settles drop intents left by an interrupted retire before planning', async () => {
      const f = fixture({ list: ['lane/old'], contained: ['lane/old'], pendingDrops: '{"pending":[{"ref":"lane/x"}]}' });
      await f.run();
      expect(f.reads).toContain('/home/test/.claude/daemon-overlays/test-clone-key.json.drop-pending');
      expect(mutations(f, 'recover-drops')).toHaveLength(1);
      expect(f.records[0]).toMatchObject({ dropRecovery: { settled: [{ ref: 'lane/x', outcome: 'restored' }] } });
      // The settle runs before the listing, so a restored registration takes part in every later check.
      const settleAt = f.calls.findIndex((c) => c.cmd === 'node' && c.args[1] === 'recover-drops');
      expect(settleAt).toBeLessThan(f.calls.findIndex((c) => c.cmd === 'node' && c.args[1] === 'list'));
      const quiet = fixture({ list: ['lane/old'], contained: ['lane/old'] });
      await quiet.run();
      expect(mutations(quiet, 'recover-drops')).toEqual([]);
    });
    it('stops before planning or registering when drop intents stay unsettled', async () => {
      const f = fixture({ list: ['lane/old'], pendingDrops: '{"pending":[{"ref":"lane/x"}]}', recoverRaw: JSON.stringify({ settled: [], pending: [{ ref: 'lane/x' }] }), ...retireOld() });
      expect(await f.run()).toMatchObject({ ok: false, stopReason: 'drop-recovery-failed', registered: false });
      expect(f.retirePlanner).not.toHaveBeenCalled();
      expect(mutations(f, 'add')).toEqual([]);
    });
    it('dry-run reports wouldRetire and retires nothing', async () => {
      const f = fixture({ list: ['lane/old'], ...retireOld() });
      expect(await f.run({ dryRun: true })).toMatchObject({ ok: true, wouldRetire: [{ ref: 'lane/old', reason: 'superseded', tip: TREE }] });
      expect(mutations(f, 'retire')).toEqual([]);
      expect(f.registrations.has('lane/old')).toBe(true);
    });
    it('stops without registering when the loader refuses a proved retirement', async () => {
      const f = fixture({ list: ['lane/old'], retireRefuses: 'lane/old', ...retireOld() });
      expect(await f.run()).toMatchObject({ ok: false, stopReason: 'retire-refused', retireRefused: [{ ref: 'lane/old', refused: 'tip-moved' }], registered: false });
      expect(mutations(f, 'add')).toEqual([]);
    });
    it('ignores planner decisions for unlisted refs, the candidate itself, or without a full tip', async () => {
      const f = fixture({ list: ['lane/old'], contained: ['lane/old'], retirePlan: () => [
        { ref: 'lane/ghost', action: 'retire', reason: 'in-main', tip: TREE },
        { ref: 'lane/old', action: 'retire', reason: 'in-main', tip: 'short' },
      ] });
      await f.run();
      expect(mutations(f, 'retire')).toEqual([]);
      expect(f.retirePlanner.mock.calls[0][0].rows.map((row) => row.ref)).not.toContain(BASE.branch);
    });
    it('hands the planner the FULL registry as proof context while still never planning the candidate (R10)', async () => {
      const f = fixture({ list: ['lane/old', BASE.branch], contained: ['lane/old'] });
      await f.run({ dryRun: true });
      const call = f.retirePlanner.mock.calls[0][0];
      expect(call.rows.map((row) => row.ref)).toEqual(['lane/old']);
      expect(call.proofRows.map((row) => row.ref)).toEqual(['lane/old', BASE.branch]);
    });
    it('retire-only mode drops proved registrations with no candidate and no ready record', async () => {
      const f = fixture({ list: ['lane/old', 'lane/live'], ready: '', ...retireOld() });
      const r = await f.run({ branch: '', sha: '', retire: true });
      expect(r).toMatchObject({ ok: true, retired: [{ ref: 'lane/old' }], registered: false });
      expect([...f.registrations.keys()]).toEqual(['lane/live']);
      expect(mutations(f, 'add')).toEqual([]);
    });
    it('force-adopt (R508) is refused without a ruling id + quote and never registers or adopts anything', async () => {
      const f = fixture({ list: [], ready: '' });
      const r = await f.run({ forceAdopt: true });
      expect(r).toMatchObject({ ok: false, stopReason: 'force-adopt-refused', forceAdopt: { requested: false, refused: 'no-ruling' } });
      const r2 = await f.run({ forceAdopt: true, ruling: 'R508', quote: 'this quote is not in any ruling' });
      expect(r2).toMatchObject({ ok: false, forceAdopt: { requested: false } });
      expect(mutations(f, 'add')).toEqual([]);
    });
    describe('force-adopt (R508) positive and dry-run wiring', () => {
      const QUOTE = 'adopt the build now even though smoke failed';
      const forceFixture = (t) => {
        const dir = mkdtempSync(join(tmpdir(), 'pl-force-'));
        t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
        const rulings = join(dir, 'rulings.md');
        writeFileSync(rulings, `## R508 — x\nOperator "Yes": ${QUOTE}.\n`);
        const state = join(dir, 'state');
        return { state, f: fixture({ list: [], ready: '', env: { WE_RULINGS_FILE: rulings, WE_DAEMON_STATE_DIR: state } }) };
      };
      const pending = (f, state) => {
        const files = nodeFs.existsSync(state) ? nodeFs.readdirSync(state).filter((n) => n.endsWith('.force-adopt.json')) : [];
        return files.map((n) => JSON.parse(nodeFs.readFileSync(join(state, n), 'utf8')));
      };
      it('a valid ruling + verbatim quote queues exactly one request and registers nothing', async (t) => {
        const { f, state } = forceFixture(t);
        const r = await f.run({ forceAdopt: true, ruling: 'R508', quote: QUOTE });
        expect(r).toMatchObject({ ok: true, forceAdopt: { requested: true, dryRun: false, ruling: 'R508', sha: SHA } }); // echoes the bound build
        expect(pending(f, state)).toMatchObject([{ ruling: 'R508', quote: QUOTE, sha: SHA }]); // bound to the build named on the command
        expect(mutations(f, 'add')).toEqual([]);
      });
      it('a request that names no build is refused and arms nothing (no-sha)', async (t) => {
        const { f, state } = forceFixture(t);
        const r = await f.run({ forceAdopt: true, ruling: 'R508', quote: QUOTE, sha: '' });
        expect(r).toMatchObject({ ok: false, stopReason: 'force-adopt-refused', forceAdopt: { requested: false, refused: 'no-sha' } });
        expect(pending(f, state)).toEqual([]);
      });
      it('--dry-run validates but arms nothing (requested:false, dryRun:true, no request file)', async (t) => {
        const { f, state } = forceFixture(t);
        const r = await f.run({ forceAdopt: true, ruling: 'R508', quote: QUOTE, dryRun: true });
        expect(r).toMatchObject({ ok: true, forceAdopt: { requested: false, dryRun: true, ruling: 'R508' } });
        expect(pending(f, state)).toEqual([]);
      });
      it('a dry run with a bad quote is still refused', async (t) => {
        const { f, state } = forceFixture(t);
        const r = await f.run({ forceAdopt: true, ruling: 'R508', quote: 'this quote is not in any ruling', dryRun: true });
        expect(r).toMatchObject({ ok: false, forceAdopt: { requested: false, refused: 'quote-not-in-ruling' } });
        expect(pending(f, state)).toEqual([]);
      });
    });
    it('declares the force-adopt operation inputs', () => {
      const op = prototypeLoadOperation();
      expect(Object.keys(op.input)).toEqual(expect.arrayContaining(['force-adopt', 'ruling', 'quote']));
    });
    it('replace swaps a contained old top in one loader command, with no retained-registration stop', async () => {
      const f = fixture({ list: ['lane/old'], contained: ['lane/old'] });
      const r = await f.run({ replace: 'lane/old' });
      expect(r).toMatchObject({ ok: true, adopted: true, replaced: 'lane/old', registered: true, stopReason: null });
      expect(mutations(f, 'add')).toEqual([]);
      expect(mutations(f, 'remove')).toEqual([]);
      expect(mutations(f, 'replace')[0].args).toEqual(expect.arrayContaining(['--ref=lane/new', '--replaces=lane/old', `--expected-sha=${SHA}`]));
      expect([...f.registrations.keys()]).toEqual(['lane/new']);
    });
    it('replace refuses an old top whose commits the new top lacks, and changes nothing', async () => {
      const f = fixture({ list: ['lane/old'] });
      expect(await f.run({ replace: 'lane/old' })).toMatchObject({ ok: false, stopReason: 'replace-not-contained', registered: false });
      expect(mutations(f, 'replace')).toEqual([]);
      expect([...f.registrations.keys()]).toEqual(['lane/old']);
    });
    it('replace refuses an unregistered old ref', async () => {
      const f = fixture({ list: [] });
      expect(await f.run({ replace: 'lane/old' })).toMatchObject({ ok: false, stopReason: 'bad-input' });
      expect(mutations(f, 'replace')).toEqual([]);
    });
  });
  it('happy path pins full command sequence, safe env and recorded provenance', async () => {
    const f = fixture(); const r = await f.run({ why: 'load tested patch' }); expect(r).toMatchObject({ ok: true, registered: true, adopted: true, stopReason: null, cloneSource: 'settings:prototype-load.json#daemons.control.clone' });
    expect(f.calls.map((c) => c.cmd === 'node' ? `${c.args[1]}${c.args.includes('--check') ? ':check' : ''}` : c.args[0])).toEqual(['fetch', 'merge-base', 'fetch', 'rev-parse', 'fetch', 'diff', 'merge-base', 'diff', 'add:check', 'list', 'fetch', 'rev-parse', 'add', '-C']);
    expect(f.records[0]).toMatchObject({ path: '/home/test/records', daemon: 'control', branch: BASE.branch, sha: SHA, effectiveRef: BASE.branch, effectiveSha: SHA, dryRun: false, ok: true, registered: true, adopted: true, why: 'load tested patch' });
    expect(r.settings.sources['daemons.control.clone']).toBe('tool'); expect(r.settings.log).toContain('wev-control');
  });
  it('already registered is idempotent but still waits for adoption', async () => {
    const f = fixture({ list: [BASE.branch] }); expect((await f.run()).registered).toBe('already'); expect(mutations(f, 'add')).toHaveLength(0); expect(f.calls.at(-1).args[0]).toBe('-C');
  });
  it('dry-run checks original ref and records without push/add/remove or adoption', async () => {
    const f = fixture({ behind: true, list: ['lane/old'], contained: ['lane/old'] }); const r = await f.run({ dryRun: true }); expect(r.ok).toBe(true); expect(r.wouldMerge.ref).toBe('lane/new-m1'); expect(r.wouldRegister).toBe(true); expect(r.effectiveRef).toBe(BASE.branch); expect(r.wouldRemove).toEqual([]); expect(r.wouldRetain).toEqual(['lane/old']); expect(r.wouldStopReason).toBe('swap-remove-failed');
    expect(f.calls.some((c) => ['push', 'commit-tree', '-C'].includes(c.args[0]))).toBe(false); expect(mutations(f, 'add')).toHaveLength(0); expect(mutations(f, 'remove')).toHaveLength(0); expect(f.records[0].dryRun).toBe(true);
  });
  it('resolves plist WorkingDirectory with logged source', async () => { const f = fixture(); const r = await f.run({ daemon: 'review' }); expect(r.cloneSource).toBe('plist:com.we.review-daemon'); expect(r.clone).toBe('/home/test/workspace/review'); expect(f.calls[0].cmd).toBe('plutil'); });
  it('drain override selects CODE clone without reading plist', async () => { const f = fixture(); const r = await f.run({ daemon: 'drain' }); expect(r.clone).toBe('/home/test/workspace/.lanes/we-drain-daemon/code'); expect(f.calls.some((c) => c.cmd === 'plutil')).toBe(false); });
  it('unknown-daemon records without executing anything', async () => { const f = fixture(); expect((await f.run({ daemon: 'unknown' })).stopReason).toBe('unknown-daemon'); expect(f.calls).toHaveLength(0); expect(f.records).toHaveLength(1); });
  it('unreadable readiness fails closed and records the read failure', async () => {
    const f = fixture({ readError: true }); expect(await f.run()).toMatchObject({ stopReason: 'no-ready', detail: 'readiness-unreadable', fallback: expect.any(String) }); expect(f.calls).toHaveLength(0); expect(f.records[0].error).toContain('permission denied');
  });
  it.each([{ listRaw: '{}' }, { listRaw: '{broken' }, { checkRaw: '{"check":{"ok":true,"clean":false}}' }])('incomplete loader evidence refuses admission: %j', async (options) => {
    const f = fixture(options); expect((await f.run()).stopReason).toBe('check-unverifiable'); expect(mutations(f, 'add')).toHaveLength(0);
  });
  it('oversized subprocess output fails closed with an operator fallback', async () => {
    const f = fixture({ execFailure: 'diff' }); const r = await f.run(); expect(r.stopReason).toBe('check-unverifiable'); expect(r.error).toContain('maxBuffer'); expect(r.fallback).toContain('Inspect'); expect(mutations(f, 'add')).toHaveLength(0);
    expect(f.calls.every((c) => c.config.maxBuffer > 0 && c.config.timeout > 0)).toBe(true);
  });
  it('dry-run preserves already registered evidence', async () => {
    const f = fixture({ list: [BASE.branch] }); const r = await f.run({ dryRun: true }); expect(r.registered).toBe('already'); expect(r.wouldRegister).toBe(false); expect(mutations(f, 'add')).toHaveLength(0);
  });
  it('pure comparison handles renames, copies and exact path equality', () => {
    expect(changedPaths('R100\0old path\0new path\0C80\0from\0to\0')).toEqual(['from', 'new path', 'old path', 'to']);
    expect(comparePaths(['x'], ['y'])).toEqual({ outside: ['y'], missing: ['x'] });
    expect(nextMergeRef(BASE.branch, `${SHA}\trefs/heads/lane/new-m9\n${SHA}\trefs/heads/lane/new-mabc`)).toBe('lane/new-m10');
    expect(() => changedPaths('M\0')).toThrow();
  });
  it('declaration exposes verdict and marks transaction as writing', () => {
    const declaration = prototypeLoadOperation(); expect(declaration.name).toBe('prototype-load'); expect(declaration.verdictFrom).toBe('assess');
  });
  it('derived CLI and engine await the transaction and publish its JSON verdict', async () => {
    const f = fixture({ ready: '' });
    const declaration = prototypeLoadOperation();
    const argv = [`--branch=${BASE.branch}`, `--sha=${SHA}`, '--daemon=control', '--tests-run=case-1', '--audit=NOT WEAKENED', '--dry-run', '--json'];
    const parsed = parseOperationArgv(declaration, argv);
    expect(parsed.errors).toEqual([]);
    const registry = createRegistry(); registry.register(declaration);
    let run = startRun({ op: declaration.name, id: 'prototype-test', input: parsed.input, registry });
    run = advance(run, { registry });
    expect(f.calls).toHaveLength(0);
    run = (await applyPendingEffects(run, { store: createMemoryRunStore(), sinks: { [PROTOTYPE_LOAD_EFFECT]: (input) => f.run(input) } })).run;
    run = advance(run, { registry }); run = advance(run, { registry });
    expect(run.verdict).toMatchObject({ ok: true, dryRun: true, registered: false, adopted: false });
    expect(JSON.parse(JSON.stringify(run.verdict)).gate.source).toBe('canonical-check-run');
  });
  it('publishes incomplete cleanup through the declared operation without losing adoption evidence', async () => {
    const f = fixture({ list: ['lane/old'], contained: ['lane/old'], changeAfterContainment: 'tip advanced' });
    const declaration = prototypeLoadOperation();
    const registry = createRegistry(); registry.register(declaration);
    const parsed = parseOperationArgv(declaration, [`--branch=${BASE.branch}`, `--sha=${SHA}`, '--daemon=control', '--json']);
    let run = startRun({ op: declaration.name, id: 'prototype-retention-test', input: parsed.input, registry });
    run = advance(run, { registry });
    run = (await applyPendingEffects(run, { store: createMemoryRunStore(), sinks: { [PROTOTYPE_LOAD_EFFECT]: (input) => f.run(input) } })).run;
    run = advance(run, { registry }); run = advance(run, { registry });
    expect(run.verdict).toMatchObject({ ok: false, adopted: true, stopReason: 'swap-remove-failed', detail: 'mutable-registration', removed: [], removedTips: {} });
    expect(mutations(f, 'remove')).toEqual([]);
    expect(f.registrations.has('lane/old')).toBe(true);
  });
});

// R503 part 2 — a canonical audit for a rebased/merged head carries to the live head when the net-diff fingerprint is unchanged.
describe('canonicalAuditEvidence fingerprint carry (R503)', () => {
  const FP = 'e'.repeat(64), OTHER_FP = '1'.repeat(64), OLD = 'd'.repeat(40);
  const old = (o = {}) => auditRecord({ head: OLD, fingerprint: FP, ...o });
  it('carries an audit of an older head whose fingerprint equals the live one', () => {
    const record = old();
    expect(prototypeLoad.canonicalAuditEvidence([record], SHA, () => true, FP)).toEqual({ ok: true, record });
  });
  it('a real code change (different fingerprint) does not carry', () => {
    expect(prototypeLoad.canonicalAuditEvidence([old()], SHA, () => true, OTHER_FP)).toEqual({ ok: false, reason: 'no-record' });
  });
  it.each([['unreadable live fingerprint', null], ['malformed live fingerprint', 'zz']])('%s never carries', (_, live) => {
    expect(prototypeLoad.canonicalAuditEvidence([old()], SHA, () => true, live)).toEqual({ ok: false, reason: 'no-record' });
  });
  it('a record without a stored fingerprint never carries', () => {
    expect(prototypeLoad.canonicalAuditEvidence([old({ fingerprint: undefined })], SHA, () => true, FP)).toEqual({ ok: false, reason: 'no-record' });
  });
  it('a WEAKENED audit on the carried head blocks', () => {
    expect(prototypeLoad.canonicalAuditEvidence([old({ verdict: 'WEAKENED' })], SHA, () => true, FP)).toEqual({ ok: false, reason: 'weakened' });
  });
  // The carry veto must judge a carried head's WEAKENED verdicts exactly as findAudit does (round 3): a record findAudit
  // rejects, or supersedes, or never consults must not block a carry; a record it accepts still must (fail closed).
  describe('carry veto follows findAudit', () => {
    const OTHER_BASE = 'f'.repeat(40);
    const carried = (...extra) => prototypeLoad.canonicalAuditEvidence([old(), ...extra], SHA, () => true, FP);
    it.each([
      ['a contradictory-findings WEAKENED record', { verdict: 'WEAKENED', findings: ['NOT WEAKENED'] }],
      ['a contradictory-findings WEAKENED record (zero-width and line-break shapes)', { verdict: 'WEAKENED', findings: ['note\n\u200BNOT WEAKENED'] }],
      ['a WEAKENED record with an unparseable timestamp', { verdict: 'WEAKENED', at: 'not-a-date' }],
      ['a WEAKENED record with a malformed base', { verdict: 'WEAKENED', base: 'zz' }],
      ['a WEAKENED empty-diff record (base equals head)', { verdict: 'WEAKENED', base: OLD }],
    ])('%s on the carried head does not block the carry', (_, overrides) => {
      expect(carried(old({ fingerprint: undefined, base: OTHER_BASE, at: '2026-10-22T12:00:00Z', ...overrides })).ok).toBe(true);
    });
    it('a WEAKENED verdict superseded by a later NOT WEAKENED on the same base does not block (latest wins)', () => {
      const weak = old({ fingerprint: undefined, base: OTHER_BASE, verdict: 'WEAKENED', at: '2026-10-21T12:00:00Z' });
      const fixed = old({ fingerprint: undefined, base: OTHER_BASE, at: '2026-10-22T12:00:00Z' });
      expect(carried(weak, fixed).ok).toBe(true);
    });
    it('a valid WEAKENED verdict that is the latest for its base still blocks, even next to a contradictory pass', () => {
      const weak = old({ fingerprint: undefined, base: OTHER_BASE, verdict: 'WEAKENED', at: '2026-10-22T12:00:00Z' });
      const earlierPass = old({ fingerprint: undefined, base: OTHER_BASE, at: '2026-10-21T12:00:00Z' });
      const contradictoryLaterPass = old({ fingerprint: undefined, base: OTHER_BASE, at: '2026-10-23T12:00:00Z', findings: ['WEAKENED'] });
      expect(carried(earlierPass, weak)).toEqual({ ok: false, reason: 'weakened' });
      // a later pass findAudit rejects does not supersede the valid WEAKENED verdict
      expect(carried(earlierPass, weak, contradictoryLaterPass)).toEqual({ ok: false, reason: 'weakened' });
    });
  });
  describe('non-string head/base never alias a string one (trust boundary)', () => {
    const B = 'f'.repeat(40);
    it('an array-wrapped base cannot displace the veto of the real string base it stringifies to', () => {
      const weak = old({ fingerprint: undefined, base: B, verdict: 'WEAKENED', at: '2026-10-22T12:00:00Z' });
      const alias = old({ fingerprint: undefined, base: [B], at: '2026-10-23T12:00:00Z' });
      expect(prototypeLoad.canonicalAuditEvidence([old(), weak, alias], SHA, () => true, FP)).toEqual({ ok: false, reason: 'weakened' });
    });
    it('a carried array-based record is never a pass', () => {
      expect(prototypeLoad.canonicalAuditEvidence([old({ base: [TREE] })], SHA, () => true, FP)).toEqual({ ok: false, reason: 'no-record' });
    });
  });
  it('a carried record never lends its head other records without the fingerprint', () => {
    const other = old({ fingerprint: undefined, base: 'f'.repeat(40), at: '2026-10-21T12:00:00Z' });
    const weak = old({ fingerprint: undefined, base: '9'.repeat(40), verdict: 'WEAKENED', at: '2026-10-22T12:00:00Z' });
    expect(prototypeLoad.canonicalAuditEvidence([old(), other], SHA, () => true, FP)).toEqual({ ok: true, record: old() });
    // ...but a valid WEAKENED verdict on that head still blocks, fingerprint or not (fail closed)
    expect(prototypeLoad.canonicalAuditEvidence([old(), other, weak], SHA, () => true, FP)).toEqual({ ok: false, reason: 'weakened' });
    // a foreign-question record is not a valid verdict and neither blocks nor enables
    expect(prototypeLoad.canonicalAuditEvidence([old(), { ...weak, questionHash: 'foreign' }], SHA, () => true, FP)).toEqual({ ok: true, record: old() });
  });
  // AU1 PR-B: a current-question record for the carried head+base blocks a PRIOR-question pass even when carry
  // eligibility (a missing or differing fingerprint) dropped that current record from the eligible set.
  describe('prior-question pass vs an ineligible current-question record', () => {
    const PRIOR = 'c'.repeat(64);
    const opts = { priorQuestionHashes: [{ hash: PRIOR, acceptUntil: '2026-10-30T00:00:00Z' }], now: Date.parse('2026-10-22T13:00:00Z') };
    const prior = () => old({ questionHash: PRIOR });
    const carry = (...records) => prototypeLoad.canonicalAuditEvidence(records, SHA, () => true, FP, opts);
    it('the carried prior pass alone is a pass (the setting is live in this path)', () => {
      expect(carry(prior())).toEqual({ ok: true, record: prior() });
    });
    it.each([
      ['no fingerprint', { fingerprint: undefined }],
      ['a differing fingerprint', { fingerprint: '1'.repeat(64) }],
      ['an unusable timestamp', { fingerprint: undefined, at: 'not-a-date' }],
      ['an unknown verdict', { fingerprint: undefined, verdict: 'MAYBE' }],
    ])('a current-question record with %s on the same head+base blocks the carried prior pass, in either order', (_, over) => {
      const current = old({ at: '2026-10-19T12:00:00Z', ...over });
      expect(carry(prior(), current)).toEqual({ ok: false, reason: 'no-record' });
      expect(carry(current, prior())).toEqual({ ok: false, reason: 'no-record' });
    });
    it('a current-question record for another base does not block the carried prior pass', () => {
      expect(carry(prior(), old({ fingerprint: undefined, base: 'f'.repeat(40) }))).toEqual({ ok: true, record: prior() });
    });
    // Round 6: a carried head's prior-question WEAKENED must not be hidden by an unusable current-question record for the
    // same head+base (findAudit lets that record block a prior PASS, which is fail-open for a negative verdict).
    describe('a carried prior-question WEAKENED hidden by an unusable current-question record', () => {
      const C = 'c'.repeat(40);
      const livePass = () => auditRecord({ head: SHA, at: '2026-10-19T12:00:00Z' });
      const weak = (o = {}) => old({ base: C, questionHash: PRIOR, verdict: 'WEAKENED', at: '2026-10-20T12:00:00Z', findings: ['x.mjs:1 guard removed'], ...o });
      const hider = (o = {}) => old({ base: C, at: '2026-10-21T12:00:00Z', findings: ['WEAKENED'], ...o });
      it('still blocks the live head pass, in any record order', () => {
        for (const records of [[livePass(), weak(), hider()], [hider(), weak(), livePass()], [weak(), livePass(), hider()]])
          expect(carry(...records)).toEqual({ ok: false, reason: 'weakened' });
      });
      it.each([
        ['unparsable time', { at: 'not-a-date' }],
        ['unknown verdict', { verdict: 'MAYBE' }],
      ])('also when the hiding current-question record has %s', (_, over) => {
        expect(carry(livePass(), weak(), hider(over))).toEqual({ ok: false, reason: 'weakened' });
      });
      it('a later prior-question NOT WEAKENED re-audit of that base supersedes it; an older one does not', () => {
        const fixed = (at) => old({ base: C, questionHash: PRIOR, at, findings: [] });
        expect(carry(livePass(), weak(), fixed('2026-10-20T18:00:00Z'), hider()).ok).toBe(true);
        expect(carry(livePass(), fixed('2026-10-20T06:00:00Z'), weak(), hider())).toEqual({ ok: false, reason: 'weakened' });
      });
      it('a newer own covered audit still supersedes it (fresh re-audit)', () => {
        const newer = auditRecord({ head: SHA, at: '2026-10-22T12:00:00Z' });
        expect(carry(livePass(), weak(), hider(), newer)).toEqual({ ok: true, record: newer });
      });
      it('a USABLE current-question re-audit of that base decides instead (findAudit alone)', () => {
        expect(carry(livePass(), weak(), old({ base: C, at: '2026-10-21T12:00:00Z' })).ok).toBe(true);
      });
      it('does not apply to an expired prior hash, a foreign hash, a rejected prior WEAKENED, or a prior NOT WEAKENED', () => {
        expect(carry(livePass(), weak({ at: '2026-08-01T00:00:00Z' }), hider()).ok).toBe(true);
        expect(carry(livePass(), weak({ questionHash: 'd'.repeat(64) }), hider()).ok).toBe(true);
        expect(carry(livePass(), weak({ findings: ['NOT WEAKENED'] }), hider()).ok).toBe(true);
        expect(carry(livePass(), weak({ verdict: 'NOT WEAKENED', findings: [] }), hider()).ok).toBe(true);
      });
    });
    // Round 5: a live-head in-window prior-question WEAKENED must veto a carried current-question pass even when
    // findAudit cannot use it (here: contradictory findings), and a usable one must keep blocking.
    describe('a live-head prior-question WEAKENED record', () => {
      const live = (o = {}) => auditRecord({ head: SHA, questionHash: PRIOR, verdict: 'WEAKENED', at: '2026-10-21T12:00:00Z', ...o });
      const carried = () => old({ at: '2026-10-19T12:00:00Z' });
      it('a usable in-window one blocks the carried current-question pass through canonicalAuditEvidence', () => {
        expect(carry(carried(), live())).toEqual({ ok: false, reason: 'weakened' });
        expect(carry(live(), carried())).toEqual({ ok: false, reason: 'weakened' });
      });
      it('an in-window one findAudit rejects (contradictory findings) still blocks the carried pass, in either order', () => {
        const unusable = live({ findings: ['NOT WEAKENED'] });
        expect(carry(carried(), unusable)).toEqual({ ok: false, reason: 'weakened' });
        expect(carry(unusable, carried())).toEqual({ ok: false, reason: 'weakened' });
      });
      it('an out-of-window or unknown-hash one does not block (and the carried pass still holds)', () => {
        expect(carry(carried(), live({ at: '2026-08-01T00:00:00Z', findings: ['NOT WEAKENED'] }))).toEqual({ ok: true, record: carried() });
        expect(carry(carried(), live({ questionHash: 'd'.repeat(64), findings: ['NOT WEAKENED'] }))).toEqual({ ok: true, record: carried() });
      });
      it('variant: an unusable WEAKENED on another base of the live head blocks a usable pass on a different base', () => {
        const Y = 'f'.repeat(40);
        const pass = old({ head: SHA, fingerprint: undefined, at: '2026-10-20T00:00:00Z' });
        const bad = { findings: ['NOT WEAKENED'], at: '2026-10-21T12:00:00Z' };
        expect(carry(pass, live({ base: Y, ...bad }))).toEqual({ ok: false, reason: 'weakened' });
        expect(carry(pass, live({ base: Y, questionHash: QUESTION_HASH, ...bad }))).toEqual({ ok: false, reason: 'weakened' });
        expect(carry(live({ base: Y, ...bad }), pass)).toEqual({ ok: false, reason: 'weakened' });
        // Only a later full-ledger decision clears an unusable negative on the same base.
        expect(carry(pass, live({ base: TREE, ...bad }))).toEqual({ ok: false, reason: 'weakened' });
        expect(carry(live({ base: TREE, ...bad }), pass)).toEqual({ ok: true, record: pass });
      });
      it('variant: an unparsable time on an unexpired prior-hash WEAKENED still blocks (fail closed), unless the hash expired', () => {
        expect(carry(carried(), live({ at: 'not-a-date', findings: ['NOT WEAKENED'] }))).toEqual({ ok: false, reason: 'weakened' });
        expect(carry(live({ at: 'not-a-date', findings: ['NOT WEAKENED'] }), carried())).toEqual({ ok: false, reason: 'weakened' });
        expect(carry(carried(), live({ at: 'not-a-date', questionHash: 'd'.repeat(64) }))).toEqual({ ok: true, record: carried() });
      });
      it('a prior-question NOT WEAKENED on the live head with contradictory findings blocks the carried pass', () => {
        expect(carry(carried(), live({ verdict: 'NOT WEAKENED', findings: ['WEAKENED'] }))).toEqual({ ok: false, reason: 'weakened' });
        expect(carry(carried(), live({ verdict: 'NOT WEAKENED', findings: ['WEAKENED'], at: '2026-08-01T00:00:00Z' })))
          .toEqual({ ok: true, record: carried() });
      });
    });
  });
  it('the base must still be covered by main', () => {
    expect(prototypeLoad.canonicalAuditEvidence([old()], SHA, () => false, FP)).toEqual({ ok: false, reason: 'no-record' });
  });
  it('the loader carries on a matching fingerprint and refuses on a differing or unreadable one', async () => {
    const audits = auditLines([old()]);
    const ok = await auditedFixture('refuse', { audits, auditBaseInMain: TREE, fingerprint: () => FP }).run();
    expect(ok).toMatchObject({ ok: true, canonicalAudit: { ok: true } });
    for (const fingerprint of [() => OTHER_FP, () => null, () => { throw new Error('boom'); }]) {
      const out = await auditedFixture('refuse', { audits, auditBaseInMain: TREE, fingerprint }).run();
      expect(out).toMatchObject({ ok: false, stopReason: 'no-canonical-audit', canonicalAudit: { ok: false, reason: 'no-record' } });
    }
  });
  // R503 red team round 5: a successful exact-sha load names only its own sha, so no live fingerprint is computed;
  // the readiness it appends must keep the stored fingerprint or the next rebase of the same code cannot carry.
  it('an exact-sha load keeps the stored fingerprint so a later rebase still carries', async () => {
    const stored = 'e'.repeat(64), rebased = '9'.repeat(40);
    const ready = auditLines([{ ref: BASE.branch, sha: SHA, fingerprint: stored, tests: 'green', audit: 'NOT WEAKENED' }]);
    const audits = auditLines([auditRecord({ fingerprint: stored })]);
    const first = auditedFixture('refuse', { ready, audits, auditBaseInMain: TREE, fingerprint: () => stored });
    expect(await first.run()).toMatchObject({ ok: true, canonicalAudit: { ok: true } });
    expect(first.readyWrites.at(-1)).toMatchObject({ sha: SHA, fingerprint: stored });
    const appended = first.readyWrites.map(({ path, ...record }) => record);
    const second = auditedFixture('refuse', { sha: rebased, ready: ready + auditLines(appended), audits, auditBaseInMain: TREE, fingerprint: () => stored });
    expect(await second.run()).toMatchObject({ ok: true, canonicalAudit: { ok: true } });
    // Unreadable or different live code still refuses: the inherited fingerprint never loosens the carry.
    for (const fingerprint of [() => '1'.repeat(64), () => null]) {
      const other = auditedFixture('refuse', { sha: rebased, ready: ready + auditLines(appended), audits, auditBaseInMain: TREE, fingerprint });
      expect(await other.run()).toMatchObject({ ok: false });
    }
  });
});

describe('overlay inventory cannot mark an unaudited exact SHA complete', () => {
  const ref = 'lane/fixture-m1', sha = 'a1b2c3d4'.repeat(5), parent = 'e5f6a7b8'.repeat(5);
  const green = (extra = {}) => ({ ref, sha, tests: 'green', audit: 'NOT WEAKENED', fingerprint: 'ab12'.repeat(16), ...extra });
  const judge = (records, ruled = []) => prototypeLoad.readyEvidence(records, { branch: ref, sha }, ruled, null);
  it('ready record for another sha on the same ref does not admit', () => {
    expect(judge([green({ sha: parent })])).toBeNull();
  });
  it('malformed ready input admits nothing', () => {
    expect(judge({ record: green() })).toBeNull();
    expect(judge([green({ sha: [sha] })])).toBeNull();
  });
  it('missing tests field admits nothing', () => {
    const { tests, ...missing } = green();
    expect(judge([missing])).toBeNull();
  });
  it('exact-sha green NOT WEAKENED record admits', () => {
    expect(judge([green()])).toEqual({ source: 'ready-record', record: green() });
  });
  it('latest record decides: green then red', () => {
    expect(judge([green(), green({ tests: 'red' })])).toBeNull();
  });
  it('latest record decides: red then green', () => {
    expect(judge([green({ tests: 'red' }), green()])).toEqual({ source: 'ready-record', record: green() });
  });
  it('ruled WEAKENED admits only with equal findings', () => {
    const records = [green({ audit: 'WEAKENED', auditRuling: 'R1', auditDisclosed: ['f1'] })];
    const entry = { ref, sha, ruling: 'R1', findings: ['f1'] };
    expect(judge(records, [entry])).toMatchObject({ source: 'ready-record', ruledWeakened: { ruling: 'R1', findings: ['f1'] } });
    expect(judge(records, [{ ...entry, findings: ['f2'] }])).toBeNull();
  });
});

// R503 part 3 — ready records and ruledWeakened entries carry to the live tip when the net-diff fingerprint matches.
describe('readyEvidence fingerprint carry (R503)', () => {
  const FP = 'e'.repeat(64), OTHER_FP = '1'.repeat(64), OLD = 'd'.repeat(40);
  const input = { branch: BASE.branch, sha: SHA };
  const findings = ['disclosed weakening'];
  const green = (o = {}) => ({ ref: BASE.branch, sha: OLD, fingerprint: FP, tests: 'green', audit: 'NOT WEAKENED', ...o });
  const weak = (o = {}) => green({ audit: 'WEAKENED', auditRuling: 'R396', auditDisclosed: findings, ...o });
  const entry = (o = {}) => ({ ref: BASE.branch, sha: OLD, fingerprint: FP, ruling: 'R396', findings, ...o });
  it('a ready record for an older sha carries when the fingerprints match', () => {
    const r = green();
    expect(prototypeLoad.readyEvidence([r], input, [], FP)).toEqual({ source: 'ready-record', record: r });
  });
  it.each([['changed code', OTHER_FP], ['unreadable live fp', null], ['malformed live fp', 'zz']])('%s does not carry a ready record', (_, live) => {
    expect(prototypeLoad.readyEvidence([green()], input, [], live)).toBeNull();
  });
  it('a non-string sha never passes validSha, so an array sha is never a carried or live record', () => {
    expect(prototypeLoad.validSha([OLD])).toBe(false);
    expect(prototypeLoad.validSha(OLD)).toBe(true);
    expect(prototypeLoad.readyEvidence([green({ sha: [OLD] })], input, [], FP)).toBeNull();
    expect(prototypeLoad.readyEvidence([green({ sha: [SHA] })], input, [], FP)).toBeNull();
  });
  it('retired warn mode treats an array-sha ready record as carried, never as the live head\'s own', async () => {
    // readyEvidence already refuses it; this pins the IO gate's own fail-closed compare if a record ever gets through.
    const ready = auditLines([green({ sha: [SHA] })]);
    const out = await auditedFixture('warn', { ready, audits: auditLines([auditRecord({ verdict: 'WEAKENED' })]), auditBaseInMain: TREE, fingerprint: () => FP }).run();
    expect(out.ok).toBe(false);
  });
  it('a record without a stored fingerprint, or for another ref, never carries', () => {
    expect(prototypeLoad.readyEvidence([green({ fingerprint: undefined })], input, [], FP)).toBeNull();
    expect(prototypeLoad.readyEvidence([green({ ref: 'lane/other' })], input, [], FP)).toBeNull();
  });
  it('a ruled-WEAKENED record plus entry carry when both fingerprints match the live one', () => {
    const r = weak();
    expect(prototypeLoad.readyEvidence([r], input, [entry()], FP)).toEqual({ source: 'ready-record', record: r, ruledWeakened: { ruling: 'R396', findings } });
  });
  it.each([
    ['entry fingerprint differs', [entry({ fingerprint: OTHER_FP })]],
    ['entry has no fingerprint and another sha', [entry({ fingerprint: undefined })]],
    ['entry for another ruling', [entry({ ruling: 'R397' })]],
    ['entry findings differ', [entry({ findings: ['other'] })]],
  ])('%s refuses the carry', (_, entries) => {
    expect(prototypeLoad.readyEvidence([weak()], input, entries, FP)).toBeNull();
  });
  it('carry keeps the sha for provenance: a record or entry without a valid originating sha never carries', () => {
    expect(prototypeLoad.readyEvidence([green({ sha: undefined })], input, [], FP)).toBeNull();
    expect(prototypeLoad.readyEvidence([green({ sha: 'invalid' })], input, [], FP)).toBeNull();
    expect(prototypeLoad.readyEvidence([weak()], input, [entry({ sha: 'invalid' })], FP)).toBeNull();
    expect(prototypeLoad.readyEvidence([weak()], input, [entry({ sha: undefined })], FP)).toBeNull();
  });
  it('the exact-sha path is unchanged without any fingerprint', () => {
    const r = weak({ sha: SHA, fingerprint: undefined });
    expect(prototypeLoad.readyEvidence([r], input, [entry({ sha: SHA, fingerprint: undefined })])).toMatchObject({ ruledWeakened: { ruling: 'R396' } });
  });
  it('the loader loads the live tip on a matching fingerprint and refuses with no-ready otherwise', async () => {
    const ready = auditLines([weak()]);
    const settings = { ruledWeakened: [entry()] };
    const ok = await auditedFixture('warn', { ready, settings, fingerprint: () => FP }).run();
    expect(ok).toMatchObject({ ok: true, gate: { ruledWeakened: { ruling: 'R396' } } });
    // A readable DIFFERENT fingerprint proves other code: readiness does not speak, so the audit gate refuses.
    const other = await auditedFixture('warn', { ready, settings, fingerprint: () => OTHER_FP }).run();
    expect(other).toMatchObject({ ok: false, stopReason: 'no-canonical-audit' });
    // An unreadable live fingerprint proves nothing, so the record's readable fingerprint still refuses (fail closed).
    for (const fingerprint of [() => null, () => { throw new Error('boom'); }]) {
      const out = await auditedFixture('warn', { ready, settings, fingerprint }).run();
      expect(out).toMatchObject({ ok: false, stopReason: 'no-ready', detail: 'no-fix-ready-record' });
    }
  });
});

// R503 red team rounds 1–2 — evidence precedence: the latest verdict per head (and base) wins, the live head's own
// evidence outranks carried evidence, and newer carried negative evidence blocks until the live head re-records.
describe('carried evidence precedence (R503 red team)', () => {
  const FP = 'e'.repeat(64), A = 'd'.repeat(40), C = '7'.repeat(40);
  const at = (h) => `2026-10-2${h}T12:00:00Z`;
  const audit = (o = {}) => auditRecord({ head: A, fingerprint: FP, ...o });
  it('round 1: a superseded WEAKENED audit of a carried head does not block its newer passing audit', () => {
    const pass = audit({ at: at(2) });
    expect(prototypeLoad.canonicalAuditEvidence([audit({ verdict: 'WEAKENED', at: at(1) }), pass], SHA, () => true, FP)).toEqual({ ok: true, record: pass });
  });
  it('round 1: a fresh live-head audit newer than an unsuperseded carried WEAKENED unblocks', () => {
    const fresh = auditRecord({ at: at(3) });
    expect(prototypeLoad.canonicalAuditEvidence([audit({ verdict: 'WEAKENED', at: at(1) }), fresh], SHA, () => true, FP)).toEqual({ ok: true, record: fresh });
    // and the superseded scenario plus a fresh live-head audit also loads
    expect(prototypeLoad.canonicalAuditEvidence([audit({ verdict: 'WEAKENED', at: at(1) }), audit({ at: at(2) }), fresh], SHA, () => true, FP)).toEqual({ ok: true, record: fresh });
  });
  it('a carried WEAKENED newer than the live head\'s own verdict still blocks', () => {
    expect(prototypeLoad.canonicalAuditEvidence([auditRecord({ at: at(1) }), audit({ verdict: 'WEAKENED', at: at(3) })], SHA, () => true, FP)).toEqual({ ok: false, reason: 'weakened' });
  });
  it('a live-head WEAKENED blocks an older or newer carried pass', () => {
    for (const [own, carried] of [[at(1), at(3)], [at(3), at(1)]]) {
      expect(prototypeLoad.canonicalAuditEvidence([audit({ at: carried }), auditRecord({ verdict: 'WEAKENED', at: own })], SHA, () => true, FP)).toEqual({ ok: false, reason: 'weakened' });
    }
  });
  it('a newer own audit of an uncovered base does not supersede a carried WEAKENED (self-review)', () => {
    const records = [auditRecord({ at: at(1) }), audit({ verdict: 'WEAKENED', at: at(2) }), auditRecord({ base: C, at: at(3) })];
    expect(prototypeLoad.canonicalAuditEvidence(records, SHA, (base) => base !== C, FP)).toEqual({ ok: false, reason: 'weakened' });
    // ...while a newer own audit of a covered base does
    expect(prototypeLoad.canonicalAuditEvidence(records, SHA, () => true, FP)).toMatchObject({ ok: true });
  });
  it('covers() is asked once per base, so a flaky second answer cannot pass an audit older than a carried WEAKENED', () => {
    const records = [auditRecord({ at: at(1) }), audit({ verdict: 'WEAKENED', at: at(2) }), auditRecord({ base: C, at: at(3) })];
    const asked = new Map();
    const flaky = (base) => { const n = (asked.get(base) ?? 0) + 1; asked.set(base, n); return base !== C || n === 1; };
    expect(prototypeLoad.canonicalAuditEvidence(records, SHA, flaky, FP)).toEqual({ ok: true, record: records[2] });
    expect([...asked.values()].every((n) => n === 1)).toBe(true);
  });
  it('an upper-case live sha still finds its own WEAKENED audit before any carried pass', () => {
    expect(prototypeLoad.canonicalAuditEvidence([audit({ at: at(3) }), auditRecord({ verdict: 'WEAKENED', at: at(1) })], SHA.toUpperCase(), () => true, FP)).toEqual({ ok: false, reason: 'weakened' });
  });
  it('the live head\'s own verdict outranks a carried pass: an uncovered own base does not fall back to the carry', () => {
    const own = auditRecord({ base: C, at: at(1) });
    expect(prototypeLoad.canonicalAuditEvidence([audit({ at: at(2) }), own], SHA, (base) => base !== C, FP)).toEqual({ ok: false, reason: 'no-record' });
  });

  const input = { branch: BASE.branch, sha: SHA };
  const ready = (o = {}) => ({ ref: BASE.branch, sha: A, fingerprint: FP, tests: 'green', audit: 'NOT WEAKENED', ...o });
  const liveWeak = ready({ sha: SHA, fingerprint: undefined, audit: 'WEAKENED' });
  it('round 2: a live-head WEAKENED record blocks an older carried green record in either order', () => {
    expect(prototypeLoad.readyEvidence([ready(), liveWeak], input, [], FP)).toBeNull();
    expect(prototypeLoad.readyEvidence([liveWeak, ready()], input, [], FP)).toBeNull();
  });
  it('an upper-case live sha (or record sha) still finds the live head\'s own WEAKENED record', () => {
    expect(prototypeLoad.readyEvidence([ready(), liveWeak], { ...input, sha: SHA.toUpperCase() }, [], FP)).toBeNull();
    expect(prototypeLoad.readyEvidence([ready(), { ...liveWeak, sha: SHA.toUpperCase() }], input, [], FP)).toBeNull();
  });
  it('a live-head non-green record also blocks the carried green record', () => {
    expect(prototypeLoad.readyEvidence([ready(), ready({ sha: SHA, fingerprint: undefined, tests: 'red' })], input, [], FP)).toBeNull();
  });
  it('the latest live-head record wins over an earlier one for the same sha', () => {
    const green = ready({ sha: SHA, fingerprint: undefined });
    expect(prototypeLoad.readyEvidence([green, liveWeak], input, [], FP)).toBeNull();
    expect(prototypeLoad.readyEvidence([liveWeak, green], input, [], FP)).toEqual({ source: 'ready-record', record: green });
  });
  it('a carried WEAKENED newer than the live head\'s own record blocks; a newer own record unblocks', () => {
    const own = ready({ sha: SHA, fingerprint: undefined });
    const carriedWeak = ready({ sha: C, audit: 'WEAKENED' });
    expect(prototypeLoad.readyEvidence([own, carriedWeak], input, [], FP)).toBeNull();
    expect(prototypeLoad.readyEvidence([carriedWeak, own], input, [], FP)).toEqual({ source: 'ready-record', record: own });
  });
  it('a superseded carried WEAKENED does not block that head\'s newer green record', () => {
    const green = ready();
    expect(prototypeLoad.readyEvidence([ready({ audit: 'WEAKENED' }), green], input, [], FP)).toEqual({ source: 'ready-record', record: green });
  });
  it('an unsuperseded carried WEAKENED on another head blocks a carried green record', () => {
    expect(prototypeLoad.readyEvidence([ready(), ready({ sha: C, audit: 'WEAKENED' })], input, [], FP)).toBeNull();
    expect(prototypeLoad.readyEvidence([ready({ sha: C, audit: 'WEAKENED' }), ready()], input, [], FP)).toBeNull();
  });
  it('the loader refuses a carried green record when the live head is recorded WEAKENED', async () => {
    const out = await auditedFixture('warn', { ready: auditLines([ready(), liveWeak]), fingerprint: () => FP }).run();
    expect(out).toMatchObject({ ok: false, stopReason: 'no-ready' });
  });
  it('round 3: retired warn mode refuses a carried green record never loads over a canonical WEAKENED audit', async () => {
    const audits = auditLines([auditRecord({ verdict: 'WEAKENED', findings: ['weakened guard'] })]);
    const out = await auditedFixture('warn', { ready: auditLines([ready()]), audits, auditBaseInMain: TREE, fingerprint: () => FP }).run();
    expect(out).toMatchObject({ ok: false, stopReason: 'no-canonical-audit', canonicalAudit: { mode: 'refuse', ok: false, reason: 'weakened' } });
    // A carried WEAKENED audit of the older head blocks the carried green record the same way.
    const carriedAudits = auditLines([auditRecord({ head: A, fingerprint: FP, verdict: 'WEAKENED', findings: ['weakened guard'] })]);
    const carried = await auditedFixture('warn', { ready: auditLines([ready()]), audits: carriedAudits, auditBaseInMain: TREE, fingerprint: () => FP }).run();
    expect(carried).toMatchObject({ ok: false, stopReason: 'no-canonical-audit', canonicalAudit: { reason: 'weakened' } });
  });
  it('round 3: retired warn mode refuses live-head WEAKENED and missing audit', async () => {
    const own = ready({ sha: SHA, fingerprint: undefined });
    const audits = auditLines([auditRecord({ verdict: 'WEAKENED', findings: ['weakened guard'] })]);
    expect(await auditedFixture('warn', { ready: auditLines([own]), audits, auditBaseInMain: TREE }).run()).toMatchObject({ ok: false, stopReason: 'no-canonical-audit', canonicalAudit: { reason: 'weakened' } });
    expect(await auditedFixture('warn', { ready: auditLines([ready()]), audits: '', fingerprint: () => FP }).run()).toMatchObject({ ok: false, stopReason: 'no-canonical-audit', canonicalAudit: { reason: 'no-record' } });
  });
  it('round 3 self-review: a live-head WEAKENED audit that findAudit drops as malformed still blocks the carried pass', () => {
    const pass = audit({ at: at(1) });
    for (const weak of [
      auditRecord({ verdict: 'WEAKENED', at: at(2), findings: ['guard removed', 'NOT WEAKENED'] }),
      auditRecord({ verdict: 'WEAKENED', at: 'nope' }),
      auditRecord({ verdict: 'WEAKENED', at: at(2), head: SHA.toUpperCase() }),
    ]) expect(prototypeLoad.canonicalAuditEvidence([pass, weak], SHA, () => true, FP)).toEqual({ ok: false, reason: 'weakened' });
    // A foreign-question record is still not a verdict: it neither blocks nor enables.
    expect(prototypeLoad.canonicalAuditEvidence([pass, auditRecord({ verdict: 'WEAKENED', at: at(2), questionHash: 'foreign' })], SHA, () => true, FP)).toEqual({ ok: true, record: pass });
  });
  it('round 3 self-review: a newer WEAKENED ready record of another head without a fingerprint blocks the carry (rebase twice)', () => {
    const between = ready({ sha: C, fingerprint: undefined, audit: 'WEAKENED' });
    expect(prototypeLoad.readyEvidence([ready(), between], input, [], FP)).toBeNull();
    // Proven different code (another fingerprint), an older one, or a green one does not block.
    expect(prototypeLoad.readyEvidence([ready(), { ...between, fingerprint: '1'.repeat(64) }], input, [], FP)).toEqual({ source: 'ready-record', record: ready() });
    expect(prototypeLoad.readyEvidence([between, ready()], input, [], FP)).toEqual({ source: 'ready-record', record: ready() });
    expect(prototypeLoad.readyEvidence([ready(), { ...between, audit: 'NOT WEAKENED' }], input, [], FP)).toEqual({ source: 'ready-record', record: ready() });
  });
});

// R503 — when the loader computes the live fingerprint, and the production helper wiring (from main, PR #6353).
// Same carry fixture as 'canonicalAuditEvidence fingerprint carry (R503)' above.
describe('canonicalAuditEvidence live fingerprint wiring (R503)', () => {
  const FP = 'e'.repeat(64), OLD = 'd'.repeat(40);
  const old = (o = {}) => auditRecord({ head: OLD, fingerprint: FP, ...o });
  // The live fingerprint costs a fetch plus a git diff, so it is computed only when an older head's stored fingerprint could carry.
  it.each([
    ['no audit records at all', ''],
    ['records without a stored fingerprint', auditLines([old({ fingerprint: undefined })])],
    ['only records whose head is the live head', auditLines([auditRecord({ fingerprint: FP })]), true],
    ['an older-head record with an empty fingerprint', auditLines([old({ fingerprint: '' })])],
    ['an older-head record without a head', auditLines([old({ head: undefined })])],
    ['only live-head records stored in upper case', auditLines([auditRecord({ fingerprint: FP, head: SHA.toUpperCase() })]), true],
  ])('never computes the live fingerprint for %s', async (_, audits, proceeds = false) => {
    const fingerprint = vi.fn(() => FP);
    const f = auditedFixture('refuse', { audits, auditBaseInMain: TREE, fingerprint });
    const out = await f.run();
    expect(fingerprint).not.toHaveBeenCalled();
    // a loader that went on past the audit stage legitimately fetches `origin main <branch>` later (admission), so only a stop proves the guard
    if (proceeds) expect(out.canonicalAudit).toMatchObject({ ok: true });
    else {
      expect(out).toMatchObject({ ok: false, stopReason: 'no-canonical-audit' });
      expect(f.calls.filter((c) => c.args[0] === 'fetch' && c.args.length > 3)).toEqual([]);
    }
  });
  it('computes the live fingerprint exactly once, for origin/main and the live sha, when a candidate exists', async () => {
    let f, fetchesBefore;
    const fingerprint = vi.fn(() => { fetchesBefore = f.calls.filter((c) => c.args[0] === 'fetch' && c.args.length === 3).map((c) => c.args); return FP; });
    f = auditedFixture('refuse', { audits: auditLines([old(), old({ base: 'f'.repeat(40) })]), auditBaseInMain: TREE, fingerprint });
    await f.run();
    expect(fingerprint).toHaveBeenCalledTimes(1);
    expect(fingerprint).toHaveBeenCalledWith('origin/main', SHA);
    // the live branch was fetched BEFORE it was fingerprinted
    expect(fetchesBefore).toEqual([['fetch', 'origin', 'main'],
      ['fetch', 'origin', `+refs/heads/${BASE.branch}:refs/remotes/origin/${BASE.branch}`]]);
  });
  it('a failed read-only main fetch means no carry and the fingerprint is never computed', async () => {
    const fingerprint = vi.fn(() => FP);
    // the injected fingerprint matches and main covers the base, so only the failed live fetch can withhold the carry
    const control = await auditedFixture('refuse', { audits: auditLines([old()]), auditBaseInMain: TREE, fingerprint: () => FP }).run();
    expect(control).toMatchObject({ ok: true, canonicalAudit: { ok: true } });
    const out = await auditedFixture('refuse', { audits: auditLines([old()]), auditBaseInMain: TREE, fingerprint, mainFetchFails: true }).run();
    expect(fingerprint).not.toHaveBeenCalled();
    expect(out).toMatchObject({ ok: false, stopReason: 'no-canonical-audit', canonicalAudit: { ok: false, reason: 'no-record' } });
  });
  it('a failed candidate-object fetch refuses carry before fingerprinting or registration', async () => {
    const fingerprint = vi.fn(() => FP);
    const f = auditedFixture('refuse', { audits: auditLines([old()]), auditBaseInMain: TREE,
      fingerprint, staleFetchFails: BASE.branch });
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'no-canonical-audit',
      canonicalAudit: { ok: false, reason: 'no-record' } });
    expect(fingerprint).not.toHaveBeenCalled();
    expect(f.calls.filter(({ cmd }) => cmd === 'node')).toEqual([]);
    expect(f.readyWrites).toEqual([]);
    expect(f.records).toHaveLength(1);
  });
  // The production wiring: no injected `fingerprint`, so netDiffFingerprint runs over the loader's own exec.
  describe('default (non-injected) fingerprint wiring', () => {
    const FORK = '9'.repeat(40);
    // Canned git for the helper's own calls (the ones carrying --end-of-options); everything else keeps the fixture's handlers.
    const cannedGit = (text) => {
      const seen = [];
      const exec = (cmd, args) => {
        seen.push(args.slice(2));
        const verb = args[2];
        if (verb === 'rev-parse') return Buffer.from(`${args.at(-1).startsWith('origin/main') ? TREE : SHA}\n`);
        if (verb === 'merge-base') return Buffer.from(`${FORK}\n`);
        if (verb === 'diff') return Buffer.from(text);
        throw new Error(`unexpected git ${args.slice(2)}`);
      };
      return { seen, exec, combinedIO: { handles: (cmd, args) => cmd === 'git' && args[0] === '-C' && args.includes('--end-of-options'), exec, fs: {} } };
    };
    const DIFF = 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n';
    const liveOf = (text) => netDiffFingerprint('/repo', 'origin/main', SHA, { exec: cannedGit(text).exec });
    it('carries when the real helper, run over the loader exec, matches the stored fingerprint', async () => {
      const fp = liveOf(DIFF);
      expect(fp).toMatch(/^[0-9a-f]{64}$/);
      const { combinedIO, seen } = cannedGit(DIFF);
      const f = auditedFixture('refuse', { audits: auditLines([old({ fingerprint: fp })]), auditBaseInMain: TREE, combinedIO });
      const out = await f.run();
      expect(out.canonicalAudit).toEqual({ mode: 'refuse', ok: true, record: old({ fingerprint: fp }) });
      // the helper saw origin/main as the base, the live sha as the head, and diffed the merge-base against the live sha
      expect(seen.map((a) => a[0])).toEqual(['rev-parse', 'rev-parse', 'merge-base', 'diff']);
      expect(seen[0].at(-1)).toBe(`${SHA}^{commit}`);
      expect(seen[1].at(-1)).toBe('origin/main^{commit}');
      expect(seen[3].slice(-2)).toEqual([FORK, SHA]);
      // The candidate's objects, as well as main, precede the fingerprint reader.
      const firstFetch = f.calls.findIndex((c) => c.args[0] === 'fetch'
        && c.args[2] === `+refs/heads/${BASE.branch}:refs/remotes/origin/${BASE.branch}`);
      const firstHelper = f.calls.findIndex((c) => c.cmd === 'git' && c.args.includes('--end-of-options'));
      expect(firstFetch).toBeGreaterThanOrEqual(0);
      expect(firstHelper).toBeGreaterThan(firstFetch);
    });
    it('does not carry when the live diff differs from the stored fingerprint', async () => {
      const stored = liveOf(DIFF);
      const { combinedIO, seen } = cannedGit(`${DIFF}+more\n`);
      const out = await auditedFixture('refuse', { audits: auditLines([old({ fingerprint: stored })]), auditBaseInMain: TREE, combinedIO }).run();
      expect(seen.map((a) => a[0])).toContain('diff'); // the real helper ran; it is the differing diff that withholds the carry
      expect(out).toMatchObject({ ok: false, stopReason: 'no-canonical-audit', canonicalAudit: { ok: false, reason: 'no-record' } });
    });
    it('does not carry when the helper cannot read git (empty diff)', async () => {
      const stored = liveOf(DIFF);
      const { combinedIO, seen } = cannedGit('');
      const out = await auditedFixture('refuse', { audits: auditLines([old({ fingerprint: stored })]), auditBaseInMain: TREE, combinedIO }).run();
      expect(seen.map((a) => a[0])).toContain('diff');
      expect(out).toMatchObject({ ok: false, stopReason: 'no-canonical-audit' });
    });
  });
});

// R503 part 3 — ready records and ruledWeakened entries carry to the live tip when the net-diff fingerprint matches.
describe('readyEvidence carry: ruled exceptions and lazy fingerprint (R503)', () => {
  const FP = 'e'.repeat(64), OTHER_FP = '1'.repeat(64), OLD = 'd'.repeat(40);
  const input = { branch: BASE.branch, sha: SHA };
  const findings = ['disclosed weakening'];
  const green = (o = {}) => ({ ref: BASE.branch, sha: OLD, fingerprint: FP, tests: 'green', audit: 'NOT WEAKENED', ...o });
  const weak = (o = {}) => green({ audit: 'WEAKENED', auditRuling: 'R396', auditDisclosed: findings, ...o });
  const entry = (o = {}) => ({ ref: BASE.branch, sha: OLD, fingerprint: FP, ruling: 'R396', findings, ...o });
  it('a ready record for an older sha carries when the fingerprints match', () => {
    const r = green();
    expect(prototypeLoad.readyEvidence([r], input, [], FP)).toEqual({ source: 'ready-record', record: r });
  });
  it.each([['changed code', OTHER_FP], ['unreadable live fp', null], ['malformed live fp', 'zz']])('%s does not carry a ready record', (_, live) => {
    expect(prototypeLoad.readyEvidence([green()], input, [], live)).toBeNull();
  });
  it('a record without a stored fingerprint, or for another ref, never carries', () => {
    expect(prototypeLoad.readyEvidence([green({ fingerprint: undefined })], input, [], FP)).toBeNull();
    expect(prototypeLoad.readyEvidence([green({ ref: 'lane/other' })], input, [], FP)).toBeNull();
  });
  it('a ruled-WEAKENED record plus entry carry when both fingerprints match the live one', () => {
    const r = weak();
    expect(prototypeLoad.readyEvidence([r], input, [entry()], FP)).toEqual({ source: 'ready-record', record: r, ruledWeakened: { ruling: 'R396', findings } });
  });
  it.each([
    ['entry fingerprint differs', [entry({ fingerprint: OTHER_FP })]],
    ['entry has no fingerprint and another sha', [entry({ fingerprint: undefined })]],
    ['entry for another ruling', [entry({ ruling: 'R397' })]],
    ['entry findings differ', [entry({ findings: ['other'] })]],
  ])('%s refuses the carry', (_, entries) => {
    expect(prototypeLoad.readyEvidence([weak()], input, entries, FP)).toBeNull();
  });
  it('carry keeps the sha for provenance: a record or entry without a valid originating sha never carries', () => {
    expect(prototypeLoad.readyEvidence([green({ sha: undefined })], input, [], FP)).toBeNull();
    expect(prototypeLoad.readyEvidence([green({ sha: 'invalid' })], input, [], FP)).toBeNull();
    expect(prototypeLoad.readyEvidence([weak()], input, [entry({ sha: 'invalid' })], FP)).toBeNull();
    expect(prototypeLoad.readyEvidence([weak()], input, [entry({ sha: undefined })], FP)).toBeNull();
  });
  it('the exact-sha path is unchanged without any fingerprint', () => {
    const r = weak({ sha: SHA, fingerprint: undefined });
    expect(prototypeLoad.readyEvidence([r], input, [entry({ sha: SHA, fingerprint: undefined })])).toMatchObject({ ruledWeakened: { ruling: 'R396' } });
  });
  // An explicit audit of the CURRENT head outranks older carried evidence: a WEAKENED live-head record needs its ruled exception.
  it('a current-head WEAKENED record is not masked by an older carried green record', () => {
    const older = green();
    const current = weak({ sha: SHA });
    expect(prototypeLoad.readyEvidence([older, current], input, [], FP)).toBeNull();
    expect(prototypeLoad.readyEvidence([older, weak({ sha: SHA, tests: 'red' })], input, [], FP)).toBeNull();
    expect(prototypeLoad.readyEvidence([older, { ...current, audit: 'weakened' }], input, [], FP)).toBeNull();
    // The ruled exception (record + allowlist entry for the live head) still loads.
    expect(prototypeLoad.readyEvidence([older, current], input, [entry({ sha: SHA })], FP))
      .toEqual({ source: 'ready-record', record: current, ruledWeakened: { ruling: 'R396', findings } });
  });
  it('a later current-head NOT WEAKENED re-audit supersedes an earlier current-head WEAKENED record', () => {
    const fresh = green({ sha: SHA });
    expect(prototypeLoad.readyEvidence([weak({ sha: SHA }), fresh], input, [], FP)).toEqual({ source: 'ready-record', record: fresh });
  });
  // Fail closed on the current head's own latest record, whatever its shape: it is authoritative unless green NOT WEAKENED.
  it.each([
    ['a later red-tests NOT WEAKENED record', [weak({ sha: SHA }), green({ sha: SHA, tests: 'red' })]],
    ['an unrecognised verdict string', [green({ sha: SHA, audit: 'WEAKENED (R396 pending)' })]],
    ['a trailing-space verdict', [green({ sha: SHA, audit: 'WEAKENED ' })]],
    ['a FAIL verdict', [green({ sha: SHA, audit: 'FAIL' })]],
    ['a missing verdict', [green({ sha: SHA, audit: undefined })]],
  ])('the current head\'s latest record (%s) is not masked by an older carried green record', (_, exactRecords) => {
    expect(prototypeLoad.readyEvidence([green(), ...exactRecords], input, [], FP)).toBeNull();
    // ...nor by an older carried ruled exception with its allowlist entry
    expect(prototypeLoad.readyEvidence([weak(), ...exactRecords], input, [entry()], FP)).toBeNull();
  });
  it('a current-head WEAKENED record for another ref or sha does not veto', () => {
    const older = green();
    expect(prototypeLoad.readyEvidence([older, weak({ sha: SHA, ref: 'lane/other' })], input, [], FP)).toEqual({ source: 'ready-record', record: older });
  });
  it('the loader refuses with no-ready when the current head is WEAKENED over an older carried green record', async () => {
    const out = await auditedFixture('warn', { ready: auditLines([green(), weak({ sha: SHA })]), fingerprint: () => FP }).run();
    expect(out).toMatchObject({ ok: false, stopReason: 'no-ready' });
  });
  // The current head's own latest WEAKENED verdict is authoritative: an older carried ruled exception for DIFFERENT
  // findings (or an older exact-head record) must not stand in for it.
  it('an older carried ruled exception does not override a current-head WEAKENED verdict with different findings', () => {
    const carried = weak();
    const current = weak({ sha: SHA, auditDisclosed: ['different finding'] });
    expect(prototypeLoad.readyEvidence([carried, current], input, [entry()], FP)).toBeNull();
    expect(prototypeLoad.readyEvidence([current, carried], input, [entry()], FP)).toBeNull();
  });
  it('the current-head record loads on its own ruled exception even beside a carried ruled record', () => {
    const carried = weak();
    const current = weak({ sha: SHA, auditDisclosed: ['different finding'] });
    expect(prototypeLoad.readyEvidence([carried, current], input, [entry(), entry({ sha: SHA, findings: ['different finding'] })], FP))
      .toEqual({ source: 'ready-record', record: current, ruledWeakened: { ruling: 'R396', findings: ['different finding'] } });
  });
  it('only the LATEST current-head WEAKENED record can be ruled: an older exact-head ruled record cannot stand in', () => {
    const olderExact = weak({ sha: SHA });
    const latestExact = weak({ sha: SHA, auditDisclosed: ['newer finding'] });
    expect(prototypeLoad.readyEvidence([olderExact, latestExact], input, [entry({ sha: SHA })], FP)).toBeNull();
    expect(prototypeLoad.readyEvidence([latestExact, olderExact], input, [entry({ sha: SHA })], FP))
      .toMatchObject({ record: olderExact });
  });
  describe('lazy live fingerprint', () => {
    it('accepts a function and reads it once even with label arguments', () => {
      const lazy = vi.fn(() => FP);
      const r = green();
      expect(prototypeLoad.readyEvidence([r], input, [], lazy)).toEqual({ source: 'ready-record', record: r });
      expect(lazy).toHaveBeenCalledTimes(1);
      const skipped = vi.fn(() => FP);
      expect(prototypeLoad.readyEvidence([r], { ...input, testsRun: 'fixture-green', audit: 'NOT WEAKENED' }, [], skipped).source).toBe('ready-record');
      expect(skipped).toHaveBeenCalledTimes(1);
    });
  });
  describe('loader: live fingerprint is read lazily and once (R503)', () => {
    // Coverage/carry share one main fetch; carry also fetches the candidate's objects before reading its fingerprint.
    const branchFetches = (f) => f.calls.filter((c) => c.args[0] === 'fetch' && c.args[2] === 'main' && c.args.length === 3).length;
    const baselineFetches = async () => { const f = auditedFixture('warn', { ready: auditLines([green({ sha: SHA })]) }); await f.run(); return branchFetches(f); };
    const oldAudit = () => auditRecord({ head: OLD, fingerprint: FP });
    it('the --tests-run/--audit labels preserve the normal fingerprint read', async () => {
      const fingerprint = vi.fn(() => FP);
      const f = auditedFixture('warn', { ready: auditLines([green()]), fingerprint });
      const out = await f.run({ testsRun: 'fixture-green', audit: 'NOT WEAKENED' });
      expect(out.gate).toMatchObject({ source: 'ready-record' });
      expect(fingerprint).toHaveBeenCalledTimes(1);
      expect(branchFetches(f)).toBe(await baselineFetches());
    });
    it('a ready record for another sha that stores a fingerprint triggers exactly one read, for origin/main and the live sha', async () => {
      const fingerprint = vi.fn(() => FP);
      const f = auditedFixture('warn', { ready: auditLines([green()]), fingerprint });
      const out = await f.run();
      expect(out.gate).toMatchObject({ source: 'ready-record' });
      expect(fingerprint).toHaveBeenCalledTimes(1);
      expect(fingerprint).toHaveBeenCalledWith('origin/main', SHA);
      expect(branchFetches(f)).toBe(await baselineFetches());
    });
    it('a ruled-exception allowlist entry for another sha that stores a fingerprint also triggers the read', async () => {
      const fingerprint = vi.fn(() => FP);
      const out = await auditedFixture('warn', { ready: auditLines([weak()]), settings: { ruledWeakened: [entry()] }, fingerprint }).run();
      expect(out.gate).toMatchObject({ ruledWeakened: { ruling: 'R396' } });
      expect(fingerprint).toHaveBeenCalledTimes(1);
      // The entry alone is a trigger: the record stores no fingerprint, so only the entry's fingerprint can start the read.
      const alone = vi.fn(() => FP);
      const refused = await auditedFixture('warn', { ready: auditLines([weak({ fingerprint: undefined })]), settings: { ruledWeakened: [entry()] }, fingerprint: alone }).run();
      // A record with no stored fingerprint cannot carry, so it does not speak for this head: the audit gate refuses.
      expect(refused).toMatchObject({ ok: false, stopReason: 'no-canonical-audit' });
      expect(alone).toHaveBeenCalledTimes(1);
    });
    it.each([
      ['an exact-sha ready record', [green({ sha: SHA })], { source: 'ready-record' }],
      // No stored fingerprint: it is other code, so readiness is produced fresh from the audit and check-run.
      ['an other-sha ready record without a fingerprint', [green({ fingerprint: undefined })], { source: 'canonical-check-run' }],
    ])('%s never triggers the read', async (_, records, gate) => {
      const fingerprint = vi.fn(() => FP);
      const f = auditedFixture('warn', { ready: auditLines(records), fingerprint });
      const out = await f.run();
      expect(out.gate).toMatchObject(gate);
      expect(fingerprint).not.toHaveBeenCalled();
      if (gate.source === 'ready-record') expect(branchFetches(f)).toBe(await baselineFetches());
    });
    it('a failed (null) read is memoized too: the audit stage does not repeat it', async () => {
      const fingerprint = vi.fn(() => null);
      const f = auditedFixture('warn', { ready: auditLines([green(), green({ sha: SHA })]), audits: auditLines([oldAudit()]), fingerprint });
      await f.run();
      expect(fingerprint).toHaveBeenCalledTimes(1);
    });
    it('the ready and audit stages share ONE read (memoized across stages)', async () => {
      const fingerprint = vi.fn(() => FP);
      const f = auditedFixture('refuse', { ready: auditLines([green()]), audits: auditLines([oldAudit()]), auditBaseInMain: TREE, fingerprint });
      const out = await f.run();
      expect(out).toMatchObject({ ok: true });
      expect(fingerprint).toHaveBeenCalledTimes(1);
      expect(branchFetches(f)).toBe(await baselineFetches());
    });
    it.each([['null', () => null], ['throw', () => { throw new Error('boom'); }]])('a failed read (%s) is no carry and not a crash', async (_, fingerprint) => {
      const out = await auditedFixture('warn', { ready: auditLines([green()]), fingerprint }).run();
      expect(out).toMatchObject({ ok: false, stopReason: 'no-ready' });
    });
  });
  it('the loader loads the live tip on a matching fingerprint and refuses with no-ready otherwise', async () => {
    const ready = auditLines([weak()]);
    const settings = { ruledWeakened: [entry()] };
    const ok = await auditedFixture('warn', { ready, settings, fingerprint: () => FP }).run();
    expect(ok).toMatchObject({ ok: true, gate: { ruledWeakened: { ruling: 'R396' } } });
    // A readable DIFFERENT fingerprint proves other code: readiness does not speak, so the audit gate refuses.
    const other = await auditedFixture('warn', { ready, settings, fingerprint: () => OTHER_FP }).run();
    expect(other).toMatchObject({ ok: false, stopReason: 'no-canonical-audit' });
    // An unreadable live fingerprint proves nothing, so the record's readable fingerprint still refuses (fail closed).
    for (const fingerprint of [() => null, () => { throw new Error('boom'); }]) {
      const out = await auditedFixture('warn', { ready, settings, fingerprint }).run();
      expect(out).toMatchObject({ ok: false, stopReason: 'no-ready', detail: 'no-fix-ready-record' });
    }
  });
});

describe('prototype-load daemon key resolution (R502 item 1)', () => {
  const daemons = { review: { label: 'com.we.review-daemon' }, fix: { label: 'com.we.fix-dispatch-daemon' }, verify: { label: 'com.we.verify-daemon' }, control: { label: 'com.we.control', clone: 'wev-control' }, drain: { label: 'com.plateau.drain-daemon', clone: '.lanes/we-drain-daemon/code' } };
  const aliases = { 'reconcile-fix-dispatch': 'fix', 'wev-review-daemon': 'review', 'wev-control': 'control' };
  it.each([
    ['review', 'review'], ['verify-daemon', 'verify'], ['com.we.verify-daemon', 'verify'], ['fix-dispatch-daemon', 'fix'],
    ['reconcile-fix-dispatch', 'fix'], ['wev-review-daemon', 'review'], ['wev-control', 'control'],
  ])('maps %s to %s', (name, key) => { expect(resolveDaemonKey(daemons, aliases, name)).toEqual({ key }); });
  it('refuses unknown names and lists every valid key', () => {
    const r = resolveDaemonKey(daemons, aliases, 'nope');
    expect(r.key).toBeUndefined(); expect(r.reason).toBe('unknown'); expect(r.valid).toEqual(['review', 'fix', 'verify', 'control', 'drain']);
  });
  it('refuses an ambiguous alias instead of guessing', () => {
    const r = resolveDaemonKey({ a: { label: 'com.we.x-daemon' }, b: { label: 'com.we.y' } }, { 'x-daemon': 'b' }, 'x-daemon');
    expect(r).toMatchObject({ reason: 'ambiguous', candidates: ['a', 'b'] });
  });
  it('never lets a generic clone dir basename self-select a daemon', () => {
    expect(resolveDaemonKey(daemons, aliases, 'code')).toMatchObject({ reason: 'unknown' });
  });
  it('an exact key always wins over an alias of another daemon', () => {
    expect(resolveDaemonKey({ fix: { label: 'l1' }, review: { label: 'l2' } }, { fix: 'review' }, 'fix')).toEqual({ key: 'fix' });
  });
  it.each([
    ['an array alias naming two keys is ambiguous', 'm', ['drain', 'control'], ['control', 'drain']],
    ['an array alias with one surviving key is still ambiguous', 'm', ['drain', 'gone'], ['drain']],
    ['a singleton array alias never selects its entry', 'm', ['drain'], ['drain']],
    ['duplicate array entries are de-duplicated', 'm', ['drain', 'drain'], ['drain']],
    ['label matches and array entries form one sorted de-duplicated union', 'verify-daemon', ['drain', 'verify', 'drain'], ['drain', 'verify']],
  ])('%s', (_title, name, entries, candidates) => {
    expect(resolveDaemonKey(daemons, { [name]: entries }, name)).toEqual({ reason: 'ambiguous', valid: Object.keys(daemons), candidates });
  });
  it('an invalid-only array alias adds nothing', () => {
    for (const entries of [['gone'], []]) expect(resolveDaemonKey(daemons, { m: entries }, 'm')).toEqual({ reason: 'unknown', valid: Object.keys(daemons) });
  });
  it('an invalid-only array alias does not hide a valid launchd label', () => {
    expect(resolveDaemonKey(daemons, { 'verify-daemon': ['gone'] }, 'verify-daemon')).toEqual({ key: 'verify' });
  });
  it('an exact key wins over an array alias of the same name', () => {
    expect(resolveDaemonKey(daemons, { drain: ['control', 'review'] }, 'drain')).toEqual({ key: 'drain' });
  });
  it('refuses an ambiguous array name before IO and records the canonical string alias', async () => {
    const root = mkdtempSync(join(tmpdir(), 'daemon-alias-'));
    try {
      const f = fixture({ root, settings: { daemonAliases: { merge: ['drain', 'control'] } } });
      expect(await f.run({ daemon: 'merge' })).toMatchObject({ stopReason: 'unknown-daemon', detail: 'ambiguous-daemon:control|drain' });
      expect(f.calls).toHaveLength(0);
      expect(f.records).toHaveLength(1);
      const g = fixture({ root, settings: { daemonAliases: { code: 'drain' } } });
      expect(await g.run({ daemon: 'code' })).toMatchObject({ daemon: 'drain', requestedDaemon: 'code' });
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it.each([['normal registration', {}], ['dry-run', { dryRun: true }], ['retire-only', { retire: true }]])('refuses shipped wev-merge-daemon before IO: %s', async (_title, mode) => {
    const root = mkdtempSync(join(tmpdir(), 'daemon-alias-'));
    try {
      const f = fixture({ root, ...(mode.retire ? { list: [BASE.branch] } : {}), settings: { daemons: shippedDaemonSettings.daemons, daemonAliases: shippedDaemonSettings.daemonAliases } });
      expect(await f.run({ daemon: 'wev-merge-daemon', ...mode })).toMatchObject({
        ok: false, daemon: 'merge-watch', requestedDaemon: 'wev-merge-daemon', registered: false, adopted: false,
        stopReason: 'unsupported-daemon', detail: 'unsupported-daemon:merge-watch', fallback: expect.stringMatching(/main-only/),
      });
      expect(f.calls).toEqual([]);
      expect(f.cloneRoots).toEqual([]);
      expect([...f.registrations.keys()]).toEqual(mode.retire ? [BASE.branch] : []);
      expect(f.records).toHaveLength(1);
      expect(f.records[0]).toMatchObject({ stopReason: 'unsupported-daemon' });
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it('run() loads onto the canonical daemon for an alias and lists keys on a real unknown', async () => {
    const f = fixture({ settings: { daemonAliases: { 'wev-review-daemon': 'review' } } });
    expect((await f.run({ daemon: 'wev-review-daemon' })).daemon).toBe('review');
    const g = fixture(); const r = await g.run({ daemon: 'nope' });
    expect(r.stopReason).toBe('unknown-daemon'); expect(r.validDaemons).toEqual(['control', 'review', 'drain']); expect(JSON.stringify(r)).toContain('control, review, drain');
  });
  it.each(['mergewatch', 'com.we.mw', 'mw-alias'])('refuses a daemon marked unsupported (%s) before reading a plist or touching git, and records it', async (name) => {
    const f = fixture({ settings: {
      daemons: { control: { label: 'com.we.control', clone: 'wev-control' }, mergewatch: { label: 'com.we.mw', clone: 'wev-mw', unsupported: 'its self-sync runs main-only, so overlays are never adopted' } },
      daemonAliases: { 'mw-alias': 'mergewatch' },
    } });
    const r = await f.run({ daemon: name });
    expect(r).toMatchObject({ ok: false, stopReason: 'unsupported-daemon', detail: 'unsupported-daemon:mergewatch' });
    expect(r.fallback).toContain('main-only');
    expect(f.calls).toHaveLength(0); expect(mutations(f, 'add')).toHaveLength(0); expect(f.records).toHaveLength(1);
  });
  it('refuses an unsupported daemon even in retire-only and dry-run modes', async () => {
    const settings = { daemons: { mergewatch: { label: 'com.we.mw', clone: 'wev-mw', unsupported: 'main-only self-sync' } } };
    for (const extra of [{ retire: true }, { dryRun: true }]) {
      const f = fixture({ settings }); expect((await f.run({ daemon: 'mergewatch', ...extra })).stopReason).toBe('unsupported-daemon'); expect(f.calls).toHaveLength(0);
    }
  });
});


describe('refuse-only safety properties P1–P9', () => {
  const weak = { ref: BASE.branch, sha: SHA, tests: 'green', audit: 'WEAKENED', auditRuling: 'R787', auditDisclosed: ['guard removed'] };
  const ruled = { ref: BASE.branch, sha: SHA, ruling: 'R787', findings: weak.auditDisclosed };
  const canonicalWeak = auditRecord({ verdict: 'WEAKENED', findings: weak.auditDisclosed });
  it('P1 refuses canonical WEAKENED even with a green ready record', async () => {
    const f = auditedFixture(undefined, { audits: auditLines([canonicalWeak]) });
    expect(await f.run()).toMatchObject({ ok: false, registered: false, stopReason: 'no-canonical-audit' });
    expect(f.calls).toEqual([]);
  });
  it.each(['warn', 'other', { nested: 'warn' }])('P2 no mode setting or environment can bypass refusal: %j', async mode => {
    const f = auditedFixture(mode, { env: { WE_PROTOTYPE_LOAD_CANONICAL_AUDIT_MODE: 'warn' } });
    expect(await f.run({ canonicalAuditMode: 'warn' })).toMatchObject({ ok: false, stopReason: 'no-canonical-audit' });
    expect(f.calls).toEqual([]);
  });
  it('P3 refusal writes only the load record, without recovery, retirement or publishing', async () => {
    const f = auditedFixture('warn', { pendingDrops: 'unsettled', list: ['lane/old'] });
    expect(await f.run()).toMatchObject({ stopReason: 'no-canonical-audit' });
    expect(f.calls).toEqual([]); expect(f.readyWrites).toEqual([]);
    expect(f.retirePlanner).not.toHaveBeenCalled(); expect(f.records).toHaveLength(1);
  });
  it('P4 ruled readiness is checked first and still needs matching canonical findings', async () => {
    for (const findings of [['guard removed'], ['different'], []]) {
      const f = auditedFixture('refuse', { ready: auditLines([weak]), settings: { ruledWeakened: [ruled] },
        audits: auditLines([{ ...canonicalWeak, findings }]), auditBaseInMain: TREE });
      const out = await f.run();
      expect(out.gate.ruledWeakened).toEqual({ ruling: 'R787', findings: weak.auditDisclosed, layer: 'tool' });
      expect(out.ok).toBe(findings[0] === 'guard removed');
      if (!out.ok) { expect(out.stopReason).toBe('no-canonical-audit'); expect(mutations(f, 'add')).toHaveLength(0); }
    }
    const missing = auditedFixture('refuse', { ready: auditLines([weak]), settings: { ruledWeakened: [ruled] }, audits: '' });
    expect(await missing.run()).toMatchObject({ stopReason: 'no-canonical-audit' });
  });
  it('P5 arguments are labels and never readiness', async () => {
    expect(prototypeLoad.readyEvidence([], { ...BASE, testsRun: 'claimed', audit: 'NOT WEAKENED' })).toBeNull();
    const f = auditedFixture('warn', { ready: '' });
    expect(await f.run({ testsRun: 'claimed', audit: 'NOT WEAKENED' })).toMatchObject({ ok: false, registered: false });
    expect(f.readyWrites).toEqual([]); expect(f.calls).toEqual([]);
  });
  it.each([null, { ok: false, reason: 'could-not-run' }, { ok: true, ran: false, sha: SHA }, { ok: true, sha: TREE }, { ok: true, sha: SHA }])('P6 requires a real passing dispatch smoke bound to the SHA: %j', async result => {
    const smoke = vi.fn(async () => result);
    const f = fixture({ dispatchSmoke: smoke, ownDiff: 'M\0scripts/operations/dispatch-lane.mjs\0', diff: 'M\0scripts/operations/dispatch-lane.mjs\0' });
    const out = await f.run();
    expect(smoke).toHaveBeenCalledWith({ sha: SHA, files: ['scripts/operations/dispatch-lane.mjs'] });
    expect(out.ok).toBe(result?.ok === true && result.sha === SHA && result.ran !== false);
    if (!out.ok) { expect(out.stopReason).toBe('dispatch-smoke-failed'); expect(mutations(f, 'add')).toHaveLength(0); expect(f.readyWrites).toEqual([]); }
  });
  it('P7 removes exactly one registration via expected-entry/tip guarded retirement', async () => {
    const remove = vi.fn(async () => ({ retired: true }));
    const f = fixture({ list: ['lane/old', 'lane/other'], removeRegistration: remove });
    expect(await f.run({ branch: '', sha: '', remove: 'lane/old', reason: 'withdraw unaudited' })).toMatchObject({ ok: true, removed: ['lane/old'] });
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith({ root: '/home/test/workspace/wev-control', ref: 'lane/old', expectedTip: 'd'.repeat(39) + '0', expectedEntry: { ref: 'lane/old' }, by: 'tester' });
    expect(f.retirePlanner).not.toHaveBeenCalled(); expect(mutations(f, 'add')).toHaveLength(0);
    expect(prototypeLoadOperation().input).toMatchObject({ remove: { type: 'string' }, reason: { type: 'string' } });
  });
  it.each([
    ['--branch', { branch: 'lane/new', sha: SHA }], ['--replace', { replace: 'lane/other' }], ['--retire', { retire: true }],
    ['--force-adopt', { forceAdopt: true }], ['a blank --reason', { reason: '  ' }],
  ])('P7 --remove is exclusive: %s is refused with bad-input and nothing is removed', async (_, extra) => {
    const remove = vi.fn(async () => ({ retired: true }));
    const f = fixture({ list: ['lane/old'], removeRegistration: remove });
    expect(await f.run({ branch: '', sha: '', remove: 'lane/old', reason: 'withdraw', ...extra })).toMatchObject({ ok: false, stopReason: 'bad-input' });
    expect(remove).not.toHaveBeenCalled();
    for (const action of ['add', 'remove', 'replace', 'retire']) expect(mutations(f, action)).toHaveLength(0);
  });
  it.each([
    ['the daemon\'s own pending verdict', { ok: false, pending: true, reason: 'pending', sha: SHA }],
    ['an ok-shaped observation still marked pending', { ok: true, pending: true, sha: SHA }],
    ['a pending observation that also reports ran', { ok: true, ran: true, pending: true, sha: SHA }],
  ])('P6 a pending dispatch-smoke observation refuses admission: %s', async (_, observation) => {
    const smoke = vi.fn(async () => observation);
    const f = fixture({ dispatchSmoke: smoke, ownDiff: 'M\0scripts/operations/dispatch-lane.mjs\0', diff: 'M\0scripts/operations/dispatch-lane.mjs\0' });
    expect(await f.run()).toMatchObject({ ok: false, registered: false, stopReason: 'dispatch-smoke-failed', dispatchSmoke: observation });
    expect(smoke).toHaveBeenCalledTimes(1);
    expect(mutations(f, 'add')).toHaveLength(0); expect(f.readyWrites).toEqual([]);
  });
  it('P7 refuses stacked dependents, missing reason and changed-entry/tip removal', async () => {
    const remove = vi.fn(async () => ({ retired: false, refused: 'tip-moved' }));
    const stacked = JSON.stringify({ list: [{ ref: 'lane/old' }, { ref: 'lane/top', stackBases: ['lane/old'] }] });
    const f = fixture({ listRaw: stacked, removeRegistration: remove });
    expect(await f.run({ branch: '', remove: 'lane/old', reason: 'withdraw' })).toMatchObject({ stopReason: 'remove-refused', detail: 'stacked-dependents' });
    expect(remove).not.toHaveBeenCalled();
    expect(await f.run({ branch: '', remove: 'lane/old' })).toMatchObject({ stopReason: 'bad-input' });
    const moved = fixture({ list: ['lane/old'], removeRegistration: remove });
    expect(await moved.run({ branch: '', remove: 'lane/old', reason: 'withdraw' })).toMatchObject({ stopReason: 'remove-refused', detail: 'tip-moved', removed: [] });
  });
  it('P8 produces fix-ready from canonical audit and a passing exact-sha test check, without argument evidence', async () => {
    const f = fixture({ ready: '' });
    expect(await f.run()).toMatchObject({ ok: true, gate: { source: 'canonical-check-run' } });
    expect(f.readyWrites).toHaveLength(1);
    expect(f.readyWrites[0]).toMatchObject({ ref: BASE.branch, sha: SHA, audit: 'NOT WEAKENED', tests: 'green', testCheck: { sha: SHA, name: 'test', conclusion: 'success' } });
  });
  it.each([null, { sha: TREE, name: 'test', status: 'completed', conclusion: 'success' }, { sha: SHA, name: 'other', status: 'completed', conclusion: 'success' }, { sha: SHA, name: 'test', status: 'in_progress', conclusion: 'success' }, { sha: SHA, name: 'test', status: 'completed', conclusion: 'failure' }])('P8 fails closed on absent, wrong-sha or nonpassing check evidence: %j', async check => {
    const f = fixture({ ready: '', testCheck: async () => check });
    expect(await f.run({ testsRun: 'claimed', audit: 'NOT WEAKENED' })).toMatchObject({ ok: false, stopReason: 'no-ready', detail: check?.sha === SHA && check.status === 'completed' && check.conclusion !== 'success' ? 'ci-test-failed' : 'no-passing-test-check' });
    expect(f.readyWrites).toEqual([]); expect(mutations(f, 'add')).toHaveLength(0);
  });
  it('P9 an already-live registration is never removed or rebuilt, and an unaudited re-load is still refused', async () => {
    const f = auditedFixture('refuse', { ready: '', list: [BASE.branch, 'lane/old'] });
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'no-canonical-audit' });
    expect(mutations(f, 'add')).toHaveLength(0); expect(mutations(f, 'remove')).toHaveLength(0); expect(f.retirePlanner).not.toHaveBeenCalled();
  });
  it('P9 an audited re-load of a live ref passes the admission gates, then reports already without any mutation', async () => {
    const f = fixture({ list: [BASE.branch, 'lane/old'] });
    expect(await f.run()).toMatchObject({ ok: true, registered: 'already', canonicalAudit: { ok: true } });
    // The live registration itself is never added, removed, replaced or rebuilt. (Other proved-merged entries may still
    // be retired by the normal retirement step, which is why the planner is not asserted absent.)
    for (const action of ['add', 'remove', 'replace']) expect(mutations(f, action)).toHaveLength(0);
    expect(f.calls.some((c) => c.args[0] === 'push')).toBe(false);
  });
  it('real settings R786 (#6588), R790 (a7200c728), R796 (166689d) pass the canonical ruled gate using fake IO', async () => {
    const shipped = JSON.parse(nodeFs.readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../settings/prototype-load.json'), 'utf8'));
    for (const ruling of ['R786', 'R790', 'R796']) {
      const entry = shipped.ruledWeakened.find((e) => e.ruling === ruling);
      expect(entry, ruling).toBeDefined();
      const f = fixture({ sha: entry.sha, ready: auditLines([{ ref: entry.ref, sha: entry.sha, tests: 'green', audit: 'WEAKENED', auditRuling: entry.ruling, auditDisclosed: entry.findings }]),
        audits: auditLines([auditRecord({ head: entry.sha, verdict: 'WEAKENED', findings: entry.findings })]), auditBaseInMain: TREE,
        settings: { ...shipped, daemons: settings.daemons, readyRecordPath: '~/ready', recordPath: '~/records', auditRecordPath: '~/canonical-audits.jsonl', workspaceRoot: '~/workspace' } });
      expect(await f.run({ branch: entry.ref })).toMatchObject({ ok: true, registered: true, canonicalAudit: { ok: true }, gate: { ruledWeakened: { ruling } } });
    }
  });
});


describe('test check-run evidence bounds (P8)', () => {
  const pass = { id: 1, head_sha: SHA, name: 'test', status: 'completed', conclusion: 'success', app: { id: 15368 }, check_suite: { id: 7 } };
  it('uses the latest test run on the exact SHA, even when an older success exists', () => {
    expect(prototypeLoad.testCheckEvidence({ total_count: 2, check_runs: [pass, { ...pass, id: 2, conclusion: 'failure' }] }, SHA)).toMatchObject({ sha: SHA, conclusion: 'failure' });
    expect(prototypeLoad.testCheckEvidence({ total_count: 1, check_runs: [{ ...pass, head_sha: TREE }] }, SHA)).toBeNull();
  });
  it('binds the test check to the GitHub Actions app, not its name alone', async () => {
    expect(prototypeLoad.testCheckEvidence({ total_count: 1, check_runs: [{ ...pass, app: { id: 1 } }] }, SHA)).toBeNull();
    expect(prototypeLoad.testCheckEvidence({ total_count: 1, check_runs: [{ ...pass, app: undefined }] }, SHA)).toBeNull();
    expect(prototypeLoad.testCheckEvidence({ total_count: 2, check_runs: [pass, { ...pass, id: 9, app: { id: 1 }, conclusion: 'success' }] }, SHA)).toMatchObject({ id: 1, appId: 15368 });
    const f = fixture({ ready: '', testCheck: async ({ sha }) => ({ sha, name: 'test', status: 'completed', conclusion: 'success', appId: 1 }) });
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'no-ready', detail: 'no-passing-test-check' });
    expect(mutations(f, 'add')).toHaveLength(0);
  });
  it('another workflow\'s newer success never hides a failing test suite; a rerun in the same suite does supersede', () => {
    const other = { ...pass, id: 9, check_suite: { id: 8 } };
    expect(prototypeLoad.testCheckEvidence({ total_count: 2, check_runs: [{ ...pass, conclusion: 'failure' }, other] }, SHA)).toMatchObject({ id: 1, conclusion: 'failure' });
    expect(prototypeLoad.testCheckEvidence({ total_count: 2, check_runs: [{ ...pass, conclusion: 'failure' }, { ...pass, id: 2 }] }, SHA)).toMatchObject({ id: 2, conclusion: 'success' });
    expect(prototypeLoad.testCheckEvidence({ total_count: 1, check_runs: [{ ...pass, check_suite: undefined }] }, SHA)).toBeNull();
  });
  it('binds the test suite to the expected workflow file and fails closed on any gap', () => {
    const ev = prototypeLoad.testCheckEvidence({ total_count: 1, check_runs: [pass] }, SHA);
    expect(ev.suiteIds).toEqual([7]);
    const run = { check_suite_id: 7, head_sha: SHA, path: '.github/workflows/ci.yml' };
    const ok = (runs, path) => prototypeLoad.testWorkflowBound(ev, { total_count: runs.length, workflow_runs: runs }, SHA, path);
    expect(ok([run])).toBe(true);
    expect(ok([{ ...run, path: '.github/workflows/ci.yml@refs/heads/x' }])).toBe(true);
    expect(ok([{ ...run, path: '.github/workflows/other.yml' }])).toBe(false);
    expect(ok([{ ...run, check_suite_id: 8 }])).toBe(false);
    expect(ok([{ ...run, head_sha: TREE }])).toBe(false);
    expect(ok([])).toBe(false);
    expect(ok([run], '')).toBe(false);
    expect(prototypeLoad.testWorkflowBound(ev, { total_count: 2, workflow_runs: [run] }, SHA)).toBe(false);
    expect(prototypeLoad.testWorkflowBound(null, { total_count: 1, workflow_runs: [run] }, SHA)).toBe(false);
  });
  it('refuses an oversized or incomplete page rather than treating a truncated success as evidence', () => {
    for (const total_count of [101, -1, null, 2]) expect(prototypeLoad.testCheckEvidence({ total_count, check_runs: [pass] }, SHA)).toBeNull();
    expect(prototypeLoad.testCheckEvidence({ total_count: 100, check_runs: Array.from({ length: 100 }, (_, i) => ({ ...pass, id: i })) }, SHA)).toMatchObject({ sha: SHA, conclusion: 'success' });
  });
});


// PR #6610 review: stored readiness for other code must not strand an iterated branch, but negative evidence about
// THIS head (its own sha, or the same net diff) must still refuse.
// PR #6610 red team: the readiness a successful ruled carry appends names the NEW sha, so the next identical load must
// still bind that record to the carried canonical audit of the OLD sha (same net diff), not demand a re-audit.
describe('a ruled carry stays loadable after it appends its own readiness', () => {
  const FP = 'e'.repeat(64), OTHER_FP = '1'.repeat(64), OLD = 'd'.repeat(40);
  const findings = ['disclosed weakening'];
  const weak = (o = {}) => ({ ref: BASE.branch, sha: OLD, fingerprint: FP, tests: 'green', audit: 'WEAKENED', auditRuling: 'R396', auditDisclosed: findings, ...o });
  const entry = (o = {}) => ({ ref: BASE.branch, sha: OLD, fingerprint: FP, ruling: 'R396', findings, ...o });
  const oldAudit = (o = {}) => auditRecord({ head: OLD, verdict: 'WEAKENED', findings, fingerprint: FP, base: 'e'.repeat(40), ...o });
  const gateFor = (o = {}) => ({ source: 'ready-record', record: { sha: SHA, fingerprint: FP, ...o }, ruledWeakened: { ruling: 'R396', findings } });
  const evidence = (audits, gate, liveFp = FP) => prototypeLoad.canonicalAuditEvidence(audits, SHA, () => true, liveFp, { ruledWeakened: gate });
  it('the second identical load admits: the gate record on the new sha binds to the carried WEAKENED audit', async () => {
    const audits = auditLines([oldAudit()]);
    const settings = { ruledWeakened: [entry()] };
    const first = auditedFixture('warn', { ready: auditLines([weak()]), settings, audits, fingerprint: () => FP });
    expect(await first.run()).toMatchObject({ ok: true, gate: { ruledWeakened: { ruling: 'R396' } } });
    expect(first.readyWrites).toHaveLength(1);
    const { path: _path, ...appended } = first.readyWrites[0];
    expect(appended).toMatchObject({ sha: SHA, fingerprint: FP, audit: 'WEAKENED', auditRuling: 'R396' });
    const second = auditedFixture('warn', { ready: auditLines([weak(), appended]), settings, audits, fingerprint: () => FP });
    expect(await second.run()).toMatchObject({ ok: true, canonicalAudit: { ok: true }, gate: { ruledWeakened: { ruling: 'R396' } } });
  });
  it('binds only on the same net diff, the disclosed findings and a covered base', () => {
    expect(evidence([oldAudit()], gateFor())).toMatchObject({ ok: true, record: { head: OLD } });
    expect(evidence([oldAudit()], gateFor({ fingerprint: OTHER_FP }))).toEqual({ ok: false, reason: 'weakened' });
    expect(evidence([oldAudit()], gateFor({ fingerprint: undefined }))).toEqual({ ok: false, reason: 'weakened' });
    expect(evidence([oldAudit({ findings: ['other'] })], gateFor())).toEqual({ ok: false, reason: 'weakened' });
    expect(evidence([oldAudit()], { ...gateFor(), ruledWeakened: undefined })).toEqual({ ok: false, reason: 'weakened' });
    expect(evidence([oldAudit({ fingerprint: OTHER_FP })], gateFor())).toEqual({ ok: false, reason: 'no-record' });
    expect(evidence([oldAudit()], gateFor(), OTHER_FP)).toEqual({ ok: false, reason: 'no-record' });
    expect(prototypeLoad.canonicalAuditEvidence([oldAudit()], SHA, () => false, FP, { ruledWeakened: gateFor() })).toEqual({ ok: false, reason: 'weakened' });
  });
});

describe('stale readiness never blocks a code-changed head', () => {
  const FP = 'e'.repeat(64), OTHER_FP = '1'.repeat(64), OLD = 'd'.repeat(40);
  const rec = (o = {}) => ({ ref: BASE.branch, sha: SHA, tests: 'green', audit: 'NOT WEAKENED', ...o });
  it('a second load of the same ref at a code-different sha writes fresh readiness from the first load\'s record', async () => {
    const first = fixture({ ready: '', sha: OLD });
    expect(await first.run()).toMatchObject({ ok: true, gate: { source: 'canonical-check-run' } });
    expect(first.readyWrites).toHaveLength(1);
    const { path: _path, ...stored } = first.readyWrites[0];
    const second = fixture({ ready: auditLines([stored]) });
    expect(await second.run()).toMatchObject({ ok: true, stopReason: null, gate: { source: 'canonical-check-run' } });
    expect(second.readyWrites).toHaveLength(1);
    expect(second.readyWrites[0]).toMatchObject({ ref: BASE.branch, sha: SHA, tests: 'green', audit: 'NOT WEAKENED' });
  });
  it.each([
    ['a green record for another sha', [rec({ sha: OLD })]],
    ['an unruled WEAKENED record for another sha with no fingerprint', [rec({ sha: OLD, audit: 'WEAKENED' })]],
    ['a red record for another sha', [rec({ sha: OLD, tests: 'red' })]],
  ])('%s does not refuse the new head', async (_, records) => {
    const f = fixture({ ready: auditLines(records) });
    expect(await f.run()).toMatchObject({ ok: true, gate: { source: 'canonical-check-run' } });
    expect(f.readyWrites).toHaveLength(1);
  });
  it('a record carrying a DIFFERENT net-diff fingerprint is other code and does not refuse', async () => {
    const f = fixture({ ready: auditLines([rec({ sha: OLD, audit: 'WEAKENED', fingerprint: FP })]), fingerprint: () => OTHER_FP });
    expect(await f.run()).toMatchObject({ ok: true, gate: { source: 'canonical-check-run' } });
  });
  it.each([
    ['its own latest record is red after an older green one', [rec(), rec({ tests: 'red' })]],
    ['its own record is unruled WEAKENED', [rec({ audit: 'WEAKENED' })]],
    ['an upper-case --sha still finds its own negative record', [rec({ tests: 'red', sha: SHA.toUpperCase() })]],
    ['a record with no usable sha cannot be classified, so it refuses', [{ ref: BASE.branch, tests: 'red', audit: 'NOT WEAKENED' }]],
  ])('still refuses when %s', async (_, records) => {
    const f = fixture({ ready: auditLines(records) });
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'no-ready', detail: 'no-fix-ready-record' });
    expect(f.calls).toEqual([]); expect(f.readyWrites).toEqual([]);
  });
  it.each([['null', () => null], ['throw', () => { throw new Error('boom'); }]])(
    'an unreadable live fingerprint (%s) cannot clear another sha\'s negative evidence that stores a fingerprint', async (_, fingerprint) => {
      const f = fixture({ ready: auditLines([rec({ sha: OLD, tests: 'red', fingerprint: FP })]), fingerprint });
      expect(await f.run()).toMatchObject({ ok: false, stopReason: 'no-ready', detail: 'no-fix-ready-record' });
      expect(f.readyWrites).toEqual([]); expect(mutations(f, 'add')).toHaveLength(0);
    });
  it('still refuses when negative evidence for the same net diff sits on another sha (carried), and never writes readiness', async () => {
    const f = fixture({ ready: auditLines([rec({ sha: OLD, audit: 'WEAKENED', fingerprint: FP })]), fingerprint: () => FP });
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'no-ready', detail: 'no-fix-ready-record' });
    expect(f.readyWrites).toEqual([]); expect(mutations(f, 'add')).toHaveLength(0);
  });
});

// PR #6610 review: every loader-level test above injects `testCheck`; these leave the seam at its default so the
// production reader (gh api, completeness checks, workflow binding, configured workflow path) is what admits or refuses.
describe('default test check-run reader (production wiring)', () => {
  const REPO_SLUG = 'web-everything/web-everything';
  const run = (o = {}) => ({ id: 1, head_sha: SHA, name: 'test', status: 'completed', conclusion: 'success', app: { id: 15368 }, check_suite: { id: 7 }, ...o });
  const wf = (o = {}) => ({ check_suite_id: 7, head_sha: SHA, path: '.github/workflows/ci.yml', ...o });
  const conflictPr = { number: 42, state: 'open', head: { sha: SHA, ref: BASE.branch, repo: { full_name: REPO_SLUG } }, mergeable_state: 'dirty', mergeable: false };
  function ghFixture({ checks = { total_count: 1, check_runs: [run()] }, runs = { total_count: 1, workflow_runs: [wf()] }, fail = null, checksRaw, runsRaw, repositoryRaw, pr = null, listedPr = pr, ...options } = {}) {
    const gh = [];
    const combinedIO = { fs: {},
      handles: (cmd, args) => cmd === 'gh' || (cmd === 'git' && args[0] === 'remote' && args[1] === 'get-url'),
      exec: (cmd, args) => {
        if (cmd === 'git') return `https://github.com/${REPO_SLUG}.git\n`;
        gh.push(args.join(' '));
        const bad = () => { throw Object.assign(new Error('gh: HTTP 500'), { status: 1, stdout: '', stderr: 'HTTP 500' }); };
        if (args[0] === 'repo' && args[1] === 'view') return fail === 'repo' ? bad() : repositoryRaw ?? JSON.stringify({ nameWithOwner: REPO_SLUG, url: `https://github.com/${REPO_SLUG}` });
        if (args[1]?.includes('/pulls?')) return JSON.stringify(listedPr ? [listedPr] : []);
        if (args[1]?.endsWith('/pulls/42')) return fail === 'mergeability' ? bad() : JSON.stringify(pr);
        if (args[0] === 'api' && args[1].includes('/check-runs') && fail === 'overflow') throw Object.assign(new Error('maxBuffer exceeded'), { code: 'ENOBUFS' });
        if (args[0] === 'api' && args[1].includes('/check-runs')) return fail === 'checks' ? bad() : checksRaw ?? JSON.stringify(checks);
        if (args[0] === 'api' && args[1].includes('/actions/runs')) return fail === 'runs' ? bad() : runsRaw ?? JSON.stringify(runs);
        throw new Error(`unexpected gh call ${args.join(' ')}`);
      } };
    return { gh, ...fixture({ ready: '', defaultTestCheck: true, combinedIO, ...options }) };
  }
  const refused = async (f, detail = 'ci-workflow-unbound') => {
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'no-ready', detail, fallback: expect.any(String) });
    expect(f.readyWrites).toEqual([]); expect(mutations(f, 'add')).toHaveLength(0);
  };
  it.each([
    ['repository API unavailable', { fail: 'repo' }, 'ci-api-unavailable'],
    ['check-runs API unavailable', { fail: 'checks' }, 'ci-checks-unreadable'],
    ['test check missing', { checks: { total_count: 0, check_runs: [] } }, 'ci-test-check-missing'],
    ['workflow-runs API unavailable', { fail: 'runs' }, 'ci-workflows-unreadable'],
    ['workflow unbound', { runs: { total_count: 0, workflow_runs: [] } }, 'ci-workflow-unbound'],
    ['malformed checks', { checksRaw: '{' }, 'ci-checks-unreadable'],
    ['malformed workflows', { runsRaw: '{' }, 'ci-workflows-unreadable'],
  ])('names the non-urgent refusal when %s', async (_, options, detail) => {
    await refused(ghFixture(options), detail);
  });
  it('names an unreadable repository identity', async () => {
    await refused(ghFixture({ repositoryRaw: '{}' }), 'ci-repository-unreadable');
  });
  it.each([false, true])('refuses a light-only production check page for urgent=%s', async urgent => {
    const root = mkdtempSync(join(tmpdir(), 'light-load-'));
    try {
      const f = ghFixture({ root, checks: { total_count: 2, check_runs: [run(), run({ id: 2, name: 'spec-tests (1)' })] } });
      expect(await f.run({ urgent, reason: 'Critical daemon repair' })).toMatchObject({ ok: false, stopReason: 'no-ready', detail: 'ci-test-check-missing' });
      expect(mutations(f, 'add')).toHaveLength(0);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it.each([false, true])('a light marker cannot bypass production workflow binding for urgent=%s', async urgent => {
    const root = mkdtempSync(join(tmpdir(), 'light-binding-load-'));
    try {
      const f = ghFixture({ root,
        checks: { total_count: 3, check_runs: [run(), run({ id: 2, name: 'spec-tests (1)' }), run({ id: 3, check_suite: { id: 8 } })] },
        runs: { total_count: 2, workflow_runs: [wf({ path: '.github/workflows/other.yml' }), wf({ check_suite_id: 8 })] } });
      expect(await f.run({ urgent, reason: 'Critical daemon repair' })).toMatchObject({ ok: false, stopReason: 'no-ready', detail: 'ci-workflow-unbound' });
      expect(f.readyWrites).toEqual([]);
      expect(mutations(f, 'add')).toHaveLength(0);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  const urgentReceipt = () => {
    const marker = { sha: SHA, fuiSha: SHA, fuiRepo: 'https://github.com/frontier-ui/frontierui', suite: 'full', shards: 1, result: 'green', startedAt: new Date(-2000).toISOString(), finishedAt: new Date(-1000).toISOString(), host: 'test-host', repo: `https://github.com/${REPO_SLUG}`, steps: ['fetch-main-history', 'install-fui', 'install', 'unit:unit:1/1', 'coverage', 'hostPaths', 'integration', 'standards'] };
    return JSON.stringify({ ...marker, sig: urgentSignature(marker, urgentKey) });
  };
  it.each([
    ['dirty', conflictPr],
    ['mergeable false', { ...conflictPr, mergeable_state: 'blocked' }],
  ])('loads a conflicting exact head with a signed receipt (%s) and records conflict evidence', async (_, pr) => {
    const f = ghFixture({ pr, urgentLedger: urgentReceipt(), checks: { total_count: 0, check_runs: [] } });
    expect(await f.run({ urgent: true, reason: 'Critical daemon repair' })).toMatchObject({ ok: true });
    expect(f.readyWrites.at(-1).testCheck).toMatchObject({ source: 'urgent-local-full', conflict: true });
    expect(f.records).toContainEqual(expect.objectContaining({ type: 'prototype-load.urgent', conflict: { pr: 42, mergeableState: pr.mergeable_state } }));
    expect(f.gh).toContain(`api repos/${REPO_SLUG}/pulls?head=web-everything%3Alane%2Fnew&state=open&per_page=2 --hostname github.com`);
  });
  it.each([false, true])('admits the receipt-bound conflicting head behind main without synthesizing a merge (dry run: %s)', async dryRun => {
    const f = ghFixture({ pr: conflictPr, urgentLedger: urgentReceipt(), checks: { total_count: 0, check_runs: [] },
      behind: true, mergeConflict: true, diff: 'M\0x\0D\0main-only.mjs\0' });
    const result = await f.run({ urgent: true, reason: 'Critical daemon repair', dryRun });
    expect(result).toMatchObject({ ok: true, effectiveRef: BASE.branch, effectiveSha: SHA,
      mainCheck: { contains: false, own: ['x'], effectivePaths: ['x'] } });
    expect(result.wouldMerge).toBeUndefined();
    expect(f.calls.some(c => ['commit-tree', 'push'].includes(c.args[0]))).toBe(false);
    expect(f.calls.some(c => c.cmd === 'node' && c.args.includes('--check'))).toBe(true);
    expect(mutations(f, 'add')).toHaveLength(dryRun ? 0 : 1);
    if (!dryRun) {
      expect(result.adopted).toBe(true);
      expect(f.calls).toContainEqual(expect.objectContaining({ cmd: 'git',
        args: ['-C', result.clone, 'merge-base', '--is-ancestor', SHA, 'HEAD'] }));
      expect(f.readyWrites.at(-1).testCheck).toMatchObject({ source: 'urgent-local-full', conflict: true });
      expect(f.records).toContainEqual(expect.objectContaining({ type: 'prototype-load.urgent',
        registration: { clone: expect.any(String), ref: BASE.branch, sha: SHA },
        conflict: { pr: 42, mergeableState: 'dirty' } }));
    }
  });

  it('still refuses a receipt-bound main conflict when the target overlay conflicts', async () => {
    const f = ghFixture({ pr: conflictPr, urgentLedger: urgentReceipt(), checks: { total_count: 0, check_runs: [] },
      behind: true, mergeConflict: true, conflicts: [BASE.branch] });
    expect(await f.run({ urgent: true, reason: 'Critical daemon repair' })).toMatchObject({ ok: false, stopReason: 'check-conflict' });
    expect(mutations(f, 'add')).toHaveLength(0);
  });

  it('does not bypass the main conflict guard on passing CI alone', async () => {
    const f = ghFixture({ pr: conflictPr, behind: true, mergeConflict: true });
    expect(await f.run({ urgent: true, reason: 'Critical daemon repair' })).toMatchObject({ ok: false, stopReason: 'behind-main-conflict' });
    expect(mutations(f, 'add')).toHaveLength(0);
  });

  it.each([
    ['unknown', { pr: { ...conflictPr, mergeable_state: 'unknown', mergeable: null } }],
    ['missing', { pr: { ...conflictPr, mergeable_state: undefined, mergeable: undefined } }],
    ['unreadable', { pr: conflictPr, fail: 'mergeability' }],
    ['list head mismatch', { pr: conflictPr, listedPr: { ...conflictPr, head: { ...conflictPr.head, sha: TREE } } }],
    ['detail head mismatch', { listedPr: conflictPr, pr: { ...conflictPr, head: { ...conflictPr.head, sha: TREE } } }],
  ])('keeps existing urgent rules without the conflict exception for %s mergeability', async (_, options) => {
    // Existing rule (receipt fallback only when the CI API is unreachable): a missing test check still refuses.
    const f = ghFixture({ ...options, urgentLedger: urgentReceipt(), checks: { total_count: 0, check_runs: [] } });
    expect(await f.run({ urgent: true, reason: 'Critical daemon repair' })).toMatchObject({ ok: false, detail: 'ci-test-check-missing' });
    expect(f.readyWrites).toEqual([]); expect(mutations(f, 'add')).toHaveLength(0);
  });
  it('refuses a conflicting head without a valid receipt and still vetoes completed CI failure', async () => {
    const missing = ghFixture({ pr: conflictPr, checks: { total_count: 0, check_runs: [] } });
    expect(await missing.run({ urgent: true, reason: 'Critical daemon repair' })).toMatchObject({ ok: false, detail: 'no-urgent-marker' });
    const failed = ghFixture({ pr: conflictPr, urgentLedger: urgentReceipt(), checks: { total_count: 1, check_runs: [run({ conclusion: 'failure' })] } });
    expect(await failed.run({ urgent: true, reason: 'Critical daemon repair' })).toMatchObject({ ok: false, detail: 'ci-failed-urgent' });
    expect(mutations(failed, 'add')).toHaveLength(0);
  });
  // The conflict exemption covers only "no check named test at all"; every other CI refusal still stops a conflicting head.
  it.each([
    ['a foreign-app test check', { checks: { total_count: 1, check_runs: [run({ app: { id: 999 } })] } }, 'ci-test-check-missing'],
    ['an unbound workflow', { runs: { total_count: 1, workflow_runs: [wf({ path: '.github/workflows/other.yml' })] } }, 'ci-workflow-unbound'],
    ['incomplete checks', { checks: { total_count: 2, check_runs: [run()] } }, 'ci-checks-unreadable'],
    ['an unreadable checks API', { fail: 'checks' }, 'ci-checks-unreadable'],
  ])('still refuses a conflicting head with a valid receipt on %s', async (_, options, detail) => {
    const f = ghFixture({ pr: conflictPr, urgentLedger: urgentReceipt(), ...options });
    expect(await f.run({ urgent: true, reason: 'Critical daemon repair' })).toMatchObject({ ok: false, detail });
    expect(f.readyWrites).toEqual([]); expect(mutations(f, 'add')).toHaveLength(0);
  });
  it.each(['failure', 'cancelled', 'timed_out', 'action_required', 'startup_failure'])(
    'urgent refuses a pending suite plus another suite completed with %s', async conclusion => {
      const f = ghFixture({ urgentLedger: urgentReceipt(), checks: { total_count: 2, check_runs: [
        run({ status: 'in_progress', conclusion: null }),
        run({ id: 2, name: 'other-check', app: { id: 1 }, check_suite: { id: 8 }, conclusion }),
      ] } });
      expect(await f.run({ urgent: true, reason: 'Critical daemon repair' })).toMatchObject({ ok: false, detail: 'ci-failed-urgent' });
      expect(f.readyWrites).toEqual([]); expect(mutations(f, 'add')).toHaveLength(0);
      expect(f.reads.some(p => p.includes('urgent-full-green'))).toBe(false);
    });
  it('urgent refuses a failed run even when the workflow-binding read is unavailable', async () => {
    const f = ghFixture({ fail: 'runs', urgentLedger: urgentReceipt(), checks: { total_count: 1, check_runs: [run({ conclusion: 'failure' })] } });
    expect(await f.run({ urgent: true, reason: 'Critical daemon repair' })).toMatchObject({ ok: false, detail: 'ci-failed-urgent' });
    expect(f.readyWrites).toEqual([]); expect(mutations(f, 'add')).toHaveLength(0);
    // The raw veto happens before the unavailable binding reader can hide the failure.
    expect(f.gh.some(c => c.includes('/actions/runs'))).toBe(false);
  });
  it.each([
    ['unavailable repository API (nonzero)', { fail: 'repo' }],
    ['queued CI', { checks: { total_count: 1, check_runs: [run({ status: 'queued', conclusion: null })] } }],
    ['pending CI', { checks: { total_count: 1, check_runs: [run({ status: 'in_progress', conclusion: null })] } }],
  ])('urgent requires a signed receipt with %s', async (_, options) => {
    const f = ghFixture({ ...options, urgentLedger: urgentReceipt() });
    expect(await f.run({ urgent: true, reason: 'Critical daemon repair' })).toMatchObject({ ok: true });
    expect(f.readyWrites.at(-1).testCheck.source).toBe('urgent-local-full');
    const missing = ghFixture(options);
    expect(await missing.run({ urgent: true, reason: 'Critical daemon repair' })).toMatchObject({ ok: false, detail: 'no-urgent-marker' });
    expect(missing.readyWrites).toEqual([]);
  });
  it.each([
    ['unreadable repository identity', { repositoryRaw: '{}' }],
    ['unavailable raw checks (API nonzero)', { fail: 'checks' }],
    ['unavailable workflow binding (API nonzero)', { fail: 'runs' }],
    ['absent check', { checks: { total_count: 0, check_runs: [] } }],
    ['a failure on another SHA', { checks: { total_count: 1, check_runs: [run({ head_sha: TREE, conclusion: 'failure' })] } }],
    ['check response buffer overflow', { fail: 'overflow' }],
    ['invalid check JSON', { checksRaw: '{' }],
    ['missing check array', { checks: { total_count: 0 } }],
    ['incomplete checks', { checks: { total_count: 2, check_runs: [run()] } }],
    ['oversized checks', { checks: { total_count: 101, check_runs: Array.from({ length: 101 }, () => run()) } }],
    ['malformed check', { checks: { total_count: 1, check_runs: [run({ check_suite: null })] } }],
    ['unknown check status', { checks: { total_count: 1, check_runs: [run({ status: 'unknown' })] } }],
    ['invalid workflow JSON', { runsRaw: '{' }],
    ['incomplete workflows', { runs: { total_count: 2, workflow_runs: [wf()] } }],
    ['oversized workflows', { runs: { total_count: 101, workflow_runs: Array.from({ length: 101 }, () => wf()) } }],
    ['malformed workflow', { runs: { total_count: 1, workflow_runs: [null] } }],
    ['foreign workflow', { runs: { total_count: 1, workflow_runs: [wf({ path: '.github/workflows/other.yml' })] } }],
  ])('urgent refuses %s before reading a signed receipt', async (_, options) => {
    const f = ghFixture({ ...options, urgentLedger: urgentReceipt() });
    const detail = options.repositoryRaw ? 'ci-repository-unreadable'
      : options.fail === 'runs' || options.runs || options.runsRaw ? (_.startsWith('foreign') ? 'ci-workflow-unbound' : 'ci-workflows-unreadable')
      : _ === 'absent check' || options.checks?.check_runs?.[0]?.head_sha === TREE ? 'ci-test-check-missing' : 'ci-checks-unreadable';
    const recovery = detail === 'ci-workflow-unbound' ? 'Bind every test check suite'
      : detail === 'ci-test-check-missing' ? 'Complete the GitHub Actions test check' : 'Repair';
    expect(await f.run({ urgent: true, reason: 'Critical daemon repair' })).toMatchObject({ ok: false, detail, fallback: expect.stringContaining(recovery) });
    expect(f.readyWrites).toEqual([]); expect(mutations(f, 'add')).toHaveLength(0);
    expect(f.reads.some(p => p.includes('urgent-full-green'))).toBe(false);
  });
  it('admits a passing test bound to the expected workflow file and writes fresh readiness', async () => {
    const f = ghFixture();
    expect(await f.run()).toMatchObject({ ok: true, gate: { source: 'canonical-check-run' } });
    expect(f.readyWrites[0]).toMatchObject({ sha: SHA, testCheck: { sha: SHA, name: 'test', conclusion: 'success', appId: 15368 } });
    expect(f.gh.some((c) => c.includes(`commits/${SHA}/check-runs`))).toBe(true);
    expect(f.gh.some((c) => c.includes(`actions/runs?head_sha=${SHA}`))).toBe(true);
  });
  it('refuses a same-named success from a foreign workflow file', async () => {
    await refused(ghFixture({ runs: { total_count: 1, workflow_runs: [wf({ path: '.github/workflows/other.yml' })] } }));
  });
  it('binds to the CONFIGURED workflow path, not a hard-coded one', async () => {
    await refused(ghFixture({ settings: { testWorkflowPath: '.github/workflows/other.yml' } }));
    expect(await ghFixture({ settings: { testWorkflowPath: '.github/workflows/other.yml' },
      runs: { total_count: 1, workflow_runs: [wf({ path: '.github/workflows/other.yml' })] } }).run()).toMatchObject({ ok: true });
  });
  it.each([
    ['a failed workflow-runs read', { fail: 'runs' }],
    ['a failed check-runs read', { fail: 'checks' }],
    ['a truncated workflow-runs page', { runs: { total_count: 2, workflow_runs: [wf()] } }],
    ['a truncated check-runs page', { checks: { total_count: 101, check_runs: [run()] } }],
    ['a check-run from another GitHub app', { checks: { total_count: 1, check_runs: [run({ app: { id: 1 } })] } }],
    ['a failing test check-run', { checks: { total_count: 1, check_runs: [run({ conclusion: 'failure' })] } }],
  ])('refuses on %s', async (_, options) => { await refused(ghFixture(options), options.checks?.check_runs?.[0]?.conclusion === 'failure' ? 'ci-test-failed' : options.fail === 'runs' || options.runs ? 'ci-workflows-unreadable' : options.checks?.check_runs?.[0]?.app?.id === 1 ? 'ci-test-check-missing' : 'ci-checks-unreadable'); });
});

const shippedRuledSettings = JSON.parse(nodeFs.readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../settings/prototype-load.json'), 'utf8'));
it.skipIf(!shippedRuledSettings.ruledWeakened.some((e) => e.ruling === 'R803'))('real settings #6603 R803 passes the canonical ruled gate (requires its settings entry)', async () => {
  const entry = shippedRuledSettings.ruledWeakened.find((e) => e.ruling === 'R803');
  expect(entry).toBeDefined();
  const f = fixture({ sha: entry.sha, ready: auditLines([{ ref: entry.ref, sha: entry.sha, tests: 'green', audit: 'WEAKENED', auditRuling: entry.ruling, auditDisclosed: entry.findings }]),
    audits: auditLines([auditRecord({ head: entry.sha, verdict: 'WEAKENED', findings: entry.findings })]), auditBaseInMain: TREE,
    settings: { ...shippedRuledSettings, daemons: settings.daemons, readyRecordPath: '~/ready', recordPath: '~/records', auditRecordPath: '~/canonical-audits.jsonl', workspaceRoot: '~/workspace' } });
  expect(await f.run({ branch: entry.ref })).toMatchObject({ ok: true, registered: true, canonicalAudit: { ok: true }, gate: { ruledWeakened: { ruling: 'R803' } } });
});


describe('canonical audit waiver requires ready evidence', () => {
  const findings = ['Accepted finding, verbatim.'];
  const waiver = { ref: BASE.branch, sha: SHA, ruling: 'R396', findings };
  const FP = '1'.repeat(64), OLD = 'd'.repeat(40);
  const make = (entry = waiver, options = {}) => auditedFixture('refuse', {
    ready: '', audits: auditLines([auditRecord({ verdict: 'WEAKENED', findings })]),
    auditBaseInMain: TREE, settings: { ruledWeakened: [entry] }, ...options,
  });
  const ready = (entry = waiver) => ({ ref: entry.ref, sha: entry.sha, tests: 'green', audit: 'WEAKENED', auditRuling: entry.ruling, auditDisclosed: entry.findings });
  it('refuses waiver alone and names the fix-ready-record writer', async () => {
    const f = make({ ...waiver, sha: SHA.toUpperCase() });
    const out = await f.run();
    expect(out).toMatchObject({ ok: false, stopReason: 'no-canonical-audit' });
    expect(out.fallback).toContain('waiver exists but no fix-ready record');
    expect(out.fallback).toContain('scripts/operations/fix-ready-record.mjs');
    expect(f.readyWrites).toHaveLength(0);
    expect(f.admitted).toHaveLength(0);
  });
  it('admits a waiver with a matching fix-ready record, including suffixed R-numbers', async () => {
    for (const ruling of ['R396', 'R123a+R396']) {
      const entry = { ...waiver, ruling };
      expect(await make(entry, { ready: auditLines([ready(entry)]) }).run())
        .toMatchObject({ ok: true, gate: { source: 'ready-record', ruledWeakened: { ruling } } });
    }
  });
  it('a ready record without ruling and disclosure cannot admit a waived WEAKENED audit', async () => {
    const out = await make(waiver, { ready: auditLines([{ ...ready(), audit: 'NOT WEAKENED', auditRuling: undefined, auditDisclosed: undefined }]) }).run();
    expect(out).toMatchObject({ ok: false, stopReason: 'no-canonical-audit' });
    expect(out.fallback).toContain('waiver exists but no fix-ready record');
    expect(out.fallback).toContain('scripts/operations/fix-ready-record.mjs');
  });
  it('same-diff waiver alone refuses; a matching carried fix-ready record admits', async () => {
    const entry = { ...waiver, sha: OLD, fingerprint: FP };
    const out = await make(entry, { fingerprint: () => FP }).run();
    expect(out).toMatchObject({ ok: false, stopReason: 'no-canonical-audit' });
    expect(out.fallback).toContain('waiver exists but no fix-ready record');
    expect(await make(entry, { ready: auditLines([{ ...ready(entry), fingerprint: FP }]),
      audits: auditLines([auditRecord({ head: OLD, fingerprint: FP, verdict: 'WEAKENED', findings })]), fingerprint: () => FP }).run())
      .toMatchObject({ ok: true, canonicalAudit: { ok: true } });
  });
  it.each([
    ['wrong sha', { sha: OLD }], ['wrong ref', { ref: 'lane/other' }],
    ['wrong findings', { findings: ['different'] }], ['invalid ruling', { ruling: 'yes' }],
    ['empty findings', { findings: [] }],
  ])('%s refuses canonical audit', async (_, changes) => {
    const f = make({ ...waiver, ...changes });
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'no-canonical-audit' });
    expect(f.admitted).toHaveLength(0);
    expect(f.readyWrites).toHaveLength(0);
  });
  it('a changed or unreadable fingerprint cannot carry a wrong-sha waiver', async () => {
    for (const fingerprint of [() => null, () => '2'.repeat(64)]) {
      expect(await make({ ...waiver, sha: OLD, fingerprint: FP }, { fingerprint }).run())
        .toMatchObject({ ok: false, stopReason: 'no-canonical-audit' });
    }
  });
  it('allows a same-diff carried audit but still requires canonical base coverage', async () => {
    const options = { ready: auditLines([{ ...ready(), fingerprint: FP }]), audits: auditLines([auditRecord({ head: OLD, fingerprint: FP, verdict: 'WEAKENED', findings })]), fingerprint: () => FP };
    expect(await make(waiver, options).run()).toMatchObject({ ok: true });
    expect(await make(waiver, { ...options, auditBaseInMain: undefined }).run())
      .toMatchObject({ ok: false, stopReason: 'no-canonical-audit' });
  });
  it('a matching waiver with an unusable audit names the missing fix-ready record and recovery step', async () => {
    const out = await make(waiver, { audits: '' }).run();
    expect(out).toMatchObject({ ok: false, stopReason: 'no-canonical-audit' });
    expect(out.fallback).toContain('waiver exists but no fix-ready record');
    expect(out.fallback).toContain('scripts/operations/fix-ready-record.mjs');
    const other = await make({ ...waiver, sha: OLD }, { audits: '' }).run();
    expect(other.fallback).toContain('codex-audit --base=origin/main');
    expect(other.fallback).not.toContain('waiver exists');
  });
  it('waiver alone refuses before test evidence and never writes a ready record', async () => {
    const f = make(waiver, { testCheck: async () => null });
    expect(await f.run()).toMatchObject({ ok: false, canonicalAudit: { ok: false }, stopReason: 'no-canonical-audit', gate: null });
    expect(f.readyWrites).toHaveLength(0);
    expect(f.admitted).toHaveLength(0);
  });
  it('does not bypass a refusing fix-ready record', async () => {
    const f = make(waiver, { ready: auditLines([{ ref: BASE.branch, sha: SHA, tests: 'red', audit: 'WEAKENED' }]) });
    expect(await f.run()).toMatchObject({ ok: false, stopReason: 'no-ready' });
    expect(f.readyWrites).toHaveLength(0);
  });
});


describe('recorder-to-load same-diff waiver admission', () => {
  it('records an older-head approval and admits the equivalent current head through the persisted ops store', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'record-to-load-'));
    try {
      const OLD = 'd'.repeat(40), FP = '1'.repeat(64), findings = ['Accepted old-head finding.'];
      const waiverStore = join(dir, 'ruled-weakened.jsonl');
      const request = { ref: BASE.branch, sha: OLD, ruling: 'untrusted', fingerprint: '9'.repeat(64), findings };
      const approval = { ref: BASE.branch, sha: OLD, ruling: 'R396', findingsHash: findingsHash(findings) };
      const audit = auditRecord({ head: OLD, fingerprint: FP, verdict: 'WEAKENED', findings });
      expect(recordWaivers({ path: waiverStore, env: { HOME: dir }, repo: '.',
        read: file => file.endsWith('rulings.md') ? '**R396**' : JSON.stringify(file.endsWith('waiver-requests.jsonl')
          ? request : file.endsWith('waiver-approvals.jsonl') ? approval : audit),
        exec: () => ({ status: 0, stdout: `${SHA}\trefs/heads/${BASE.branch}\n` }),
        fingerprint: (repo, base, sha) => [OLD, SHA].includes(sha) ? FP : null,
        now: () => new Date('2026-11-19T12:00:00Z'), log: () => {},
      }).counts.added).toBe(1);
      const persisted = JSON.parse(nodeFs.readFileSync(waiverStore, 'utf8'));
      expect(persisted).toMatchObject({ sha: OLD, fingerprint: FP, ruling: 'R396', findings });
      const make = (fingerprint = FP, records = [audit]) => auditedFixture('refuse', {
        ready: auditLines([{ ref: BASE.branch, sha: OLD, fingerprint: FP, tests: 'green', audit: 'WEAKENED', auditRuling: 'R396', auditDisclosed: findings }]), waiverStore, audits: auditLines(records), auditBaseInMain: TREE, fingerprint: () => fingerprint,
      });
      const admitted = make();
      expect(await admitted.run()).toMatchObject({ ok: true, canonicalAudit: { ok: true },
        gate: { source: 'ready-record' }, registered: true });
      expect(admitted.readyWrites.at(-1)).toMatchObject({ sha: SHA, auditRuling: 'R396', auditDisclosed: findings });
      expect(await make('2'.repeat(64)).run()).toMatchObject({ ok: false, stopReason: 'no-canonical-audit' });
      expect(await make(FP, [{ ...audit, findings: ['changed findings'] }]).run())
        .toMatchObject({ ok: false, stopReason: 'no-canonical-audit' });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});


describe('light suite prototype evidence and urgent monitoring', () => {
  const row = (name = 'test', extra = {}) => ({ id: 10, name, head_sha: SHA, status: 'completed', conclusion: 'success', app: { id: 15368 }, check_suite: { id: 7 }, ...extra });
  const lightRows = () => [row(), row('spec-tests (1)', { id: 11 })];
  const page = rows => ({ total_count: rows.length, check_runs: rows });
  it('refuses a light success and a marker without suite identity', () => {
    expect(prototypeLoad.testCheckEvidence(page(lightRows()), SHA)).toBeNull();
    expect(prototypeLoad.testCheckEvidence(page([row(), row('spec-tests (1)', { id: 11, check_suite: undefined })]), SHA)).toBeNull();
  });
  it('retains a full failure beside light success and a light failure alone', () => {
    expect(prototypeLoad.testCheckEvidence(page([...lightRows(), row('test', { id: 12, conclusion: 'failure', check_suite: { id: 8 } })]), SHA)).toMatchObject({ conclusion: 'failure', suiteIds: [7, 8] });
    expect(prototypeLoad.testCheckEvidence(page([row('test', { conclusion: 'failure' }), lightRows()[1]]), SHA)).toMatchObject({ conclusion: 'failure' });
  });
  it('binds every test suite including an ignored light success from another workflow', () => {
    const evidence = prototypeLoad.testCheckEvidence(page([...lightRows(), row('test', { id: 1, check_suite: { id: 8 } })]), SHA);
    const runs = { total_count: 2, workflow_runs: [
      { check_suite_id: 7, head_sha: SHA, path: '.github/workflows/other.yml' },
      { check_suite_id: 8, head_sha: SHA, path: '.github/workflows/ci.yml' },
    ] };
    expect(prototypeLoad.testWorkflowBound(evidence, runs, SHA)).toBe(false);
    expect(evidence.suiteIds).toEqual([7, 8]);
  });
  it('keeps the full proof and both suite bindings for a real light run beside a full run', () => {
    const evidence = prototypeLoad.testCheckEvidence(page([...lightRows(), row('test', { id: 1, check_suite: { id: 8 } })]), SHA);
    expect(evidence).toMatchObject({ conclusion: 'success', id: 1, suiteIds: [7, 8] });
    expect(prototypeLoad.testWorkflowBound(evidence, { total_count: 2, workflow_runs: [7, 8].map(check_suite_id =>
      ({ check_suite_id, head_sha: SHA, path: '.github/workflows/ci.yml' })) }, SHA)).toBe(true);
  });
  it('retains a newer light failure beside a full success', () => {
    expect(prototypeLoad.testCheckEvidence(page([row('test', { id: 1, check_suite: { id: 8 } }),
      row('test', { conclusion: 'failure' }), lightRows()[1]]), SHA)).toMatchObject({ conclusion: 'failure' });
  });
  it('keeps urgent monitoring pending when a light test belongs to another workflow', async () => {
    const root = mkdtempSync(join(tmpdir(), 'light-binding-sweep-'));
    try {
      const at = '2026-11-18T12:00:00Z';
      const load = { type: 'prototype-load.urgent', trackingId: 'binding-load', at, ref: 'lane/repair', sha: SHA, repo: 'https://example.com/o/r', clone: root,
        registration: { clone: root, ref: 'lane/repair-m1', sha: TREE } };
      const state = [], remove = vi.fn(), escalate = vi.fn();
      const deps = { loads: () => [load], state: () => state, now: () => at, required: () => ['test'],
        containsOverlay: () => true, mergedOverlay: () => false,
        overlayState: () => ({ corrupt: false, overlays: [{ ref: load.registration.ref }] }),
        checks: () => ({ ...page([...lightRows(), row('test', { id: 1, check_suite: { id: 8 } })]),
          workflows: { total_count: 2, workflow_runs: [
            { check_suite_id: 7, head_sha: SHA, path: '.github/workflows/other.yml' },
            { check_suite_id: 8, head_sha: SHA, path: '.github/workflows/ci.yml' },
          ] } }), remove, event: () => {}, settle: e => state.push(e), escalate };
      expect(await urgentSweep({}, deps)).toMatchObject({ results: [{ status: 'pending' }] });
      expect(state.some(r => r.status === 'monitoring-green')).toBe(false);
      expect(remove).not.toHaveBeenCalled(); expect(escalate).not.toHaveBeenCalled();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it('resolves the latest light rerun before ignoring its success', () => {
    expect(prototypeLoad.testCheckEvidence(page([row('test', { id: 1, conclusion: 'failure' }), ...lightRows()]), SHA)).toBeNull();
  });
  it.each([false, true])('monitors light-only CI through escalation and expiry (rerun=%s)', async rerun => {
    const root = mkdtempSync(join(tmpdir(), 'light-sweep-'));
    try {
      const at = '2026-11-18T12:00:00Z';
      const load = { type: 'prototype-load.urgent', trackingId: 'light-load', at, ref: 'lane/repair', sha: SHA, repo: 'https://example.com/o/r', clone: root,
        registration: { clone: root, ref: 'lane/repair-m1', sha: TREE } };
      const rows = [...(rerun ? [row('test', { id: 1, conclusion: 'failure' })] : []), ...lightRows()];
      const state = [], alerts = [], remove = vi.fn(() => ({ retired: true }));
      let time = at;
      const deps = { loads: () => [load], state: () => state, now: () => time, required: () => ['test'],
        containsOverlay: () => true, mergedOverlay: () => false,
        overlayState: () => ({ corrupt: false, overlays: [{ ref: load.registration.ref }] }),
        checks: () => ({ ...page(rows), workflows: { total_count: 1, workflow_runs: [{ check_suite_id: 7, head_sha: SHA, path: '.github/workflows/ci.yml' }] } }),
        remove, event: () => {}, settle: e => state.push(e), escalate: e => alerts.push(e) };
      expect(await urgentSweep({}, deps)).toMatchObject({ results: [{ status: 'pending' }] });
      expect(state.some(r => r.status === 'monitoring-green')).toBe(false);
      expect(alerts).toEqual([]); expect(remove).not.toHaveBeenCalled();
      time = '2026-11-18T18:01:00Z';
      expect(await urgentSweep({}, deps)).toMatchObject({ results: [{ status: 'pending' }] });
      expect(alerts).toContainEqual(expect.objectContaining({ evidence: ['urgent load has no CI verdict after 6h'] }));
      time = '2026-11-19T12:01:00Z';
      expect(await urgentSweep({}, deps)).toMatchObject({ results: [{ status: 'unloaded-pending-adoption' }] });
      expect(remove).toHaveBeenCalledTimes(1);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
