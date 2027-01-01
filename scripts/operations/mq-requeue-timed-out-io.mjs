/** Live, operator-only IO for timed-out merge-queue re-entry. */
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { GIT_REPO_ENV_KEYS, CREDENTIAL_ROUTING_ENV_RE, LANE_CONFIG_LIST_ARGS, hardenLaneGitArgs, laneGitHardeningEnv,
  laneFilterDrivers, laneHistoryProofEnv, isRepositoryMode, riskyLaneConfig, scrubGitRepoEnv } from '../lib/lane-git-hardening.mjs';
/** Preserve the shared live GitHub reader. Every Git read gets the shared lane pins (hooks, ssh, stat trust, ...) and
 *  refuses a checkout whose local config names a command, remote rewrite or filter driver. */
export function createMqLiveReader(exec = execFileSyncThrottled) {
  const live = createLiveGhReader(exec);
  // History-proof form: no checkout-local grafts, replace refs or commit-graph can forge ancestry.
  const pinnedEnv = base => laneHistoryProofEnv(scrubGitRepoEnv(base ?? process.env), { credentialPins: false });
  return (file, args, opts = {}) => {
    if (file !== 'git') return live(file, args, { ...options, ...opts });
    const c = args.indexOf('-C'), dir = opts.cwd ?? (c >= 0 ? args[c + 1] : process.cwd());
    // Every call re-lists the config: a change made while the operator reads the prompt is seen.
    const list = String(live('git', [...LANE_CONFIG_LIST_ARGS], { ...options, cwd: dir, env: pinnedEnv(opts.env) }));
    const risky = [...riskyLaneConfig(list), ...laneFilterDrivers(list)];
    if (risky.length) throw new Error(`risky local git config in ${dir}: ${[...new Set(risky)].join(', ')}`);
    return live(file, hardenLaneGitArgs(args), { ...options, ...opts, env: pinnedEnv(opts.env) });
  };
}
import { MQ_REQUEUE_EFFECT, planMqRequeue, sameAuthorization, evaluateTimedOutHistory,
  buildRequeueComment, renderRequeueVerdict, terminalSafe } from './mq-requeue-timed-out.mjs';

// Load the shared IO graph in dependency order; avoid overlapping lazy loaders.
const { execFileSyncThrottled } = await import('../lib/gh-throttle.mjs');
const { operatorTerminalPresent, resolveOperatorCredential, operatorEnv, locateClone,
  createLandHumanOnlyReader, readMergeQueueState, readCanonicalSlug } = await import('./land-human-only-io.mjs');
const { createMqLiveReader: createLiveGhReader, readMqTimeline, mqSameHeadGuard, sendBackReason, redTeamLabelHoldReason, redTeamEnqueueHold } = await import('../lib/drain-queue-safety.mjs');
const { readQueueRequiredChecks } = await import('../lib/drain-merge-strategy.mjs');
const { getRequiredStatusChecks, readRequiredStatusChecksDetailed } = await import('../lib/required-status-checks.mjs');
const { readSharedFreeze, evaluateDrainFreeze, resolveDrainFreezeSettings } = await import('../lib/red-main-freeze-shared.mjs');
const { readFreeze } = await import('../readiness/red-main-remediation.mjs');
const { readRedTeamCheckFact, readRedTeamPublicationHoldFact, resolveWeAppId } = await import('../lib/red-team-check-run.mjs');
const { readRedTeamPublicationHold, readDrainRedTeamEvidence, settleUnknownEvidenceByComment } = await import('../lib/drain-red-team-evidence.mjs');
const { standingRulingScope, headIsCardOnly } = await import('../conveyor/standing-ruling-io.mjs');
const { readHumanSurfaceNetFiles } = await import('../lib/human-surface-net-diff.mjs');
const { readCardGroupStateUnreadable, cardGroupHold, readGroupState, resolveCardGroupStatePath } = await import('../lib/card-group.mjs');
const { checkBornAsCollision } = await import('../lib/drain-poison-guard.mjs');
const { enqueuePr } = await import('../lib/merge-queue-enqueue.mjs');

const livePlans = new Map();
export const __livePlanCount = () => livePlans.size;
export const __resetLivePlans = () => livePlans.clear();
const terminalRequired = 'mq-requeue-timed-out requires an interactive operator terminal; run the command yourself';
const options = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000, maxBuffer: 64 * 1024 * 1024 };
const errorLine = e => terminalSafe(e?.message ?? e).split('\n')[0].slice(0, 300) || 'error with no message';
const jsonReader = exec => args => JSON.parse(String(exec('gh', args, options)));
// The drain's effective freeze (local marker plus shared doc, pure evaluator; never the publishing prepareDrainFreeze).
const freezeStateOf = ({ board, branch, liveExec, env }) => {
  const shared = readSharedFreeze({ board, branch, readsSource: 'git', run: (a, o) => String(liveExec('git', a, { ...options, ...o })) });
  const state = evaluateDrainFreeze({ local: readFreeze(), shared, settings: resolveDrainFreezeSettings({ env }) });
  if (state.error) return { source: shared.source, error: state.error };
  return state.frozen ? { source: shared.source, frozen: true, kind: state.manual || state.refuse ? 'manual' : 'auto',
    reason: state.reason, publishedAt: shared.publishedAt } : shared;
};
// The drain's same-head guard, read-only: no refresh (no dequeue or rerun), no daemon event, dry run.
const sameHeadOf = ({ repo, pr, head, exec }) => mqSameHeadGuard({ repo, pr: Number(pr), head, exec, allowAlreadyQueued: false,
  dryRun: true, appendEvent: null, bindingLog: () => {}, quarantine: { readList: null } });
const completeLabels =(live, head) => live?.headRefOid === head && Array.isArray(live.labels)
  && live.labels.length < 100 && live.labels.every(l => typeof l?.name === 'string' && l.name.trim());
// Match the land reader's lazy loading: a broken CLI dependency must not break registry import.
let mergeGatePromise;
const loadMergeGate = () => mergeGatePromise ??= import('../merge-gate-check.mjs').catch(() => null);

/** The checkout this program runs from: its commit, its changed paths, and whether anything in it differs from that commit.
 *  A status does not go into a nested repository, so a checkout that holds one is dirty. */
export function readSourceTree({ liveExec, env, cwd = dirname(fileURLToPath(import.meta.url)) }) {
  const root = String(liveExec('git', ['rev-parse', '--show-toplevel'], { ...options, cwd, env })).trim();
  const head = String(liveExec('git', ['rev-parse', 'HEAD'], { ...options, cwd: root, env })).trim();
  const paths = String(liveExec('git', ['status', '--porcelain', '--untracked-files=all'], { ...options, cwd: root, env })).trim();
  const index = String(liveExec('git', ['ls-files', '-v', '--stage'], { ...options, cwd: root, env })).trim();
  if (!/^[0-9a-f]{40}$/.test(head)) throw new Error('source HEAD unreadable');
  // Each line: `H <mode> <id> <stage>`, a tab, the path; any other letter is an entry git was told to overlook.
  const asCommitted = line => line.startsWith('H ') && !isRepositoryMode(parseInt(line.slice(2), 8));
  return { head, paths, dirty: !!paths || !index.split('\n').filter(Boolean).every(asCommitted) };
}

export function createMqRequeueReader({ exec = execFileSyncThrottled, env = process.env,
  interactive = operatorTerminalPresent } = {}) {
  const liveExec = createMqLiveReader(exec), readJson = jsonReader(liveExec);
  return async ({ repo, pr, actor }) => {
    if (!interactive()) throw new Error(terminalRequired);
    if (String(env.WE_GH_READ_MEMO_DIR ?? '').trim()) throw new Error('unset WE_GH_READ_MEMO_DIR and re-run');
    if (typeof actor !== 'string' || !actor.trim()) throw new Error('actor required before reading authorization; re-run the command');
    // Nested readers that take no exec read git with inherited env: refuse repo, config, command and credential keys.
    const gitKeys = Object.keys({ ...process.env, ...env }).filter(k => GIT_REPO_ENV_KEYS.includes(k) || /^GIT_CONFIG_(KEY|VALUE)_/.test(k)
      || ['GIT_EXTERNAL_DIFF', 'GIT_SSH', 'GIT_SSH_COMMAND', 'GIT_ASKPASS', 'SSH_ASKPASS', 'GIT_EXEC_PATH'].includes(k)
      || CREDENTIAL_ROUTING_ENV_RE.test(k)).sort();
    if (gitKeys.length) throw new Error(`unset ${gitKeys.join(', ')} and re-run`);
    const canonical = readCanonicalSlug(repo, { exec: liveExec });
    if (!canonical || canonical !== repo) throw new Error(`use the canonical repo slug ${canonical ?? '(unreadable)'} and re-run`);
    const mergeGate = await loadMergeGate();
    const captured = {};
    const landReader = createLandHumanOnlyReader({ exec: liveExec,
      credential: () => resolveOperatorCredential({ exec: liveExec, interactive }),
      requiredChecks: ({ repo, branch }) => readQueueRequiredChecks({ repo, branch,
        readRequired: o => getRequiredStatusChecks({ ...o, readOnly: true,
          readChecks: a => readRequiredStatusChecksDetailed({ ...a, readOnly: true,
            gh: args => String(liveExec('gh', args, options)) }) }) }),
      gather: args => {
        if (!mergeGate) throw new Error('drain-gates: merge-gate modules unavailable');
        const facts = mergeGate.gatherPrFacts(args); captured.gatePaths = facts?.gatePaths ?? null;
        captured.prFacts = facts?.pr ?? null; return facts;
      },
      clone: repo => {
        const located = locateClone(repo, { exec: liveExec });
        captured.cwd = typeof located === 'string' ? located : located?.dir; return located;
      },
      redMainOf: ({ cwd, policy }) => {
        captured.freezeAt = { board: cwd, branch: policy.redMainFreezeBranch };
        return captured.freezeFirst = freezeStateOf({ ...captured.freezeAt, liveExec, env });
      },
      mainCiOf: args => {
        if (!mergeGate) throw new Error('drain-gates: merge-gate modules unavailable');
        return captured.mainCiFirst = mergeGate.readMainCiFact({ ...args, exec: liveExec });
      } });
    let source;
    try {
      source = readSourceTree({ liveExec, env: { ...process.env, ...env } });
    } catch (e) { source = { error: errorLine(e) }; }
    let read;
    try { read = await landReader({ repo, pr }); }
    catch (e) {
      read = { repo, number: Number(pr), gateRowsError: `drain-gates: ${errorLine(e)}`,
        head: readJson(['pr', 'view', String(pr), '--repo', repo, '--json', 'headRefOid']).headRefOid };
    }
    read.source = source;
    read.freezeFirst = captured.freezeFirst; read.mainCiFirst = captured.mainCiFirst;
    read.freezeAt = captured.freezeAt; read.prFacts = captured.prFacts;
    const head = read.head;
    read.timeline = readMqTimeline({ repo, pr, exec: liveExec });
    let live;
    try {
      live = readJson(['pr', 'view', String(pr), '--repo', repo, '--json', 'headRefOid,labels,reviews']);
      if (!completeLabels(live, head)) throw new Error('labels incomplete; inspect the PR and re-run');
      read.labels = live.labels; read.labelPresent = live.labels.some(l => l.name === 'ready-to-merge');
    } catch (e) { read.labelsError = errorLine(e); read.labelPresent = false; }
    // The drain's own timed-out gate set (runs, commit status, every check run, CLEAN, main green); write-free here.
    try { read.sameHead = sameHeadOf({ repo, pr, head, exec: liveExec }); }
    catch (e) { read.sameHead = { hold: true, code: 'error', line: errorLine(e) }; }
    read.redTeam = {};
    try {
      const gh = (args, opts) => liveExec('gh', args, opts);
      const appId = resolveWeAppId({ env }).appId;
      const readCheck = () => readRedTeamCheckFact({ repo, pr, headSha: head, appId, gh });
      const readHold = () => readRedTeamPublicationHoldFact({ repo, pr, headSha: head, gh });
      let fact = readCheck();
      if (fact.ok) {
        const hold = readHold();
        fact = hold.ok ? readCheck() : hold;
        if (fact.ok) { const holdAfter = readHold(); if (!holdAfter.ok) fact = holdAfter; }
      }
      read.redTeam.checkOk = fact.ok; read.redTeam.checkReason = fact.reason;
      read.redTeam.publicationHold = readRedTeamPublicationHold({ repo, pr, head, env });
      const pages = readJson(['api', '--paginate', '--slurp', `repos/${repo}/issues/${pr}/comments`]);
      if (!Array.isArray(pages) || !pages.length || !pages.every(Array.isArray)) throw new Error('comments unreadable');
      const comments = pages.flat(), reviews = live?.reviews;
      const standingRuling = standingRulingScope({ repo, pr: { number: pr, headRefOid: head, comments } }, {
        cardOnly: o => headIsCardOnly(o, { readNet: (a, opts) => readHumanSurfaceNetFiles(a, { ...opts,
          git: (dir, args) => String(liveExec('git', ['-C', dir, ...args], options)), gitDirFor: () => captured.cwd }) }) });
      read.redTeam.holdReason = redTeamEnqueueHold({
        ...settleUnknownEvidenceByComment(readDrainRedTeamEvidence({ repo, pr, head, env }), comments, pr, head, reviews),
        comments, pr, head, repo, env, standingRuling });
    } catch { read.redTeam.holdReason = undefined; }
    try {
      const files = captured.gatePaths?.files;
      read.cardGroup = { unreadable: readCardGroupStateUnreadable({ env }) || !Array.isArray(files),
        hold: cardGroupHold(readGroupState(resolveCardGroupStatePath(env)), { num: pr, repo, localSlug: repo, files }) };
    } catch { read.cardGroup = { unreadable: true }; }
    try {
      if (typeof read.defaultBranch !== 'string' || !read.defaultBranch.trim()) throw new Error('default branch unreadable');
      read.bornAs = checkBornAsCollision({ exec: liveExec, headSha: head, base: read.defaultBranch, cwd: captured.cwd,
        primary: null, readsSource: 'git' });
    } catch (e) { read.bornAs = { ok: false, error: errorLine(e) }; }
    const planToken = randomUUID();
    livePlans.set(planToken, { repo, pr: Number(pr), head, actor });
    return { ...read, planToken };
  };
}

export async function confirmOnStdin({ pr, head12 }) {
  if (!operatorTerminalPresent()) throw new Error(terminalRequired);
  const line = await new Promise(resolve => {
    const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
    let done = false;
    rl.once('line', value => { done = true; resolve(value); rl.close(); });
    rl.once('close', () => { if (!done) resolve(null); });
  });
  if (line !== `${pr} ${head12}`) throw new Error('confirmation refused; type the exact PR and head prefix');
  return line;
}

export function createMqRequeueSinks({ exec = execFileSyncThrottled, reader = createMqRequeueReader({ exec }),
  confirm = confirmOnStdin, interactive = operatorTerminalPresent, out = process.stdout,
  credential, env = process.env } = {}) {
  const liveExec = createMqLiveReader(exec), readJson = jsonReader(liveExec);
  const credentialOf = credential ?? (() => resolveOperatorCredential({ exec: liveExec, interactive }));
  return { [MQ_REQUEUE_EFFECT]: async ({ verdict }) => {
    if (!interactive()) throw new Error(terminalRequired);
    const { repo, pr, head, actor, planToken } = verdict;
    const saved = livePlans.get(planToken);
    livePlans.delete(planToken);
    if (!saved || !['repo', 'pr', 'head', 'actor'].every(k => saved[k] === verdict[k]))
      throw new Error('saved plans are not applied; re-run the command');
    out.write(renderRequeueVerdict(verdict).map(terminalSafe).join('\n') + '\n');
    if (await confirm({ pr, head12: head.slice(0, 12) }) !== `${pr} ${head.slice(0, 12)}`) throw new Error('confirmation refused');
    const freshRead = await reader({ repo, pr, actor });
    livePlans.delete(freshRead.planToken);
    const fresh = planMqRequeue(freshRead, { repo, pr, actor, channel: verdict.channel, reason: verdict.reason });
    if (!sameAuthorization(verdict, fresh)) throw new Error('authorization changed; re-run the command');
    const live = readJson(['pr', 'view', String(pr), '--repo', repo, '--json', 'id,headRefOid,labels']);
    if (!completeLabels(live, head) || !live.id || sendBackReason(live.labels) || redTeamLabelHoldReason(live.labels)
      || !live.labels.some(l => l.name === 'ready-to-merge')) throw new Error('head or label authorization changed; nothing written');
    const cred = credentialOf(), login = String(cred.login ?? '').trim().toLowerCase();
    if (!cred.token || !cred.bin || login !== verdict.operatorLogin || login !== actor) throw new Error('operator credential changed; nothing written');
    const queue = readMergeQueueState({ repo, pr, readJson });
    if (queue.error || queue.head !== head || queue.inQueue !== false) throw new Error('queue state changed or unreadable; nothing written');
    const mergeGate = await loadMergeGate(), at = freshRead.freezeAt;
    if (!mergeGate || !at || !freshRead.freezeFirst || freshRead.mainCiFirst === undefined)
      throw new Error('freeze and main CI recheck unavailable; nothing written');
    const recheck = freezeStateOf({ ...at, liveExec, env });
    const mainCiRecheck = mergeGate.readMainCiFact({ repo, defaultBranch: freshRead.defaultBranch || 'main', exec: liveExec });
    const rechecked = mergeGate.applyFreezeRecheck({ ok: true, reason: 'gates passed' }, freshRead.freezeFirst, recheck,
      { mainCi: freshRead.mainCiFirst, mainCiRecheck,
        exempt: mergeGate.isMainFixPr(freshRead.prFacts, mainCiRecheck?.redShas || []) });
    if (!rechecked.ok) throw new Error(`${errorLine(rechecked.reason)}; nothing written`);
    let error = null, phase = 'enqueue failure';
    // The shared enqueue path re-reads head, base, workflow surface and queue state, asks admission, then confirms.
    const operatorExec = (file, args, opts = {}) => file === 'gh' ? exec(cred.bin, args, { ...opts, env: operatorEnv(cred.token) })
      : liveExec(file, args, opts);
    const timedOutAdmission = () => {
      try {
        // The drain's guard re-runs right before the mutation (an unreadable queue read holds), and the fresh history must
        // be exactly the confirmed one: no new entry, add or removal since the plan.
        const guard = sameHeadOf({ repo, pr, head, exec: liveExec });
        const history = evaluateTimedOutHistory({ timeline: readMqTimeline({ repo, pr, exec: liveExec }), head });
        const now = readJson(['pr', 'view', String(pr), '--repo', repo, '--json', 'baseRefName,headRefOid']);
        if (guard?.hold === true && guard.code === 'timed-out-release-held' && history.ok && history.cap === verdict.cap
          && JSON.stringify(history.entries) === JSON.stringify(verdict.entries)
          && now?.baseRefName === freshRead.defaultBranch && now?.headRefOid === head) return { hold: false };
        return { hold: true, line: `mq-same-head-failed: ${guard?.code === 'timed-out-release-held' ? 'history, base or head changed' : errorLine(guard?.line ?? 'guard unread')}` };
      } catch (e) { return { hold: true, line: `mq-same-head-failed: ${errorLine(e)}` }; }
    };
    try {
      const result = enqueuePr({ repo, num: Number(pr), headSha: head, cwd: at.board, exec: operatorExec, sameHeadAdmission: timedOutAdmission, env, log: out, operator: true });
      if (result?.already) error = 'planned head already queued (not ours)';
      else if (result?.ok !== true) { error = errorLine(result?.error ?? 'enqueue refused'); if (result?.unconfirmed) phase = 'not confirmed'; }
    } catch (e) { error = errorLine(e); }
    const queued = !error;
    let commentUrl = null, commentError = null;
    let dir;
    try {
      dir = mkdtempSync(join(tmpdir(), 'mq-requeue-'));
      const path = join(dir, 'body.md');
      writeFileSync(path, buildRequeueComment(verdict, { queued, phase, error }), 'utf8');
      commentUrl = String(exec(cred.bin, ['pr', 'comment', String(pr), '--repo', repo, '--body-file', path],
        { ...options, env: operatorEnv(cred.token) })).trim();
      if (!/^https:\/\/\S+$/.test(commentUrl)) throw new Error('comment URL unreadable; inspect the PR audit record');
    } catch (e) { commentError = errorLine(e); }
    finally { if (dir) { try { rmSync(dir, { recursive: true, force: true }); } catch (e) { commentError = `comment cleanup failed: ${errorLine(e)}`; } } }
    return { outcome: queued ? 'applied' : 'failed', ok: queued && !commentError, queued, phase, commentUrl,
      ...(error ? { error } : {}), ...(commentError ? { commentError } : {}) };
  } };
}
