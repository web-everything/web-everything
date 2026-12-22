// @vitest-environment node
// Fixed-source integration test: production closures use imported build-time source copied into a temp fixture.
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as drain from '../merge-ai-prs.mjs';
import { applyHumanClearanceCarry, latestHumanClearance, humanClearanceSource, buildCarryRecordBody } from '../lib/human-clearance-carry.mjs';
import { humanClearanceLapse, normalizeDiffFingerprint, normalizeContributionFingerprint } from '../lib/review-escalation.mjs';
import { clearanceLedgerRows, withClearanceRepository, CLEARANCE_REPO as repo } from '../lib/__tests__/fixtures/clearance-ledger-rows.mjs';
import { run as runCarryCli } from '../conveyor/human-clearance-carry-cli.mjs';
import { completeCommentReadFixture } from './fixtures/complete-comment-read-fixture.mjs';
import { evaluatePrGates } from '../lib/merge-gate-ci.mjs';
import { hasReviewLabel, parseLatestHumanClearedSha, shouldReparkForTestTampering, REVIEW_LABELS } from '../lib/review-escalation.mjs';
import drainSource from '../merge-ai-prs.mjs?raw';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { enqueuePr } from '../lib/merge-queue-enqueue.mjs';

const H = 'a'.repeat(40), S = 'b'.repeat(40), M = 'c'.repeat(40), pr = 9;
const DIFF = 'diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new\n';
const FP = normalizeDiffFingerprint(DIFF), OTHER = 'd'.repeat(64);
const comment = (sha = H, diff = FP, id = 'IC_clearance') => ({ id, author: { login: 'chalbert' },
  createdAt: '2026-12-20T12:00:00Z', body: `<!-- reviewed-sha: ${sha} -->\n${diff ? `<!-- reviewed-diff: ${diff} -->\n` : ''}<!-- cleared-human: fixture human -->` });
const rows = (headSha = H, reviewedDiff = FP) => clearanceLedgerRows({ repo, pr, headSha, reviewedDiff });
const off = { value: false, source: 'fixture' };
afterEach(() => vi.restoreAllMocks());

function fixture(comments = [comment()], events = [], extra = {}) {
  const log = vi.fn(), exec = vi.fn(() => JSON.stringify({ headRefOid: H, headRefName: 'lane/fixture', comments }));
  const readLedgerEvents = vi.fn(() => events), readComments = vi.fn(() => comments);
  const readOptions = { pr, repo, cwd: 'fixture-unused', exec, readComments, readLedgerEvents, log,
    files: ['README.md'], filesComplete: true, listedHeadSha: H, workflowEditSetting: 'off',
    carry: { setting: off, equivalence: 'strict', netPatchSetting: off, numberingSetting: off, log }, ...extra };
  return { exec, log, readLedgerEvents, readOptions,
    gate: (inputs = {}) => drain.decideDrainReviewGate({ labels: ['review:accepted'], permissionChange: true, ...inputs }, readOptions),
    waiver: () => drain.decideWaiverClearanceLapse({ ...readOptions, expectedHeadSha: H }) };
}

describe('clear-human proof in the drain', () => {
  it('CMT1 a trusted clear-human comment at the live head with no ledger rows does not clear the drain', () => {
    const f = fixture();
    expect(f.gate()).toMatchObject({ action: 'park', applyLabel: 'review:human', humanClearanceLapsed: true });
    expect(f.gate().reason).toContain(`no clear-human ledger rows for ${H.slice(0, 9)}`);
  });
  it('CMT1w the waiver path still requires the ledger', () => {
    expect(fixture().waiver()).toMatchObject({ action: 'park', humanRequired: true });
  });
  it('CMT2 rows for an older head cannot clear the live head', () => {
    expect(fixture([comment()], rows(S)).gate().action).toBe('park');
  });
  it.each([0, 1])('CMT3 half a ceremony refuses (row %s)', index => {
    expect(fixture([comment()], [rows()[index]]).gate().action).toBe('park');
  });
  it('CMT4 both ceremony rows preserve the existing decision', () => {
    const f = fixture([comment()], rows());
    expect(f.gate().action).toBe('merge');
    expect(f.waiver().action).toBe('merge');
  });
  it.each(['gate', 'waiver'])('CMT7 an unreadable ledger defers without any write: %s', path => {
    const f = fixture(undefined, null, { readLedgerEvents: () => { throw Error('fixture timeout'); } });
    expect(f[path]()).toMatchObject({ action: 'defer', applyLabel: null });
    expect(f[path]().reason).toContain('human clearance unproven (verdict ledger:');
    expect(f.exec.mock.calls.every(([, args]) => args[1] === 'view')).toBe(true);
  });
  it.each(['workflow', 'permission', 'deviation'])('CMT10 clearance proof survives the %s waiver', kind => {
    const f = fixture(undefined, [], kind === 'workflow' ? {
      files: ['.github/workflows/ci.yml'], workflowEditSetting: 'on', workflowOnly: true,
    } : {});
    expect(f.gate({ permissionChange: kind === 'permission', deviation: kind === 'deviation' }).action).toBe('park');
    expect(f.waiver().action).toBe('park');
  });
  it('CMT14 a forged newer clearance cannot borrow the older proof', () => {
    expect(fixture([comment(S), comment(H, FP, 'IC_forged')], rows(S)).gate().action).toBe('park');
  });
  it('CMT15 later plain acceptance never falls back to an older proven clearance', () => {
    const plain = { ...comment(), body: `<!-- reviewed-sha: ${H} -->\n<!-- reviewed-diff: ${FP} -->` };
    expect(fixture([comment(S), comment(H, FP, 'IC_forged'), plain], rows(S)).gate().action).toBe('park');
    expect(fixture([comment(H), comment(S, FP, 'IC_second')], [...rows(), ...rows(S)]).gate().action).toBe('park');
  });
  it('CMT17 no clearance never reads the ledger', () => {
    const f = fixture([], [], { readLedgerEvents: () => { throw Error('must not read'); } });
    expect(f.gate({ labels: [], permissionChange: false }).action).toBe('merge');
    expect(f.waiver().action).toBe('merge');
  });
  it.each(['operator', null])('CMT18 logs declared identity without making channel %s authoritative', channel => {
    const events = clearanceLedgerRows({ repo, pr, headSha: H, reviewedDiff: FP, channel });
    const f = fixture([comment()], events);
    expect(f.gate().action).toBe('merge');
    const text = f.log.mock.calls.flat().join('');
    expect(text).toContain('proven'); expect(text).toContain(H.slice(0, 9));
    expect(text).toContain('fixture human'); expect(text).toContain(channel || 'unavailable');
  });
  it('CMT24 readDrainAcceptance binds the source id, head and diff to the cited comment', () => {
    const f = fixture([comment(S), comment(S, OTHER, 'IC_forged')]);
    expect(drain.readDrainAcceptance(f.readOptions).humanClearanceSource).toEqual({ id: 'IC_forged', sha: S, diff: OTHER });
    expect(drain.readDrainAcceptance(f.readOptions).humanClearanceBaseSha).toBe(S);
  });
});

function carryFixture(comments = [comment(S)], events = rows(S), overrides = {}) {
  const humanClearance = latestHumanClearance(comments);
  const source = humanClearanceSource(comments);
  const exec = vi.fn((file, args) => {
    if (file === 'gh' && args[1] === 'comment') return '';
    if (file === 'git' && args[0] === 'rev-parse') return 'f'.repeat(40);
    throw Error(`unexpected fixture command ${file} ${args[0]}`);
  });
  const evidence = { humanClearance, humanClearanceSource: source, headSha: H, headDiffSha: H, headDiff: DIFF };
  const options = { evidence, pr, repo, cwd: 'fixture-unused', exec, readLedgerEvents: () => events,
    setting: { value: true, source: 'fixture' }, mechanicalCarry: { value: 'trust-drain-record', source: 'fixture' },
    equivalence: 'strict', netPatchSetting: off, numberingSetting: off, proveNumbering: () => ({ ok: false }),
    readLiveEvidence: () => ({ headSha: H, comments, reviews: [] }), log: vi.fn(), ...overrides };
  return { options, exec, posted: () => exec.mock.calls.filter(([file]) => file === 'gh'), run: () => applyHumanClearanceCarry(options) };
}

describe('carry source ledger binding', () => {
  it('CMT16a the exact cited comment must hold the ledger diff', () => {
    const f = carryFixture([comment(S), comment(S, OTHER, 'IC_forged')]);
    f.options.evidence.headDiff = DIFF.replace('+new', '+forged');
    // Use an identical-diff path for the forged comment, leaving only its ledger binding in dispute.
    const diff = normalizeDiffFingerprint(f.options.evidence.headDiff);
    f.options.evidence.humanClearance.diff = diff;
    f.options.evidence.humanClearanceSource.diff = diff;
    expect(f.run()).toBeNull(); expect(f.posted()).toHaveLength(0);
  });
  it('CMT16b a proven source is posted and cited', () => {
    const f = carryFixture();
    expect(f.run()).toMatchObject({ carried: { recorded: true } });
    expect(f.posted()[0][1].at(-1)).toContain('<!-- cleared-from: IC_clearance -->');
  });
  it('CMT16c no source rows means no post', () => {
    const f = carryFixture(undefined, []);
    expect(f.run()).toBeNull(); expect(f.posted()).toHaveLength(0);
  });
  it.each([undefined, () => { throw Error('ledger unavailable'); }])('CMT16d missing or throwing readers defer', readLedgerEvents => {
    const f = carryFixture(undefined, undefined, { readLedgerEvents });
    expect(f.run()).toMatchObject({ action: 'defer', applyLabel: null }); expect(f.posted()).toHaveLength(0);
  });
  it('CMT16e an accepted row cannot lend its diff to a clear-human source', () => {
    const f = carryFixture();
    const event = { ...rows(S)[0], verdict: 'accepted', coverage: { ...rows(S)[0].coverage, reviewedDiff: OTHER } };
    f.options.evidence.humanClearanceSource.diff = OTHER;
    f.options.readLedgerEvents = () => [...rows(S), event];
    expect(f.run()).toBeNull(); expect(f.posted()).toHaveLength(0);
  });
  it('CMT16f an existing carrier still cites the original proven comment', () => {
    const original = comment(S);
    const carrier = { id: 'IC_carrier', author: { login: 'web-everything' }, body: buildCarryRecordBody({
      fromSha: S, toSha: M, fingerprint: FP, actor: 'fixture human', tier: 'strict', sourceId: original.id, headDiffText: DIFF,
    }) };
    const f = carryFixture([original, carrier]);
    f.options.evidence.humanClearanceSource = { id: original.id, sha: S, diff: FP };
    expect(f.run()).toMatchObject({ carried: { recorded: true } });
    expect(f.posted()[0][1].at(-1)).toContain('<!-- cleared-from: IC_clearance -->');
    expect(humanClearanceLapse([original, carrier], H).baseSha).toBe(S);
    const forgedDiff = DIFF.replace('+new', '+forged');
    const forged = carryFixture([original, carrier, comment(S, normalizeDiffFingerprint(forgedDiff), 'IC_forged')]);
    forged.options.evidence.headDiff = forgedDiff;
    expect(forged.run()).toBeNull(); expect(forged.posted()).toHaveLength(0);
  });
  it.each([null, FP])('CMT16g SHA-only numbering carry requires a null ledger diff (recorded %s)', recorded => {
    const f = carryFixture([comment(S, null)], rows(S, recorded));
    f.options.evidence.humanClearanceSource.diff = null;
    Object.assign(f.options, { numberingOnly: true, numberingSetting: { value: true, source: 'fixture' },
      proveNumbering: () => ({ ok: true, reason: 'exact numbering' }) });
    const result = f.run();
    if (recorded === null) expect(result).toMatchObject({ carried: { tier: 'numbering', recorded: true } });
    else expect(result).toBeNull();
    expect(f.posted()).toHaveLength(recorded === null ? 1 : 0);
  });
  it.each(['proven', 'unproven', 'forged'])('CMT24 numbering fallback passes the actual source (%s)', status => {
    const comments = [comment(S), ...(status === 'forged' ? [comment(S, OTHER, 'IC_forged')] : [])];
    const f = carryFixture(comments, status === 'unproven' ? [] : rows(S));
    const callback = drain.createTamperParkCarryCallback({ ...f.options, numberingSetting: { value: true, source: 'fixture' },
      proveNumbering: () => ({ ok: true, reason: 'exact numbering' }) });
    const result = drain.carryHumanClearanceOnIdenticalDiff({ setting: 'on', comments, reviews: [], humanClearedSha: S,
      headSha: H, pinnedHeadSha: H, netDiffText: { scored: true, rev: H, text: DIFF.replace('+new', '+numbered') },
      applyNumberingCarry: callback });
    expect(result.carried).toBe(status === 'proven'); expect(f.posted()).toHaveLength(status === 'proven' ? 1 : 0);
    if (status === 'proven') expect(f.posted()[0][1].at(-1)).toContain('<!-- cleared-from: IC_clearance -->');
  });
});

describe('other drain consumers', () => {
  it('CMT22 the merge-group evaluator keeps its existing comment rule', () => {
    const f = fixture();
    const acceptance = drain.readDrainAcceptance(f.readOptions);
    const { humanClearanceBaseSha: _base, humanClearanceSource: _source, ...legacy } = acceptance;
    const facts = { repo, pr: { number: pr, body: 'fixture change', baseRefName: 'main', headRefOid: H,
      labels: ['ready-to-merge', 'review:accepted'], commits: [] }, defaultBranch: 'main', pinnedHead: { sha: H },
      gatePaths: { files: ['.github/workflows/test.yml'] }, manifest: { live: null },
      netSignals: { scored: true, changedFiles: ['docs/a.md'], diffLines: 2, humanBasisFiles: ['docs/a.md'], cumulativeDiffLines: 2,
        netDiffText: { scored: true, text: DIFF, rev: H } } };
    const options = { carrySetting: { value: 'off', source: 'fixture' }, proveCarry: vi.fn(), write: vi.fn() };
    const before = evaluatePrGates({ ...facts, acceptance: legacy }, options);
    const after = evaluatePrGates({ ...facts, acceptance }, options);
    expect(after).toEqual(before);
    expect(after.results.find(gate => gate.id === 'review-acceptance').status).toBe('pass');
    expect(f.readLedgerEvents).not.toHaveBeenCalled();
  });
  it.each([['unproven', false], ['unreadable', true], ['missing', true], ['proven', false]])('CMT19 identical-diff rebind: %s', (status, retryable) => {
    const proveClearance = status === 'missing' ? undefined : vi.fn(() => ({ status, reason: 'fixture proof' }));
    const applyNumberingCarry = vi.fn();
    const result = drain.carryHumanClearanceOnIdenticalDiff({ setting: 'on', comments: [comment(S)], reviews: [],
      humanClearedSha: S, headSha: H, pinnedHeadSha: H, netDiffText: { scored: true, text: DIFF, rev: H }, proveClearance, applyNumberingCarry });
    expect(result).toMatchObject({ carried: status === 'proven', retryable });
    if (proveClearance) expect(proveClearance).toHaveBeenCalledWith({ headSha: S, sourceDiff: FP });
    expect(applyNumberingCarry).not.toHaveBeenCalled();
  });
  it.each([false, true])('CMT20 the sweep asks the licence only after ledger proof (%s)', proven => {
    const f = fixture([comment(S)], proven ? rows(S) : []);
    const license = vi.fn(() => ({ licensed: true, tier: 'numbering' }));
    const result = drain.licenseOnProvenClearance({ ...f.readOptions, headSha: H, proveHumanOnlyLicense: license });
    expect(result.licensed).toBe(proven); expect(license).toHaveBeenCalledTimes(proven ? 1 : 0);
  });
  it('CMT21 successor retention proves the original head and exact enqueue does not', () => {
    const f = fixture([comment(S)], rows(S));
    expect(drain.drainClearanceAtWrite({ ...f.readOptions, headSha: H, successor: true }).action).toBe('merge');
    expect(drain.drainClearanceAtWrite({ ...f.readOptions, headSha: H }).action).toBe('park');
  });
});

// Build-time source is copied into a throwaway tree; runtime reads and every closure dependency are injected.
function closureFixture(run) {
  const cwd = mkdtempSync(join(tmpdir(), 'clearance-write-'));
  try {
    const file = join(cwd, 'drain.mjs'); writeFileSync(file, drainSource);
    const source = readFileSync(file, 'utf8');
    const extract = (start, end, name, ports) => {
      const a = source.indexOf(start), b = source.indexOf(end, a);
      expect(a).toBeGreaterThan(0); expect(b).toBeGreaterThan(a);
      return new Function(...Object.keys(ports), `${source.slice(a, b)}\nreturn ${name};`)(...Object.values(ports));
    };
    run({ cwd, extract });
  } finally { rmSync(cwd, { recursive: true, force: true }); }
}

describe('fresh production closures', () => {
  it.each([false, true])('CMT23 tamper park reads clearance only with accepted label (%s)', accepted => closureFixture(({ extract }) => {
    const readGh = vi.fn(() => JSON.stringify({ headRefOid: H, comments: [comment()] }));
    const parse = vi.fn(parseLatestHumanClearedSha);
    const ports = { gaming: { tampered: true, evidenceIncomplete: false }, netDiffText: { scored: true },
      v: { num: pr, repo, prLabels: accepted ? ['review:accepted'] : [] }, hasReviewLabel, REVIEW_LABELS,
      repoFlag: () => [], readGh, parseLatestHumanClearedSha: parse, tamperHeadSha: null };
    const result = extract('      let humanClearedSha = null;', '      // R1105:', '({humanClearedSha, tamperHeadSha})', ports);
    expect(readGh).toHaveBeenCalledTimes(accepted ? 1 : 0); expect(parse).toHaveBeenCalledTimes(accepted ? 1 : 0);
    expect(result.humanClearedSha).toBe(accepted ? H : null);
    expect(shouldReparkForTestTampering({ tampered: true, netDiffScored: true,
      humanClearedSha: result.humanClearedSha, headSha: H })).toBe(!accepted);
  }));
  it.each(['unproven', 'unreadable', 'proven'])('CMT9 new comment before enqueue mutation: %s', status => closureFixture(({ cwd, extract }) => {
    const f = fixture([]);
    expect(f.gate({ labels: [], permissionChange: false }).action).toBe('merge');
    f.readOptions.readComments = () => [comment()];
    f.readOptions.readLedgerEvents = () => { if (status === 'unreadable') throw Error('ledger unavailable'); return status === 'proven' ? rows() : []; };
    let mutated = false, refresh;
    const exec = vi.fn((file, args) => {
      if (file === 'git' && args[0] === 'ls-remote') return `${S}\trefs/heads/main\n`;
      if (file === 'gh' && args[1] === 'view') return JSON.stringify({ id: 'PR_fixture', headRefOid: H, baseRefName: 'main' });
      if (file === 'gh' && args.some(a => a.includes('mutation'))) { mutated = true; return JSON.stringify({ data: { enqueuePullRequest: { mergeQueueEntry: { id: 'MQ_fixture' } } } }); }
      if (file === 'gh' && args.some(a => a.includes('isInMergeQueue'))) return JSON.stringify({ data: { repository: { pullRequest: { isInMergeQueue: mutated, headRefOid: H } } } });
      throw Error(`unexpected fixture call ${file} ${args[0]}`);
    });
    const proof = vi.fn(opts => drain.drainClearanceAtWrite({ ...f.readOptions, ...opts }));
    const ports = { assertCapability: () => null, localSlug: repo, DRY_RUN: false,
      process: { cwd: () => cwd, stderr: { write: vi.fn() } }, mqSameHeadRefreshStore: {},
      createMqSameHeadRefreshOptions: options => { refresh = options; return options; },
      mqSameHeadGuard: vi.fn(() => ({ hold: false })), drainClearanceAtWrite: proof,
      createMqLiveReader: () => exec,
      mergeStrategy: { enqueue: (c, headSha, options) => {
        const out = enqueuePr({ repo, num: pr, headSha, cwd, exec, ...options,
          preparedSurface: { headSha: H, base: 'main', baseSha: S, files: ['README.md'] } });
        return { enqueued: out.ok, cause: out.cause, reason: out.error, kind: out.reason };
      } },
    };
    const enqueue = extract('  function enqueueWithSameHeadGuard(', '  // xym8nt4 — post-approval', 'enqueueWithSameHeadGuard', ports);
    const out = enqueue({ repo, num: pr }, H, {}, () => false);
    expect(mutated).toBe(status === 'proven'); expect(out.enqueued).toBe(status === 'proven');
    if (status !== 'proven') {
      expect(out).toMatchObject({ cause: 'unknown', kind: 'mq-same-head-failed' });
      expect(out.reason).not.toMatch(/same-head|failed_checks|^mq-same-head-failed:/);
      expect(refresh.enqueueAllowed()).toBe(false);
    }
    expect(proof).toHaveBeenCalledWith({ pr, repo, headSha: H });
  }));
  it.each(['unproven', 'unreadable', 'proven'])('CMT21 retention with a numbered successor: %s', status => closureFixture(({ cwd, extract }) => {
    const f = fixture([comment(S)], status === 'proven' ? rows(S) : []);
    if (status === 'unreadable') f.readOptions.readLedgerEvents = () => { throw Error('fixture ledger unavailable'); };
    const proof = vi.fn(opts => drain.drainClearanceAtWrite({ ...f.readOptions, ...opts }));
    const ports = { mergeStrategy: { queueOwnsFreshness: () => true }, approvedHeadSetting: { value: 'on', source: 'settings' },
      isLocalRepo: () => true, siblingCloneDir: () => cwd, localSlug: repo, AS_JSON: true,
      process: { cwd: () => cwd, stderr: { write: vi.fn() } }, readGh: vi.fn(), execFileSync: vi.fn(),
      readApprovedHumanSurfaceHold: () => ({ hold: true, reason: 'numbering-only successor' }),
      drainClearanceAtWrite: proof, repoTag: () => '', createMqLiveReader: x => x };
    const hold = extract('  const approvedHeadHold = ', '  const prestageSetting = ', 'approvedHeadHold', ports);
    expect(hold({ num: pr, repo }, H)).toBe(status !== 'unproven');
    const onUnreadable = vi.fn();
    expect(hold({ num: pr, repo }, H, { strict: true, onUnreadable })).toBe(status !== 'unproven');
    expect(onUnreadable).toHaveBeenCalledTimes(status === 'unreadable' ? 1 : 0);
    expect(proof).toHaveBeenCalledWith({ pr, repo, headSha: H, successor: true });
  }));
});

describe('local repository carry paths', () => {
  it.each([true, false])('CMT24 the carry tool uses the real evidence reader (ledger proof %s)', proven => withClearanceRepository(r => {
    r.write('x', 'old\n'); const base = r.commit('base'); r.git('update-ref', 'refs/remotes/origin/main', base);
    r.git('switch', '-qc', 'lane/fixture'); r.write('x', 'new\n'); const cleared = r.commit('reviewed');
    const diff = r.git('diff', `${base}...${cleared}`), fingerprint = normalizeDiffFingerprint(diff);
    const head = r.commit('empty recovery'); const comments = [comment(cleared, fingerprint)];
    const exec = vi.fn((file, args, options) => {
      if (file === 'git') return args.includes('fetch') ? '' : r.exec(file, args, options);
      if (file !== 'gh') throw Error('unexpected fixture process');
      if (args[1] === 'view') return JSON.stringify({ headRefOid: head, headRefName: 'lane/fixture', comments, reviews: [], labels: [] });
      if (args[1] === 'comment') return '';
      if (args.some(arg => arg.endsWith(`/pulls/${pr}/reviews`))) return '';
      const response = completeCommentReadFixture([{ number: pr, comments }], args);
      if (response === undefined) throw Error(`unexpected fixture gh read ${args[0]}`);
      return typeof response === 'string' ? response : JSON.stringify(response);
    });
    const write = vi.fn();
    const status = runCarryCli({ pr, repo, cwd: r.cwd, exec, write, log: vi.fn(),
      readLedgerEvents: () => proven ? clearanceLedgerRows({ repo, pr, headSha: cleared, reviewedDiff: fingerprint }) : [],
      carryOptions: { setting: { value: true, source: 'fixture' }, mechanicalCarry: { value: 'trust-drain-record', source: 'fixture' },
        equivalence: 'strict', netPatchSetting: off, numberingSetting: off },
    });
    expect(status, JSON.stringify(write.mock.calls)).toBe(0);
    const posts = exec.mock.calls.filter(([file, args]) => file === 'gh' && args[1] === 'comment');
    expect(posts).toHaveLength(proven ? 1 : 0);
    if (proven) {
      expect(posts[0][1].at(-1)).toContain('<!-- cleared-from: IC_clearance -->');
      expect(JSON.parse(write.mock.calls[0][0]).carried).toMatchObject({ fromSha: cleared, toSha: head });
    } else expect(JSON.parse(write.mock.calls[0][0]).carried).toBeNull();
  }));
  it.each([false, true])('CMT25 forged contribution marker still requires exact git replay (different change %s)', different => withClearanceRepository(r => {
    r.write('x', 'before\nold\nafter\n'); r.commit('base');
    r.git('switch', '-qc', 'reviewed'); r.write('x', 'before\nreviewed\nafter\n'); const cleared = r.commit('reviewed change');
    r.git('switch', '-q', 'main'); r.write('x', 'upstream\nbefore\nold\nafter\n'); const main = r.commit('upstream context');
    r.git('update-ref', 'refs/remotes/origin/main', main); r.git('switch', '-qc', 'live');
    r.write('x', `upstream\nbefore\n${different ? 'unreviewed' : 'reviewed'}\nafter\n`); const head = r.commit('rebased change');
    const oldDiff = r.git('diff', `${main}...${cleared}`), liveDiff = r.git('diff', `${main}...${head}`);
    const fingerprint = normalizeDiffFingerprint(oldDiff);
    const original = comment(cleared, fingerprint);
    original.body += `\n<!-- reviewed-contribution: ${normalizeContributionFingerprint(liveDiff)} -->`;
    const posts = [], exec = (file, args, options) => {
      if (file === 'git') return args[0] === 'fetch' ? '' : r.exec(file, args, options);
      if (file === 'gh' && args[1] === 'comment') { posts.push(args); return ''; }
      throw Error('unexpected fixture process');
    };
    const result = applyHumanClearanceCarry({ pr, repo, cwd: r.cwd, exec,
      evidence: { humanClearance: latestHumanClearance([original]), humanClearanceSource: { id: original.id, sha: cleared, diff: fingerprint },
        headSha: head, headDiffSha: head, headDiff: liveDiff },
      readLedgerEvents: () => clearanceLedgerRows({ repo, pr, headSha: cleared, reviewedDiff: fingerprint }),
      setting: { value: true, source: 'fixture' }, mechanicalCarry: { value: 'trust-drain-record', source: 'fixture' },
      equivalence: 'contribution', netPatchSetting: off, numberingSetting: off, proveNumbering: () => ({ ok: false }), log: vi.fn(),
      readLiveEvidence: () => ({ headSha: head, comments: [original], reviews: [] }),
    });
    if (different) expect(result).toBeNull(); else expect(result).toMatchObject({ carried: { recorded: true, tier: 'contribution' } });
    expect(posts).toHaveLength(different ? 0 : 1);
  }));
});
