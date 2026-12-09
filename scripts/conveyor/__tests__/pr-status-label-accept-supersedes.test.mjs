/** @repo-scanning-test scope=files — source is imported as data into a temporary fixture. */
/**
 * r9 measured baseline: origin/main 21db2a7d61's pr-status-label.mjs from git show,
 * loaded by a scratch test/module mock under task TMPDIR; 63 matrix rows + P2 IO.
 * A: 17 red-before / green-after (P1-P5 default, six producer outputs, P2,
 *    N6 equal/missing/invalid blocker-before, three untrusted-appended positives).
 * B: 10 red-before / green-after new fail-closed (plain F3/F3b, shaped F3b,
 *    N2d plain/shaped, N2e first half, four canonical changes ordering variants,
 *    current-head hold + later old-head hold + ACC with no planner row).
 * C: 37 green-before / green-after (all other matrix rows).
 * Moves from the proposed classes: F4 x3, N6 inversions x2, current-head hold,
 * stood-down row, needs-human and cap-exhausted move B -> C; F3 replay is C.
 * N2d plain/shaped are B; N2d replay is C. P5 advisory write-up, N2e's final
 * accept and old-head-only hold with lapse on are C. N6 blocker-before positives
 * and untrusted-appended positives are A. Structural/pin/parity checks are
 * separate from these 64 derive/IO outcomes; missing helper exports never decide
 * a matrix result. Baseline: 27 red, 37 green; final: all 64 green.
 */
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { scanRoot, scopedScanFiles, REPO_SCAN_TESTS, selectScanTests } from '../../lib/repo-scan-tests.mjs';
import source from '../pr-status-label.mjs?raw';
import * as land from '../../pr-land.mjs';
import * as status from '../pr-status-label.mjs';
import * as producer from '../../review-set-label.mjs';
import * as churn from '../review-churn.mjs';
import * as escalation from '../../lib/review-escalation.mjs';
import * as tagger from '../review-status-tag.mjs';
import * as stands from '../stand-down.mjs';
import * as answers from '../stand-down-answer-core.mjs';
import * as mechanical from '../mechanical-round-cap.mjs';
import { isAdvisoryMechanismStandDownSuperseded } from '../advisory-fix-mark.mjs';
import { buildCarryRecordBody } from '../../lib/human-clearance-carry.mjs';
import { buildNumberingRestampBody } from '../../lib/numbering-carry.mjs';

// Establish every IO port before the static import graph evaluates, just as the existing callers load it.
const io = await vi.hoisted(async () => {
  const fs = await vi.importActual('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const root = fs.mkdtempSync(join(tmpdir(), 'pr-status-accept-'));
  const originalArgv = process.argv;
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  process.argv = ['node', join(root, 'fixture-runner.mjs')];
  vi.stubEnv('PATH', join(root, 'bin'));
  vi.stubEnv('WE_AUTOMATION_LOGINS', 'web-everything');
  vi.stubEnv('WE_OPERATOR_LOGINS', 'fixture-operator');
  return { root, data: {}, fs, originalArgv, unexpected: [], processes: [], writes: [] };
});
// All production file reads are either fixture reads or injected immutable module data.
// No runtime reader can reach the checkout, the host settings, or another lane.
vi.mock('node:fs', async original => {
  const fs = await original();
  io.data = {
    'review-policy.contract.json': JSON.stringify((await vi.importActual('../../lib/review-policy.contract.json')).default),
    'dispatch-routing-policy.json': JSON.stringify((await vi.importActual('../../lib/dispatch-routing-policy.json')).default),
    'card-batch-policy.json': JSON.stringify((await vi.importActual('../../lib/card-batch-policy.json')).default),
    'swept-repos.json': JSON.stringify((await vi.importActual('../../lib/swept-repos.json')).default),
    'provider-capacity.json': JSON.stringify((await vi.importActual('../../settings/provider-capacity.json')).default),
    'worker-result.v1.json': JSON.stringify((await vi.importActual('../../../schemas/worker-result.v1.json')).default),
  };
  const DECLARED_EMPTY_JSON = ['scripts/dispatch-settings.json', 'scripts/lib/delivery-platform-preferences.json',
    'scripts/lib/delivery-priority-settings.json', 'scripts/settings/fix-executor.json', 'scripts/settings/fix.json',
    'scripts/settings/red-team.json', 'scripts/settings/stand-down.json', 'scripts/verify-settings.json',
    'scripts/conveyor/ci-heal-verdict-settings.json'];
  const nameOf = path => path instanceof URL ? fileURLToPath(path) : String(path);
  const inFixture = path => io.root && nameOf(path).startsWith(`${io.root}/`);
  const refuse = path => {
    io.unexpected.push(nameOf(path));
    throw new Error(`undeclared fixture IO: ${nameOf(path)}`);
  };
  const guarded = { ...fs,
    readFileSync(path, ...args) {
      const name = nameOf(path);
      if (inFixture(path)) return fs.readFileSync(path, ...args);
      const immutable = io.data[name.split('/').at(-1)];
      if (immutable !== undefined) return immutable;
      if (['gate-config.mjs', 'merge-queue-affected.mjs', 'test-selection.mjs', 'review-escalation.mjs',
        'dispatch-thresholds.mjs', 'settings-files.mjs', 'seat-assessment.mjs'].includes(name.split('/').at(-1))) {
        return 'fixture source bytes for unrelated policy digests';
      }
      // Declared empty configuration: only these exact repo settings files, never a host read.
      if (DECLARED_EMPTY_JSON.some(suffix => name.endsWith(`/${suffix}`))) return '{}';
      return refuse(path); // Every other read (JSON included) is recorded in io.unexpected.
    },
    existsSync: path => inFixture(path) ? fs.existsSync(path) : false,
    realpathSync: path => inFixture(path) ? fs.realpathSync(path) : nameOf(path),
  };
  guarded.realpathSync.native = guarded.realpathSync;
  for (const method of ['writeFileSync', 'appendFileSync', 'mkdirSync', 'renameSync', 'unlinkSync', 'rmSync']) {
    guarded[method] = (path, ...args) => {
      io.writes.push(method);
      if (!inFixture(path)) return refuse(path);
      return fs[method](path, ...args);
    };
  }
  for (const method of ['readdirSync', 'statSync', 'lstatSync', 'openSync', 'opendirSync', 'readlinkSync']) {
    guarded[method] = (path, ...args) => inFixture(path) ? fs[method](path, ...args) : refuse(path);
  }
  // The settings layer loader lists the settings directory at import; an empty listing is the
  // explicit empty configuration (never a host read), like the empty-JSON rule in readFileSync.
  const listDir = guarded.readdirSync;
  guarded.readdirSync = (path, ...args) => nameOf(path).endsWith('/scripts/settings') ? [] : listDir(path, ...args);
  return { ...guarded, default: guarded };
});
vi.mock('node:os', async original => {
  const os = await original();
  const guarded = { ...os, homedir: () => `${io.root}/home`,
    userInfo: () => ({ uid: 1000, gid: 1000, username: 'fixture', homedir: `${io.root}/home`, shell: null }) };
  return { ...guarded, default: guarded };
});
vi.mock('node:child_process', async original => {
  const cp = await original();
  const guarded = { ...cp };
  for (const method of ['exec', 'execSync', 'execFile', 'execFileSync', 'spawn', 'spawnSync']) {
    guarded[method] = (...args) => {
      io.processes.push([method, args]);
      throw new Error('fixture forbids external processes');
    };
  }
  return { ...guarded, default: guarded };
});
vi.mock('../round-judge-shadow.mjs', () => ({ observeRoundCap: vi.fn() }));
// pr-stack defers this host reader at import time. Keep the IO port out of the parity import graph.
vi.mock('../fix-dispatch-claim.mjs', () => {
  const methods = ['listFixDispatchClaims', 'fixDispatchClaimRoot', 'transcriptActivityMs', 'resolveIdleClaimRelease',
    'readPrHead', 'recordIdleRelease', 'fixDispatchClaimOwner', 'runnerVerdict', 'runnerLiveness', 'readLiveFixRunner',
    'acquireFixDispatchClaim', 'stampBorrowedRunnerPid', 'releaseSessionFixDispatchClaims', 'releaseFixDispatchClaim',
    'isClaimSessionLive', 'refreshLiveFixDispatchClaims'];
  return { ...Object.fromEntries(methods.map(name => [name, () => { throw Error(`unexpected claim IO: ${name}`); }])),
    STALE_GONE_GRACE_MS: 1800000, MAX_IDLE_CLAIM_OBSERVATION_GAP_MS: 1200000 };
});
// Parity imports the real pr-land helper; its unrelated drain actions remain unavailable.
vi.mock('../../merge-ai-prs.mjs', () => ({
  computeNetDiffSignals: () => { throw Error('unexpected drain computation'); },
  recordParkVerdict: () => { throw Error('unexpected drain write'); },
}));
vi.mock('../../lane-drain.mjs', () => ({
  numberPendingHashes: () => { throw Error('unexpected lane mutation'); },
  isPostLandTreeDirty: () => { throw Error('unexpected lane read'); },
}));
vi.mock('../../readiness/heavy-admission.mjs', () => {
  const methods = ['admittedArgv', 'resolveCeilingMs', 'admissionLockRoot', 'readStandardMinutes',
    'resolveLiveQueueBaseline', 'loadMemoryPressureSettings', 'admissionBypassReason', 'poolRootOf',
    'loadAdmissionPolicy', 'decideRemote', 'resolveRemoteClient', 'acquireSlotBlocking', 'releaseOwnedSlot',
    'resolveCap', 'admissionStatus', 'canonicalPath', 'slotPath', 'resolveSlotSpan', 'tryAcquireSlot',
    'resolveFastSlots'];
  return { ...Object.fromEntries(methods.map(name => [name, () => { throw Error(`unexpected admission IO: ${name}`); }])),
    DEFAULT_ADMISSION_CEILING_MS: 120000, MAX_RUN_WAIT_MS: 86400000, ADMISSION_LEASE_MINUTES: 60,
    ADMISSION_HELD_ENV: 'WE_HEAVY_ADMISSION_HELD', HOLD_SESSION_ENV: 'WE_HEAVY_HOLD_SESSION',
    HOLD_DISPATCH_KIND_ENV: 'WE_HEAVY_HOLD_KIND', HOLD_RUN_ID_ENV: 'WE_HEAVY_HOLD_RUN',
  };
});

const H = 'a'.repeat(40), OTHER = 'b'.repeat(40);
const BOT = { login: 'web-everything' };
const LABELS = ['review:accepted', 'ready-to-merge', 'red-team:clear', 'review-round:7', 'status:sent-back-review'];
const at = hour => `2026-12-07T${String(hour).padStart(2, '0')}:00:00Z`;
const comment = (body, hour = 9) => ({ author: BOT, createdAt: at(hour), body });
const fs = io.fs;
const clocked = fn => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-07T12:00:00Z'));
  try { return fn(); } finally { clock.mockRestore(); }
};
const adv = (outcome, head = H, hour = 8) => comment(`**Verdict:** ${outcome}\n**Advisory outcome:** ${outcome}\nNet basis: \`${'0'.repeat(40)}..${head}\``, hour);
const acc = (head = H, hour = 9) => comment(`✅ review — accepted\n${escalation.buildReviewedShaMarker(head)}`, hour);
const changes = head => comment(`${producer.CHANGES_VERDICT_PREFIX}\nStill blocked.${head ? `\nNet basis: \`${'0'.repeat(40)}..${head}\`` : ''}`, 10);
const shapedAccept = () => ({ ...acc(), body: `${acc().body}\n${adv('accept').body}` });
const replay = () => [adv('changes'), acc()];
const snapshot = (comments = replay(), over = {}) => ({
  rowsComplete: true, rowsHead: H, number: 7526, headRefOid: H, baseRefName: 'main',
  labels: LABELS, comments,
  statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' }], ...over,
});
const derive = (comments = replay(), over = {}, options = {}) => clocked(() => status.derivePrStatusLabel({
  humanAt: 99, requiredChecks: ['test'], pr: snapshot(comments, over), ...options,
}));
// Baseline has no helper export: behavioural assertions, rather than a missing import, go red.
const state = (comments = replay(), labels = LABELS, head = H) => clocked(() => status.headVerdictState?.({ comments, labels, head }) ?? 'none');

describe('a trusted accept supersedes an earlier head advisory', () => {
  afterEach(() => {
    expect(io.unexpected).toEqual([]);
    expect(io.processes).toEqual([]);
  });
  afterAll(() => {
    vi.restoreAllMocks(); vi.unstubAllEnvs();
    process.argv = io.originalArgv;
    fs.rmSync(io.root, { recursive: true, force: true });
  });

  it('import smoke: status and canonical readers load without CLI side effects', async () => {
    expect(io.writes).toEqual([]);
    const [loaded, readers, canonical] = await Promise.all([
      import('../pr-status-label.mjs'), import('../mechanical-round-cap.mjs'), import('../review-churn.mjs'),
    ]);
    expect(loaded.derivePrStatusLabel).toBe(status.derivePrStatusLabel);
    expect(readers.isReviewVerdictComment).toBeTypeOf('function');
    expect(readers.verdictKind).toBeTypeOf('function');
    expect(canonical.reviewedHeadVerdicts).toBeTypeOf('function');
    expect(io.processes).toEqual([]);
    expect(io.writes).toEqual([]);
  }, 5000);

  it('#7526 replay: a later trusted accept at the head clears the stale changes advisory', () => {
    expect(derive()).toBe('ready-to-merge');
    expect(state()).toBe('accept');
  });
  it('P2: the tagger replaces the stale label and signals only status:ready-to-merge', () => {
    const provider = { ensureLabel: vi.fn(), setLabels: vi.fn(), readLabels: vi.fn(), readPrState: vi.fn() };
    const signalFix = vi.fn();
    const result = clocked(() => tagger.tagReviewStatus({ pr: 7526, repo: 'we', provider, signalFix,
      currentLabels: LABELS, prState: snapshot(), agents: [], planRows: [], requiredChecks: ['test'],
      prStatusSettings: {}, readFixClaim: () => null, excuseMergeGate: pr => pr,
      readRequiredChecks: () => { throw Error('unexpected requirements read'); },
      loadStatusSettings: () => { throw Error('unexpected settings read'); },
    }));
    expect(result.prStatus).toBe('status:ready-to-merge');
    expect(provider.setLabels.mock.calls).toEqual([['we', 7526, {
      add: 'status:ready-to-merge', remove: ['status:sent-back-review'],
    }]]);
    expect(signalFix.mock.calls).toEqual([[{ repo: 'we', pr: 7526, label: 'status:ready-to-merge' }]]);
    expect(provider.readPrState).not.toHaveBeenCalled();
    expect(provider.readLabels).not.toHaveBeenCalled();
  });
  it('P3: an exact-head accept supersedes an inconclusive advisory', () => {
    expect(derive([adv('inconclusive'), acc()])).toBe('ready-to-merge');
  });
  it('P4: an honoured accept still waits for red-team:pending', () => {
    expect(derive(replay(), { labels: [...LABELS, 'red-team:pending'] })).toBe('red-team');
  });
  it('P5: the real default acceptance producer has no advisory lines and clears the stale advisory', () => {
    const body = producer.buildVerdictComment({ to: 'accepted', actor: 'fixture-reviewer', headSha: H });
    expect(derive([adv('changes'), comment(body)])).toBe('ready-to-merge');
    expect(body.split('\n')[0]).toBe('✅ review — accepted');
    expect(body).not.toMatch(/\*\*Verdict:\*\*|Net basis:/);
  });
  it('P5: an advisory-shaped caller write-up retains its already-ready behaviour', () => {
    const body = producer.buildVerdictComment({ to: 'accepted', actor: 'fixture-reviewer', headSha: H, body: adv('accept').body });
    expect(derive([adv('changes'), comment(body)])).toBe('ready-to-merge');
  });

  it.each([false, true])('N1: a later same-head send-back blocks (with earlier advisory: %s)', earlier => {
    expect(derive([...(earlier ? [adv('changes')] : []), acc(), adv('changes', H, 10)])).toBe('sent-back-review');
  });
  it.each([
    ['F1 indented acceptance', () => comment(`    ✅ review — accepted\n    ${escalation.buildReviewedShaMarker(H)}`)],
    ['F1 prose without a marker', () => comment('✅ review — accepted? No, still blocked')],
    ['F2 fenced marker', () => comment(`✅ review — accepted\n\`\`\`md\n${escalation.buildReviewedShaMarker(H)}\n\`\`\``)],
    ['F2 inline marker', () => comment(`✅ review — accepted\n\`${escalation.buildReviewedShaMarker(H)}\``)],
    ['F2 separate quoted marker', () => comment(`✅ review — accepted\n\nNo stamp of its own.\n\n\`\`\`\n${escalation.buildReviewedShaMarker(H)}\n\`\`\``)],
    ['F2 whole-comment blockquote', () => comment(acc().body.split('\n').map(line => `> ${line}`).join('\n'))],
    ['F4 marker without acceptance statement', () => comment(escalation.buildReviewedShaMarker(H))],
    ['F4 leading space', () => comment(` ${acc().body}`)],
    ['F4 leading newline', () => comment(`\n${acc().body}`)],
  ])('%s never clears the changes advisory', (_name, fixture) => {
    expect(derive([adv('changes'), fixture()])).toBe('sent-back-review');
    expect(state([adv('changes'), fixture()])).not.toBe('accept');
  });
  it.each(['plain', 'replay', 'advisory-shaped'])('F3/F3b: later changes without advisory fields blocks %s acceptance', shape => {
    const comments = shape === 'advisory-shaped' ? [adv('changes'), shapedAccept()]
      : shape === 'replay' ? replay() : [acc()];
    expect(derive([...comments, changes()])).toBe('sent-back-review');
  });
  it.each(['replay', 'no-advisory', 'advisory-shaped'])('N2d: raw/structured marker disagreement blocks %s', shape => {
    const base = shape === 'replay' ? replay() : shape === 'advisory-shaped' ? [shapedAccept()] : [acc()];
    const comments = [...base, comment(`\`\`\`\n${escalation.buildReviewedShaMarker(OTHER)}\n\`\`\``, 10)];
    expect(churn.reviewedHeadVerdicts(comments).at(-1)).toEqual({ head: H, accept: true });
    expect(escalation.parseReviewedSha(comments)).toBe(OTHER);
    expect(state(comments)).not.toBe('accept');
    expect(derive(comments)).toBe('sent-back-review');
  });
  it('N2e: other-head changes blocks until another exact-head accept arrives', () => {
    expect(derive([acc(), changes(OTHER)])).toBe('sent-back-review');
    expect(derive([acc(), changes(OTHER), acc(H, 11)])).toBe('ready-to-merge');
  });
  it.each([
    ['N2 other head', () => [adv('changes'), acc(OTHER)]],
    ['N2b newer other-head marker', () => [...replay(), acc(OTHER, 10)]],
    ['N2c prefix marker', () => [adv('changes'), acc(H.slice(0, 12))]],
    ['N3 stranger', () => [adv('changes'), { ...acc(), author: { login: 'stranger' } }]],
    ['N4 absent author', () => [adv('changes'), { body: acc().body, createdAt: at(9) }]],
    ['missing marker', () => [adv('changes'), comment('✅ review — accepted')]],
    ['N9 both shapes', () => [comment(`${acc().body}\n${adv('changes').body}`)]],
  ])('%s retains sent-back-review', (_name, fixture) => {
    expect(derive(fixture())).toBe('sent-back-review');
    expect(state(fixture())).not.toBe('accept');
  });
  it('N5: an accept without review:accepted cannot clear an advisory', () => {
    const labels = LABELS.filter(label => label !== 'review:accepted');
    expect(derive(replay(), { labels })).toBe('sent-back-review');
    expect(state(replay(), labels)).not.toBe('accept');
  });
  it('N6: a finite newer blocking timestamp wins even when its index is earlier', () => {
    expect(derive([adv('changes', H, 10), acc(H, 9)])).toBe('sent-back-review');
  });
  it.each(['equal', 'missing', 'invalid'])('N6: %s timestamps use thread order', mode => {
    const stamp = c => mode === 'equal' ? { ...c, createdAt: at(9) }
      : { ...c, createdAt: mode === 'missing' ? undefined : 'invalid' };
    expect(derive([adv('changes'), acc()].map(stamp))).toBe('ready-to-merge');
    expect(derive([acc(), adv('changes')].map(stamp))).toBe('sent-back-review');
  });
  it('N6: a later blocking index wins despite its older timestamp', () => {
    expect(derive([acc(H, 10), adv('changes', H, 9)])).toBe('sent-back-review');
  });
  it.each([['review:changes', 'sent-back-review'], ['red-team:blocked', 'sent-back-red-team']])('N7: %s wins over acceptance', (label, expected) => {
    expect(derive(replay(), { labels: [...LABELS, label] })).toBe(expected);
  });
  it.each([['', 'ready-to-merge'], ['not-hex', 'ready-to-merge'], [H.slice(0, 12), 'sent-back-review']])('N8: malformed head %s cannot enable the helper; existing derivation is retained', (head, expected) => {
    expect(state(replay(), LABELS, head)).not.toBe('accept');
    expect(derive(replay(), { headRefOid: head })).toBe(expected);
  });
  it('the helper normalizes full uppercase hex without permitting whitespace or nonhex input', () => {
    expect(state(replay(), LABELS, H.toUpperCase())).toBe('accept');
    expect(state(replay(), LABELS, ` ${H}`)).not.toBe('accept');
    expect(state(replay(), LABELS, 'g'.repeat(40))).not.toBe('accept');
  });
  it('missing, malformed, empty or entirely untrusted comment evidence never grants a clearing', () => {
    for (const comments of [undefined, null, {}, [], [null], [{ body: acc().body, author: { login: 'stranger' } }]]) {
      expect(status.headVerdictState?.({ comments, labels: LABELS, head: H }) ?? 'none').not.toBe('accept');
    }
  });
  it.each(['changes', 'accept', 'quoted-other-head'])('appending untrusted %s after a trusted accept changes nothing', kind => {
    const c = kind === 'changes' ? changes() : kind === 'accept' ? acc(OTHER)
      : comment(`\`\`\`\n${escalation.buildReviewedShaMarker(OTHER)}\n\`\`\``);
    const comments = [...replay(), { ...c, author: { login: 'stranger' } }];
    expect(derive(comments)).toBe('ready-to-merge');
    expect(state(comments)).toBe('accept');
  });

  const stand = () => ({ id: 'stand', ...comment(stands.buildStandDownComment({ reason: 'needs-judgment', detail: 'Rule please', head: H }), 10) });
  it('round 2: an unresolved stand-down after replay still yields stood-down', () => {
    expect(derive([...replay(), stand()])).toBe('stood-down');
  });
  it('round 2: a stood-down planner row still holds accepted replay', () => {
    expect(derive(replay(), {}, { rows: [{ kind: 'stood-down' }] })).toBe('stood-down');
  });
  it('a resolved stand-down permits the exact-head accept to clear the stale advisory', () => {
    const reply = comment(answers.buildOperatorAnswer({ standDownId: 'stand', actor: 'fixture-operator', channel: 'chat', reason: 'Proceed' }), 11);
    expect(derive([...replay(), stand(), reply])).toBe('ready-to-merge');
  });
  it('round 2: needs-human still yields escalated', () => {
    expect(derive(replay(), {}, { reviewStatus: { role: 'review', state: 'needs-human' } })).toBe('escalated');
  });
  it('round 2: cap-exhausted still yields escalated', () => {
    expect(derive(replay(), {}, { rows: [{ kind: 'cap-exhausted', takeover: 'takeover-budget-spent' }] })).toBe('escalated');
  });
  it.each([
    ['red-team pending', () => ({ labels: [...LABELS, 'red-team:pending'] }), 'red-team'],
    ['awaiting CI', () => ({ statusCheckRollup: [] }), 'awaiting-ci'],
    ['conflict', () => ({ mergeStateStatus: 'DIRTY' }), 'conflict'],
  ])('rollback negative: %s keeps its legitimate status', (_name, over, expected) => {
    expect(derive([acc()], over())).toBe(expected);
    expect(derive([acc(), changes()], over())).not.toBe('ready-to-merge');
  });
  it('rollback negative: stand-down stays stood-down after a later non-accept', () => {
    expect(derive([acc(), changes(), stand()])).toBe('stood-down');
  });
  it.each(['P1', 'N2', 'N2b', 'N2c', 'N3', 'N5'])('parity with isAcceptedAtHead for %s', name => {
    const comments = name === 'N2' ? [adv('changes'), acc(OTHER)] : name === 'N2b' ? [...replay(), acc(OTHER)]
      : name === 'N2c' ? [adv('changes'), acc(H.slice(0, 12))]
        : name === 'N3' ? [adv('changes'), { ...acc(), author: { login: 'stranger' } }] : replay();
    const labels = name === 'N5' ? [] : LABELS;
    expect(state(comments, labels) === 'accept').toBe(land.isAcceptedAtHead(labels, comments, H));
  });
  it('F2 parity: quoted head marker is deliberately stricter than the drain raw reader', () => {
    const comments = [adv('changes'), comment(`✅ review — accepted\n\`\`\`\n${escalation.buildReviewedShaMarker(H)}\n\`\`\``)];
    expect(land.isAcceptedAtHead(LABELS, comments, H)).toBe(true);
    expect(state(comments)).not.toBe('accept');
  });
  it('exact heading: negated accept prose with a head marker stays blocked', () => {
    const negated = comment(`✅ review — accepted? No, still blocked\n${escalation.buildReviewedShaMarker(H)}`);
    expect(state([adv('changes'), negated])).not.toBe('accept');
    expect(derive([adv('changes'), negated])).toBe('sent-back-review');
  });
  it('any later canonical changes-requested blocks, even without advisory fields, in either order', () => {
    const bare = at10 => ({ ...comment(`${producer.CHANGES_VERDICT_PREFIX}\nStill blocked.`, at10) });
    expect(state([adv('changes'), acc(), bare(10)])).not.toBe('accept');
    expect(state([adv('changes'), bare(10), acc(H, 9)])).not.toBe('accept');
    expect(derive([adv('changes'), bare(10), acc(H, 9)])).toBe('sent-back-review');
    expect(derive([adv('changes'), acc(), bare(10)])).toBe('sent-back-review');
  });
  const producerBodies = () => [
    ...['accepted', 'clear-human', 'restamp'].map(to => [to, producer.buildVerdictComment({
      to, actor: 'fixture-operator', headSha: H, reason: 'Proceed',
    })]),
    ['carried restamp', producer.buildVerdictComment({ to: 'restamp', actor: 'fixture-operator', headSha: H,
      humanClearance: { actor: 'fixture-operator', sha: OTHER, sourceId: 'original-clearance' } })],
    ['human carry', buildCarryRecordBody({ fromSha: OTHER, toSha: H, fingerprint: 'c'.repeat(64),
      actor: 'fixture-operator', headDiffText: '', sourceId: 'original-clearance' })],
    ['numbering restamp', buildNumberingRestampBody({ fromSha: OTHER, toSha: H, human: true,
      actor: 'fixture-operator', headDiffText: '', proofReason: 'Numbering only', writer: 'fixture' })],
  ];
  it('four-heading producer pin: the real producers and ACCEPT_HEADINGS are equal in both directions', () => {
    const produced = new Set(producerBodies().map(([, body]) => body.split('\n', 1)[0]));
    expect(produced.size).toBe(4);
    expect(status.ACCEPT_HEADINGS).toBeUndefined();
    expect(new Set(status.acceptHeadings())).toEqual(produced);
    for (const heading of produced) expect(status.isAcceptHeading(heading)).toBe(true);
    expect(status.isAcceptHeading('✅ review — accepted? No')).toBe(false);
  });
  describe('r10: only a fresh review accept anchors ordering', () => {
    const stamp = (name, hour) => comment(producerBodies().find(([kind]) => kind === name)[1], hour);
    const stampNames = ['restamp', 'carried restamp', 'human carry', 'numbering restamp'];
    it.each(stampNames)('RED->GREEN: [ACC(H0), ADV(changes,H1), %s(H1)] stays sent-back-review', name => {
      expect(derive([acc(OTHER, 7), adv('changes', H, 8), stamp(name, 9)])).toBe('sent-back-review');
      expect(state([acc(OTHER, 7), adv('changes', H, 8), stamp(name, 9)])).toBe('block');
    });
    it('RED->GREEN: [ACC(H0), Z, RESTAMP(H1)] stays sent-back-review', () => {
      expect(derive([acc(OTHER, 7), { ...comment(`${producer.CHANGES_VERDICT_PREFIX}\nStill blocked.`, 8) }, stamp('restamp', 9)]))
        .toBe('sent-back-review');
    });
    it('RED->GREEN: a blocker indexed before ACC(H0) but later by finite time still blocks', () => {
      expect(derive([adv('changes', H, 12), acc(OTHER, 7), stamp('restamp', 13)])).toBe('sent-back-review');
    });
    const zFor = (head, hour) => comment(`${producer.CHANGES_VERDICT_PREFIX}\nStill blocked.\n${escalation.buildReviewedShaMarker(head)}`, hour);
    const zBare = hour => comment(`${producer.CHANGES_VERDICT_PREFIX}\nStill blocked.`, hour);
    it.each(stampNames)('r11 block: [ADV(ch,H), ACC(OTHER), %s(H)] and [Z(H), ACC(OTHER), %s(H)]', name => {
      expect(derive([adv('changes', H, 6), acc(OTHER, 7), stamp(name, 9)])).toBe('sent-back-review');
      expect(derive([zFor(H, 6), acc(OTHER, 7), stamp(name, 9)])).toBe('sent-back-review');
    });
    it('r11 block: [ACC(H0), Z(H0) or headless Z, RESTAMP(H1)] stays blocked when the blocker follows the accept', () => {
      expect(derive([acc(OTHER, 7), zFor(OTHER, 8), stamp('restamp', 9)])).toBe('sent-back-review');
      expect(derive([acc(OTHER, 7), zBare(8), stamp('restamp', 9)])).toBe('sent-back-review');
    });
    it('r11 ready: a Z for another head or a headless Z is cleared by any later fresh accept', () => {
      expect(derive([zFor(OTHER, 6), acc(OTHER, 7), stamp('restamp', 9)])).toBe('ready-to-merge');
      expect(derive([zBare(6), acc(OTHER, 7), stamp('restamp', 9)])).toBe('ready-to-merge');
    });
    it.each(['restamp', 'human carry'])('GREEN both: [ADV(changes,H0), ACC(H0), %s(H1)] is ready', name => {
      expect(derive([adv('changes', OTHER, 7), acc(OTHER, 8), stamp(name, 9)])).toBe('ready-to-merge');
    });
    it('GREEN both: a fresh clear-human clears a same-head changes advisory', () => {
      expect(derive([adv('changes', H, 8), stamp('clear-human', 9)])).toBe('ready-to-merge');
    });
    it('GREEN both: a restamp alone is ready', () => {
      expect(derive([stamp('restamp', 9)])).toBe('ready-to-merge');
    });
    it('the fresh set is a subset of the four headings (only accepted and clear-human anchor)', () => {
      const four = status.acceptHeadings();
      const anchors = ['accepted', 'clear-human', ...stampNames].filter(name =>
        state([adv('changes', H, 8), stamp(name, 9)]) === 'accept');
      expect(anchors).toEqual(['accepted', 'clear-human']);
      for (const name of anchors) expect(four).toContain(producerBodies().find(([kind]) => kind === name)[1].split('\n', 1)[0]);
    });
  });
  it('fixture IO guard: an undeclared JSON read throws and lands in io.unexpected (no empty-config fallback)', async () => {
    const guardedFs = await import('node:fs');
    const path = '/nonexistent-host/undeclared-config.json';
    expect(() => guardedFs.readFileSync(path, 'utf8')).toThrow(/undeclared fixture IO/);
    expect(io.unexpected).toEqual([path]);
    io.unexpected.length = 0; // consumed: the afterEach assertion would otherwise fail this test on purpose
  });
  it('acceptHeadings() returns a copy: mutating it never widens isAcceptHeading', () => {
    const copy = status.acceptHeadings();
    copy.push('✅ review — forged'); copy.length = 0;
    expect(status.isAcceptHeading('✅ review — forged')).toBe(false);
    expect(status.isAcceptHeading('✅ review — accepted')).toBe(true);
    expect(status.acceptHeadings()).toHaveLength(4);
  });

  // Each matrix row is one independently measured derive outcome (no helper-export dependency).
  // P2's real tagger IO assertion above is measured separately with the same baseline module mock.
  const matrix = [
    ['P1 replay', replay, 'ready-to-merge'],
    ['P3 inconclusive', () => [adv('inconclusive'), acc()], 'ready-to-merge'],
    ['P4 red-team pending', replay, 'red-team', { labels: [...LABELS, 'red-team:pending'] }],
    ['P5 default producer', () => [adv('changes'), comment(producerBodies()[0][1])], 'ready-to-merge'],
    ['P5 advisory write-up', () => [adv('changes'), comment(producer.buildVerdictComment({
      to: 'accepted', actor: 'fixture', headSha: H, body: adv('accept').body,
    }))], 'ready-to-merge'],
    ...['accepted', 'clear-human', 'restamp', 'carried restamp', 'human carry', 'numbering restamp'].map(name =>
      [`B1 producer ${name}`, () => ['accepted', 'clear-human'].includes(name)
        ? [adv('changes'), comment(producerBodies().find(([kind]) => kind === name)[1])]
        // r11: a no-new-review stamp follows an earlier approval that outlived the changes advisory (other head)
        : [adv('changes', OTHER, 7), acc(OTHER, 8), comment(producerBodies().find(([kind]) => kind === name)[1], 9)],
      'ready-to-merge']),
    ['N1 later advisory', () => [acc(), adv('changes', H, 10)], 'sent-back-review'],
    ['N1 replay then advisory', () => [...replay(), adv('changes', H, 10)], 'sent-back-review'],
    ['F3 replay then changes', () => [...replay(), changes()], 'sent-back-review'],
    ['F3/F3b plain accept then changes', () => [acc(), changes()], 'sent-back-review'],
    ['F3b advisory accept then changes', () => [adv('changes'), shapedAccept(), changes()], 'sent-back-review'],
    ['N2 other head', () => [adv('changes'), acc(OTHER)], 'sent-back-review'],
    ['N2b newer other head', () => [...replay(), acc(OTHER, 10)], 'sent-back-review'],
    ['N2c prefix', () => [adv('changes'), acc(H.slice(0, 12))], 'sent-back-review'],
    ...['replay', 'plain', 'shaped'].map(shape => [`N2d ${shape}`, () => [
      ...(shape === 'replay' ? replay() : shape === 'plain' ? [acc()] : [shapedAccept()]),
      comment(`\`\`\`\n${escalation.buildReviewedShaMarker(OTHER)}\n\`\`\``, 10),
    ], 'sent-back-review']),
    ['N2e other-head changes', () => [acc(), changes(OTHER)], 'sent-back-review'],
    ['N2e subsequent accept', () => [acc(), changes(OTHER), acc(H, 11)], 'ready-to-merge'],
    ['N3 stranger', () => [adv('changes'), { ...acc(), author: { login: 'stranger' } }], 'sent-back-review'],
    ['N4 absent author', () => [adv('changes'), { body: acc().body }], 'sent-back-review'],
    ['N5 no label', replay, 'sent-back-review', { labels: LABELS.filter(l => l !== 'review:accepted') }],
    ['N5 missing marker', () => [adv('changes'), comment('✅ review — accepted')], 'sent-back-review'],
    ['F1 indented', () => [adv('changes'), comment(`    ${acc().body}`)], 'sent-back-review'],
    ['F1 negated prose', () => [adv('changes'), comment(`✅ review — accepted? No\n${escalation.buildReviewedShaMarker(H)}`)], 'sent-back-review'],
    ...['fenced', 'inline', 'blockquote'].map(kind => [`F2 ${kind}`, () => [adv('changes'), comment(kind === 'fenced'
      ? `✅ review — accepted\n\`\`\`\n${escalation.buildReviewedShaMarker(H)}\n\`\`\``
      : kind === 'inline' ? `✅ review — accepted\n\`${escalation.buildReviewedShaMarker(H)}\``
        : acc().body.split('\n').map(line => `> ${line}`).join('\n'))], 'sent-back-review']),
    ...['no heading', 'leading space', 'leading newline'].map(kind => [`F4 ${kind}`, () => [adv('changes'), comment(
      kind === 'no heading' ? escalation.buildReviewedShaMarker(H) : `${kind === 'leading space' ? ' ' : '\n'}${acc().body}`)], 'sent-back-review']),
    ['N6 earlier index later time', () => [adv('changes', H, 10), acc(H, 9)], 'sent-back-review'],
    ['N6 later index earlier time', () => [acc(H, 10), adv('changes', H, 9)], 'sent-back-review'],
    ...['equal', 'missing', 'invalid'].flatMap(mode => [false, true].map(later => [
      `N6 ${mode} blocker ${later ? 'after' : 'before'}`, () => (later ? [acc(), adv('changes')] : replay()).map(c =>
        ({ ...c, createdAt: mode === 'equal' ? at(9) : mode === 'missing' ? undefined : 'invalid' })),
      later ? 'sent-back-review' : 'ready-to-merge',
    ])),
    ...['leading space', 'trailing text'].flatMap(kind => [false, true].map(later => [
      `canonical changes ${kind} later by ${later ? 'index' : 'time'}`, () => {
        const c = comment(`${kind === 'leading space' ? ' ' : ''}${producer.CHANGES_VERDICT_PREFIX}${kind === 'trailing text' ? ' — details' : ''}\nStill blocked.`, later ? 8 : 10);
        expect(mechanical.isReviewVerdictComment(c)).toBe(true);
        expect(mechanical.verdictKind(c)).toBe('changes');
        return later ? [acc(), c] : [c, acc()];
      }, 'sent-back-review',
    ])),
    ['N7 changes label', replay, 'sent-back-review', { labels: [...LABELS, 'review:changes'] }],
    ['N7 blocked label', replay, 'sent-back-red-team', { labels: [...LABELS, 'red-team:blocked'] }],
    ...[['empty', '', 'ready-to-merge'], ['nonhex', 'not-hex', 'ready-to-merge'], ['short', H.slice(0, 12), 'sent-back-review']]
      .map(([kind, headRefOid, expected]) => [`N8 ${kind}`, replay, expected, { headRefOid }]),
    ['N9 single comment blocking wins', () => [comment(`${acc().body}\n${adv('changes').body}`)], 'sent-back-review'],
    ['liveHold current head', () => [...replay(), stand()], 'stood-down'],
    ['liveHold current then old then ACC no row', () => [stand(),
      { id: 'old', ...comment(stands.buildStandDownComment({ reason: 'needs-judgment', detail: 'Old', head: OTHER }), 11) }, acc(H, 12)], 'stood-down', {}, {}, 'on'],
    ['liveHold old alone then ACC lapse on', () => [
      { id: 'old', ...comment(stands.buildStandDownComment({ reason: 'needs-judgment', detail: 'Old', head: OTHER }), 8) }, acc()], 'ready-to-merge', {}, {}, 'on'],
    ['stood-down row', replay, 'stood-down', {}, { rows: [{ kind: 'stood-down' }] }],
    ['needs-human', replay, 'escalated', {}, { reviewStatus: { role: 'review', state: 'needs-human' } }],
    ['cap-exhausted', replay, 'escalated', {}, { rows: [{ kind: 'cap-exhausted', takeover: 'takeover-budget-spent' }] }],
    ...['changes', 'accept', 'quoted marker'].map(kind => [`untrusted appended ${kind}`, () => [...replay(), {
      ...(kind === 'changes' ? changes() : kind === 'accept' ? acc(OTHER) : comment(`\`\`\`\n${escalation.buildReviewedShaMarker(OTHER)}\n\`\`\``)),
      author: { login: 'stranger' },
    }], 'ready-to-merge']),
  ];
  it.each(matrix)('matrix: %s', (_name, fixture, expected, over = {}, options = {}, lapse = 'off') => {
    const previous = process.env.WE_FIX_STAND_DOWN_HOLDS_ACROSS_HEADS;
    vi.stubEnv('WE_FIX_STAND_DOWN_HOLDS_ACROSS_HEADS', lapse === 'off' ? 'true' : 'false');
    try { expect(derive(fixture(), over, options)).toBe(expected); }
    finally {
      if (previous === undefined) delete process.env.WE_FIX_STAND_DOWN_HOLDS_ACROSS_HEADS;
      else process.env.WE_FIX_STAND_DOWN_HOLDS_ACROSS_HEADS = previous;
    }
  });
  it('liveHold parity: with lapse off every matrix fixture agrees with latestUnresolvedStandDown', () => {
    vi.stubEnv('WE_FIX_STAND_DOWN_HOLDS_ACROSS_HEADS', 'true');
    try {
      for (const [, fixture] of matrix) {
        const sorted = fixture().sort((a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0));
        const liveHold = sorted.some((c, i) => answers.isTerminalStandDown(c)
          && !stands.isStandDownSuperseded(sorted, i) && !isAdvisoryMechanismStandDownSuperseded(sorted, i)
          && !answers.isOperatorAnswerStandDownSuperseded(sorted, i)
          && stands.standDownComments([c], { headRefOid: H }).length > 0);
        expect(liveHold).toBe(answers.latestUnresolvedStandDown(sorted) !== null);
      }
      const hold = stand();
      const reply = comment(answers.buildOperatorAnswer({ standDownId: hold.id, actor: 'fixture-operator',
        channel: 'chat', reason: 'Proceed' }), 11);
      expect(answers.latestUnresolvedStandDown([hold, reply])).toBeNull();
      expect(derive([hold, reply, acc(H, 12)])).toBe('ready-to-merge');
    } finally { delete process.env.WE_FIX_STAND_DOWN_HOLDS_ACROSS_HEADS; }
  });
  it.each(['scripts/conveyor/pr-status-label.mjs', 'scripts/review-set-label.mjs',
    'scripts/lib/human-clearance-carry.mjs', 'scripts/lib/numbering-carry.mjs', 'scripts/unrelated.mjs'])
  ('scopedScanFiles and registry select exactly the four producer paths: %s', file => {
    const test = 'scripts/conveyor/__tests__/pr-status-label-accept-supersedes.test.mjs';
    const entry = REPO_SCAN_TESTS.find(e => e.test === test);
    const positive = file !== 'scripts/unrelated.mjs';
    expect(entry.scope).toBe('files');
    expect(entry.inputs).toEqual([test]);
    expect(entry.matches(file)).toBe(positive);
    expect(selectScanTests({ changedFiles: [file] }).scoped.includes(entry)).toBe(positive);
    const inputs = ['scripts/conveyor/pr-status-label.mjs', 'scripts/review-set-label.mjs',
      'scripts/lib/human-clearance-carry.mjs', 'scripts/lib/numbering-carry.mjs'];
    expect(scopedScanFiles(inputs, { VERIFY_SCAN_FILES: JSON.stringify([file]) })).toEqual(positive ? [file] : []);
  });

  it('no-new-parsing guard: maps canonical verdicts without adding comment parsers', () => {
    const file = 'scripts/conveyor/pr-status-label.mjs';
    const path = join(io.root, file);
    fs.mkdirSync(dirname(path), { recursive: true }); fs.writeFileSync(path, source);
    const env = { VERIFY_SCAN_FILES: process.env.VERIFY_SCAN_FILES, VERIFY_SCAN_ROOT: process.env.VERIFY_SCAN_ROOT };
    for (const entry of scopedScanFiles([file], env)) {
      const root = scanRoot(io.root, env);
      // A scan root is an explicit injected port; the default is always the temporary fixture.
      const text = fs.readFileSync(join(root, entry), 'utf8');
      // TypeScript compiler API: acorn 7 never terminates on ecmaVersion 'latest'.
      const sf = ts.createSourceFile(entry, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
      const functions = sf.statements.filter(node => ts.isFunctionDeclaration(node) && node.name);
      expect(functions.map(node => node.name.text).filter(name => /parseVerdict|classifyVerdict|verdictKind/.test(name))).toEqual([]);
      const helper = functions.find(node => node.name.text === 'headVerdictState');
      expect(helper).toBeDefined();
      const nodes = [];
      const walk = node => { nodes.push(node); ts.forEachChild(node, walk); };
      walk(helper);
      expect(nodes.filter(node => ts.isRegularExpressionLiteral(node))).toEqual([]);
      expect(nodes.some(node => ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'reviewedHeadVerdicts')).toBe(true);
      const allNodes = [];
      const collect = node => { allNodes.push(node); ts.forEachChild(node, collect); };
      collect(sf);
      expect(allNodes.filter(ts.isStringLiteralLike).map(node => node.text).filter(value => value.includes(' review — ')))
        .toEqual(status.acceptHeadings());
      expect(text).not.toContain("from '../review-set-label.mjs'");
      const strings = nodes.filter(node => ts.isStringLiteralLike(node)).map(node => node.text);
      expect(strings.filter(value => value.includes('<!--') || value.includes('✅ review'))).toEqual([]);
    }
  });
});
