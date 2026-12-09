/** @repo-scanning-test scope=files — source is imported as data into a temporary fixture. */
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { scanRoot, scopedScanFiles } from '../../lib/repo-scan-tests.mjs';
import source from '../pr-status-label.mjs?raw';
import * as land from '../../pr-land.mjs';
import * as status from '../pr-status-label.mjs';
import * as producer from '../../review-set-label.mjs';
import * as churn from '../review-churn.mjs';
import * as escalation from '../../lib/review-escalation.mjs';
import * as tagger from '../review-status-tag.mjs';
import * as stands from '../stand-down.mjs';
import * as answers from '../stand-down-answer-core.mjs';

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
      if (name.endsWith('.json')) return '{}'; // Explicit empty configuration, never a host read.
      return refuse(path);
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

  it('pr-status-label imports review-set-label constants without running its CLI', async () => {
    expect(io.writes).toEqual([]);
    const [loaded, constants, canonical] = await Promise.all([
      import('../pr-status-label.mjs'), import('../../review-set-label.mjs'), import('../review-churn.mjs'),
    ]);
    expect(loaded.derivePrStatusLabel).toBe(status.derivePrStatusLabel);
    expect(constants.CHANGES_VERDICT_PREFIX).toBe('🔁 review — changes requested');
    expect(constants.ACCEPT_VERDICT_PREFIX).toBe('✅ review — accepted');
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
    expect(producer.ACCEPT_VERDICT_PREFIX).toBe('✅ review — accepted');
    expect(body.startsWith(producer.ACCEPT_VERDICT_PREFIX)).toBe(true);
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
      const strings = nodes.filter(node => ts.isStringLiteralLike(node)).map(node => node.text);
      expect(strings.filter(value => value.includes('<!--') || value.includes('✅ review'))).toEqual([]);
    }
  });
});
