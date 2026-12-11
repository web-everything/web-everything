/**
 * Operator-run route back from a current-head checks_timed_out removal, which still holds the drain.
 *
 * | Step  | Kind    | Purpose |
 * |-------|---------|---------|
 * | read  | compute | Read the pinned head, timeline, runs and every drain admission fact. |
 * | plan  | compute | Print every gate and confirm → enqueue → verify → comment. |
 * | write | effect  | Confirm on stdin, freshly authorize, pin the enqueue, verify, record. |
 *
 * WHAT IT REFUSES: non-operator or mismatched credentials; blank reason or blank/multiline channel;
 * unreadable head or queue; closed, draft or non-default-base PRs; workflow/action surfaces
 * (use land-human-only); missing ready-to-merge or label holds; any drain gate hold, required
 * check failure or unknown/conflicting mergeability; already queued PRs; unreadable/truncated
 * timelines, unknown nodes, unbound non-manual removals, disallowed same-head removal reasons
 * (only checks_timed_out, manual, merged and merge_conflict are allowed by the history contract),
 * no current-head timeout, a newest add, malformed or excessive entries, or an exhausted cap;
 * unreadable, unfinished or unsuccessful merge-group runs; either mode of red-team admission
 * holding (regardless of gate source); unreadable/held card groups or bornAs collisions/errors.
 * Oversized or incomplete history requires the operator to inspect history manually.
 *
 * RUN ONLY ON AN EXPLICIT OPERATOR INSTRUCTION:
 * node scripts/operations/run.mjs mq-requeue-timed-out --pr=<n> --actor=<operator login> --channel=<one line> --reason='<words>' [--dry-run]
 * agent and CI sessions are refused before any read and again at the write.
 * The IO binding refuses a set WE_GH_READ_MEMO_DIR, saved/resumed plans and non-TTY stdin.
 * Record a dry-run first; dry-run writes nothing. Only a plan from this process may be applied,
 * after typing <pr> <head12> on terminal stdin, then passing every gate on a fresh re-read.
 * The enqueue pins expectedHeadOid under the operator credential; verify before commenting.
 * Enqueue failure records "not queued"; verification failure records "not confirmed";
 * a failed comment after confirmation reports queued with an audit error and nonzero exit.
 * Never labels, edits the PR, or changes drain settings/state. Free comment text is neutralized.
 * The cap counts timeline adds after the first same-head timeout; the comment is a record, not authority.
 *
 * Executable S1 contract: scripts/operations/__tests__/mq-requeue-timed-out.test.mjs
 * (committed before this implementation). Named refusal/boundary cases: R2–R4 credentials,
 * R5–R6 instruction inputs, R7–R16 admission, R17–R22/R32 history and caps,
 * R23–R24 run evidence, R28–R31 missing/held admission facts, R33 fresh authorization,
 * R25 effect declaration, and R27 control stripping, fixed-point removal, length and fencing.
 * Terminal enforcement and the fresh-read/write sequence are S2 IO obligations, not S1 tests.
 * These named cases are regression coverage; guard mutation verification is not claimed here.
 * PURE: no IO. Terminal checks, reads and writes belong to the separate IO binding (S2).
 */
import { op } from './registry.mjs';
import { compute, effect as effectStep } from './step-kinds.mjs';
import { evaluateLandGates, DEFAULT_REPO } from './land-human-only.mjs';
import { OPERATOR_LOGINS } from '../lib/marker-authorship.mjs';
import { sendBackReason, redTeamLabelHoldReason } from '../lib/drain-queue-safety.mjs';

export const MQ_REQUEUE_OP = 'mq-requeue-timed-out';
export const MQ_REQUEUE_EFFECT = 'github.mq-requeue-timed-out';
export const MQ_REQUEUE_MARKER = '<!-- mq-requeue-timed-out -->';
export const MQ_REQUEUE_CAP = 2;
const landIds = ['operator-credential', 'merge-queue-state', 'open-on-default-branch', 'drain-gates', 'required-checks-green', 'not-conflicting'];
const gateIds = ['source-tree', ...landIds, 'no-policy-skips', 'not-human-only-surface', 'ready-to-merge-present', 'label-holds', 'not-queued', 'timeline', 'merge-group-runs', 'red-team-admission', 'card-group', 'bornas-identity', 'cap'];
const hex = value => typeof value === 'string' && /^[0-9a-f]{40}$/i.test(value);
const login = value => String(value ?? '').trim().toLowerCase();
const conclusions = ['success', 'skipped', 'neutral', 'failure', 'cancelled', 'timed_out', 'startup_failure', 'action_required', 'stale'];

export function evaluateTimedOutHistory({ timeline, head } = {}) {
  const entries = [];
  let adds = 0, first = false, newest;
  const result = (ok, detail) => ({ ok, detail, entries, adds, cap: adds + 1 });
  if (!hex(head) || timeline?.error || !Array.isArray(timeline?.nodes) || timeline.hasPreviousPage !== false
    || !timeline.nodes.every(n => n && typeof n === 'object' && ['RemovedFromMergeQueueEvent', 'AddedToMergeQueueEvent', 'HeadRefForcePushedEvent'].includes(n.__typename))) {
    return result(false, 'timeline unreadable, truncated or has an unknown node; operator must inspect history');
  }
  for (const node of timeline.nodes) {
    if (node.__typename === 'HeadRefForcePushedEvent') continue;
    newest = node.__typename;
    if (newest === 'AddedToMergeQueueEvent') { if (first) adds++; continue; }
    const reason = String(node.reason ?? '').trim().toLowerCase();
    const parent = node.beforeCommit?.parents?.nodes?.[1]?.oid;
    const bound = hex(parent) ? parent.toLowerCase() : null;
    if (!bound && reason !== 'manual') return result(false, `unbound removal ${JSON.stringify(reason.slice(0, 40))}; operator must inspect history`);
    if (bound !== head.toLowerCase()) continue;
    if (!['checks_timed_out', 'manual', 'merged', 'merge_conflict'].includes(reason)) {
      return result(false, `same-head removal reason ${JSON.stringify(reason.slice(0, 40))}; operator must inspect history`);
    }
    if (reason === 'checks_timed_out') {
      first = true;
      if (!/^[0-9a-f]{40}$/.test(String(node.beforeCommit?.oid ?? ''))) return result(false, 'entry commit unreadable; operator must inspect history');
      entries.push(node.beforeCommit.oid.toLowerCase());
    }
  }
  if (!first) return result(false, `no checks_timed_out removal bound to ${head.slice(0, 12)}`);
  if (adds >= MQ_REQUEUE_CAP) return result(false, `cap reached: ${adds}/2 re-queues on this head; operator must inspect history`);
  if (newest !== 'RemovedFromMergeQueueEvent') return result(false, 'an add is newer than the last removal');
  if (entries.length > MQ_REQUEUE_CAP) return result(false, 'more than 2 timeout entries; operator must inspect history');
  return result(true, `${entries.length} same-head checks_timed_out removals, ${adds} later adds`);
}

function runEvidence(entries, runs) {
  let ok = entries.length > 0;
  const details = entries.map(entry => {
    const evidence = runs?.[entry];
    if (evidence?.state !== 'read' || !Array.isArray(evidence.rows)) { ok = false; return `${entry.slice(0, 12)} runs unreadable`; }
    const counts = {};
    for (const row of evidence.rows) {
      const key = conclusions.includes(row?.conclusion) ? row.conclusion : 'other';
      counts[key] = (counts[key] ?? 0) + 1;
      if (row?.status !== 'completed' || !['success', 'skipped', 'neutral'].includes(row?.conclusion)) ok = false;
    }
    return `${entry.slice(0, 12)}: ${evidence.rows.length} runs${Object.keys(counts).length ? ` (${Object.entries(counts).map(([k, n]) => `${k}: ${n}`).join(', ')})` : ''}`;
  });
  return { ok, detail: details.join('; ') || 'no validated entries' };
}

export function evaluateRequeueGates(read) {
  const r = read ?? {};
  const land = evaluateLandGates(r);
  const gates = [];
  const add = (id, ok, detail) => gates.push({ id, ok: !!ok, detail: String(detail) });
  const source = r.source;
  const paths = Array.isArray(source?.paths) ? source.paths.length : String(source?.paths ?? '').split('\n').filter(Boolean).length;
  add('source-tree', !source?.error && /^[0-9a-f]{40}$/.test(String(source?.head ?? '')) && source?.dirty === false,
    source?.error || `${source?.head ?? 'HEAD unreadable'} ${source?.dirty === false ? 'clean' : `dirty (${paths} paths)`}`);
  gates.push(...landIds.map(id => land.find(row => row.id === id)));
  const skips = Array.isArray(r.gateRows) ? r.gateRows.filter(row => row?.status === 'skipped-by-policy').map(row => row.id) : null;
  add('no-policy-skips', Array.isArray(r.gateRows) && !skips.length, skips?.length ? `policy-skipped gates: ${skips.join(', ')}; inspect drain policy and re-run` : 'no policy-skipped drain gates');
  add('not-human-only-surface', r.surface?.hold === false, r.surface?.error || (r.surface?.hold === false ? 'no workflow or action surface' : 'use land-human-only; change list held or unreadable'));
  add('ready-to-merge-present', r.labelPresent === true, 'ready-to-merge must already be present');
  const labelsOk = !r.labelsError && Array.isArray(r.labels) && r.labels.every(l => typeof l === 'string' ? !!l.trim() : typeof l?.name === 'string' && !!l.name.trim());
  const labelHold = labelsOk ? sendBackReason(r.labels) || redTeamLabelHoldReason(r.labels) : 'labels unreadable';
  add('label-holds', !labelHold, labelHold || 'no label hold');
  add('not-queued', !r.queueError && r.inMergeQueue === false, 'PR must be readable and not queued');
  const h = evaluateTimedOutHistory({ timeline: r.timeline, head: r.head, pr: r.number });
  add('timeline', h.ok, h.detail);
  const runs = runEvidence(h.entries, r.runs);
  add('merge-group-runs', runs.ok, runs.detail);
  const red = r.redTeam;
  add('red-team-admission', red?.checkOk === true && (red.publicationHold === null || red.publicationHold === '') && red.holdReason === null,
    red?.publicationHold || red?.holdReason || 'both red-team admission modes must be readable and clear');
  add('card-group', r.cardGroup?.unreadable === false && r.cardGroup.hold === null, r.cardGroup?.hold || 'card-group state must be readable and clear');
  add('bornas-identity', r.bornAs?.ok === true && !r.bornAs.error, r.bornAs?.error || 'bornAs identity must be readable and collision-free');
  add('cap', h.ok && h.cap <= MQ_REQUEUE_CAP, h.adds >= MQ_REQUEUE_CAP ? h.detail : `${h.cap}/2`);
  return gates;
}

export function planMqRequeue(read, input = {}) {
  const actor = login(input.actor), operatorLogin = login(read?.operatorLogin);
  if (!OPERATOR_LOGINS.includes(actor)) throw new Error(`--actor must be a registered operator login (${OPERATOR_LOGINS.join(', ')})`);
  if (operatorLogin && actor !== operatorLogin) throw new Error('operator-credential: --actor must equal the resolved credential login');
  if (!String(input.reason ?? '').trim()) throw new Error('--reason is required');
  if (!String(input.channel ?? '').trim() || /[\r\n]/.test(input.channel)) throw new Error('--channel is required and must be one line');
  if (!/^[0-9a-f]{40}$/.test(String(read?.head ?? ''))) throw new Error('the PR head could not be read');
  const repo = String(read.repo ?? input.repo ?? DEFAULT_REPO), pr = Number(read.number ?? input.pr);
  if (!Number.isSafeInteger(pr) || pr <= 0 || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('repo and positive safe integer pr required');
  const gates = evaluateRequeueGates(read), failed = gates.filter(g => !g.ok);
  if (failed.length) throw new Error(`${MQ_REQUEUE_OP} refuses ${repo}#${pr} at ${read.head.slice(0, 9)}:\n${failed.map(g => `  ✗ ${g.id}: ${terminalSafe(g.detail)}`).join('\n')}`);
  const h = evaluateTimedOutHistory({ timeline: read.timeline, head: read.head });
  return { repo, pr, head: read.head, actor, operatorLogin, channel: String(input.channel).trim(), reason: String(input.reason),
    dryRun: input['dry-run'] === true, gates, entries: h.entries, cap: h.cap, planToken: read.planToken, sourceHead: read.source.head,
    removals: read.timeline.nodes.filter(n => n.__typename === 'RemovedFromMergeQueueEvent' && h.entries.includes(n.beforeCommit?.oid?.toLowerCase())),
    runs: read.runs,
    plan: [`confirm ${pr} ${read.head.slice(0, 12)} on the terminal`, `enqueue ${repo}#${pr} expectedHeadOid=${read.head} as ${operatorLogin}`,
      'verify isInMergeQueue', `comment on the PR (marker, cap ${h.cap}/2)`],
    summary: `${repo}#${pr} passes every gate; cap ${h.cap}/2${input['dry-run'] === true ? ' — dry run, nothing written' : ''}` };
}

export function sameAuthorization(saved, fresh) {
  return !!saved && !!fresh && ['repo', 'pr', 'head', 'actor', 'operatorLogin', 'cap', 'sourceHead'].every(k => saved[k] !== undefined && saved[k] === fresh[k])
    && Array.isArray(fresh.gates) && fresh.gates.length === gateIds.length
    && fresh.gates.every((g, i) => g?.id === gateIds[i] && g.ok === true);
}

export function terminalSafe(value) {
  return String(value ?? '').replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\|$)/g, '')
    .replace(/(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]|\u001b[@-_0-9]/g, '')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, '');
}

export function neutralizeText(value) {
  let text = String(value ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, '');
  let previous;
  do { previous = text; text = text.replace(/<!--|--!?>/g, ''); } while (previous !== text);
  return text.slice(0, 2000);
}

const outcomeWord = outcome => outcome?.queued === true ? 'queued'
  : /confirm|verif/i.test(String(outcome?.phase ?? '')) ? 'not confirmed' : 'not queued';
export function buildRequeueComment(v, outcome) {
  const text = [v.reason, v.channel, ...v.gates.map(g => `${g.id}: ${g.detail}`), outcome?.error ?? ''].map(neutralizeText).join('\n');
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(m => m[0].length + 1)));
  const entries = v.entries.map(entry => {
    const removal = v.removals?.find(n => n.beforeCommit?.oid?.toLowerCase() === entry);
    const date = new Date(removal?.createdAt);
    const time = Number.isFinite(date.getTime()) ? `${new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', dateStyle: 'short', timeStyle: 'short', hour12: false }).format(date)} ET` : 'time unreadable';
    return `${entry.slice(0, 12)}: ${v.runs?.[entry]?.rows?.length ?? '?'} runs; removal ${time}`;
  });
  return `${MQ_REQUEUE_MARKER}\nActor: ${v.actor} · enqueued as ${v.operatorLogin} · head: ${v.head} · cap ${v.cap}/2\n${entries.join('\n')}\n\n${fence}\n${text.split('\n').map(l => `| ${l}`).join('\n')}\n${fence}\nOutcome: ${outcomeWord(outcome)}`;
}

export function renderRequeueVerdict(v) {
  if (!Array.isArray(v?.gates)) return [];
  return [`${MQ_REQUEUE_OP} ${v.repo}#${v.pr} @ ${v.head.slice(0, 9)}`,
    ...v.gates.map(g => `  ${g.ok ? '✓' : '✗'} ${terminalSafe(g.id)}: ${terminalSafe(g.detail)}`),
    ...v.plan.map((s, i) => `  ${i + 1}. ${terminalSafe(s)}`), v.summary].map(terminalSafe);
}

export function finishRequeueOutcome({ run, code, lines = [], json = false } = {}) {
  const result = run?.effects?.find(e => e.type === MQ_REQUEUE_EFFECT)?.result;
  if (result && (result.queued !== true || result.commentError)) code = code || 1;
  if (json) return result ? { code, lines: [JSON.stringify({ ...JSON.parse(lines[0]), requeue: result }, null, 2)] } : { code, lines };
  return { code, lines: [...renderRequeueVerdict(run?.verdict), ...lines,
    ...(result ? [result.commentError ? `${outcomeWord(result)}; audit comment failed: ${terminalSafe(result.commentError)}` : outcomeWord(result)] : [])] };
}

export function mqRequeueOperation({ readRequeueContext } = {}) {
  if (typeof readRequeueContext !== 'function') throw new TypeError('mq-requeue-timed-out needs a readRequeueContext({repo, pr}) reader');
  return op(MQ_REQUEUE_OP, {
    input: { pr: 'number', repo: { type: 'string', required: false, default: DEFAULT_REPO }, actor: 'string', channel: 'string', reason: 'string',
      'dry-run': { type: 'boolean', required: false, default: false } },
    verdictFrom: 'plan',
    read: compute({ reads: ['input.repo', 'input.pr', 'input.actor'], fn: v => readRequeueContext({ repo: v.input.repo, pr: v.input.pr, actor: v.input.actor }) }),
    plan: compute({ reads: ['input.repo', 'input.pr', 'input.actor', 'input.channel', 'input.reason', 'input.dry-run', 'findings.read'],
      fn: v => planMqRequeue(v.findings.read, v.input) }),
    write: effectStep({ reads: ['verdict'], effects: v => v.verdict.dryRun ? [] : [{ type: MQ_REQUEUE_EFFECT, idempotent: false, payload: { verdict: v.verdict } }] }),
  });
}
