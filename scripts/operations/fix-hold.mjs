/** FIXHOLD-1: sanctioned release with a required, recorded actor and reason (the actor is declared, as in stand-down-answer; authority is the host gh credential).
 * Removes only the fix gate's hold set.
 * FIXHOLD-2: released requires a fresh, complete label read-back.
 * FIXHOLD-3: unknown evidence refuses; ambiguous writes are never retried.
 * Host IO lives in fix-hold-io.mjs. */
import { op } from './registry.mjs';
import { compute, effect } from './step-kinds.mjs';
import { CONSTELLATION_REPOS, DEFAULT_REPO_KEY, ghRepoSlug } from '../lib/constellation-repos.mjs';
import { FIX_HOLD_LABEL, resolveFixHoldLabel } from '../conveyor/fix-loop-ledger.mjs';

export const FIX_HOLD_RELEASE_OP = 'fix-hold-release';
const SHA = /^[0-9a-f]{40}(?![\s\S])/;
const inspect = 'Inspect the PR before retrying; no automatic retry was attempted.';

function validate(input) {
  if (!Number.isSafeInteger(input.pr) || input.pr < 1) throw new TypeError('fix-hold-release: --pr must be a positive integer');
  for (const field of ['actor', 'reason']) {
    const raw = input[field];
    const pattern = field === 'actor' ? /^[A-Za-z0-9._@-]{1,80}(?![\s\S])/ : /^[\x20-\x7e]{1,500}(?![\s\S])/;
    if (typeof raw !== 'string' || /[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(raw) || !pattern.test(raw.trim())) {
      throw new TypeError(`fix-hold-release: --${field} is required and must be ${field === 'actor'
        ? '1-80 characters of [A-Za-z0-9._@-]' : '1-500 printable characters, without a newline'}`);
    }
  }
  let expected;
  if (Object.hasOwn(input, 'expected-head')) {
    const value = input['expected-head'];
    expected = Array.isArray(value) && value.length === 1 ? value[0] : value;
    if (typeof expected !== 'string' || !SHA.test(expected)) throw new TypeError('fix-hold-release: --expected-head must be one 40-hex lowercase sha');
  }
  return { pr: input.pr, repo: ghRepoSlug(input.repo ?? CONSTELLATION_REPOS[DEFAULT_REPO_KEY].slug),
    actor: input.actor.trim(), reason: input.reason.trim(), expected };
}

function holdSet(env) {
  const override = env.WE_FIX_HOLD_LABEL;
  if (override !== undefined && override !== '' && (typeof override !== 'string' || !/^hold:[a-z0-9-]+(?![\s\S])/.test(override))) {
    throw new TypeError('fix-hold-release: WE_FIX_HOLD_LABEL must match ^hold:[a-z0-9-]+$');
  }
  return [...new Set([FIX_HOLD_LABEL, resolveFixHoldLabel(env)])];
}

function labelNames(value) {
  // REST label listings request 100: a full page cannot prove completeness. No pagination or write retry.
  if (!Array.isArray(value) || value.length >= 100
      || value.some(label => typeof label?.name !== 'string' || !label.name.trim())) {
    throw new Error('unreadable or incomplete labels (must be fewer than 100); inspect the full label list manually');
  }
  const names = value.map(label => label.name);
  if (new Set(names).size !== names.length) throw new Error('ambiguous duplicate labels');
  return names;
}

function livePr(pull) {
  if (!['open', 'closed', 'merged'].includes(pull?.state) || typeof pull?.head?.sha !== 'string' || !SHA.test(pull.head.sha)) {
    throw new Error('unreadable PR state or head');
  }
  return { state: pull.state, head: pull.head.sha, labels: labelNames(pull.labels) };
}

const message = error => String(error?.message ?? error).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').slice(0, 500);

/** The lock and its callback are synchronous: every fresh read and DELETE completes before it releases.
 * At most two DELETEs, one PR read per DELETE, one final label read, one final PR read, at most one restore POST.
 * Only the audit append is async. */
export async function runFixHoldRelease(input, io) {
  const { pr, repo, actor, reason, expected } = validate(input);
  const holds = holdSet(io.env);
  const result = { ok: false, pr, actor, reason, hostUser: io.hostUser(), source: 'operator', head: null,
    labelsAttempted: [], labelsRemoved: [] };
  // Establish a durable operator intent before reading GitHub or attempting any mutation.
  try {
    const logged = await io.append({ kind: FIX_HOLD_RELEASE_OP, repo, pr,
      detail: { stage: 'intent', actor, reason, hostUser: result.hostUser, source: 'operator',
        expectedHead: expected ?? null, holdSet: [...holds] } });
    if (logged !== true) throw new Error('event log unavailable');
  } catch (error) {
    return { ...result, refused: true, status: 'failed', detail: `intent: ${message(error)}. ${inspect}` };
  }
  let phase = 'lock';
  try {
    io.withLock(`${FIX_HOLD_RELEASE_OP}:${repo.toLowerCase()}#${pr}`, () => {
      const restore = () => {
        if (!result.labelsAttempted.length) return;
        const failedPhase = phase;
        phase = 'restore';
        const status = io.addLabels(repo, pr, result.labelsAttempted);
        if (status !== 200) throw new Error(`restore POST not confirmed (HTTP ${status ?? 'unknown'})`);
        result.labelsRestored = [...result.labelsAttempted];
        phase = failedPhase;
      };
      try {
        phase = 'read';
        let live = livePr(io.readPr(repo, pr));
        result.head = live.head;
        const guard = current => {
          if (current.state !== 'open') {
            Object.assign(result, { refused: true, status: 'not-open', detail: `PR is not open. ${inspect}` });
            return false;
          }
          if (current.head !== (expected ?? result.head)) {
            Object.assign(result, { refused: true, status: 'head-moved', detail: `PR head moved. ${inspect}` });
            return false;
          }
          return true;
        };
        if (!guard(live)) return;
        const present = holds.filter(label => live.labels.includes(label));
        if (!present.length) { Object.assign(result, { ok: true, status: 'not-held' }); return; }
        for (const [index, label] of present.entries()) {
          if (index > 0) {
            phase = 'read';
            live = livePr(io.readPr(repo, pr));
            if (!guard(live)) { restore(); return; }
          }
          if (!live.labels.includes(label)) continue; // live disappearance is confirmed by the final full-set read
          phase = 'delete';
          // A throwing/timed-out DELETE may already have succeeded remotely.
          result.labelsAttempted.push(label);
          const status = io.removeLabel(repo, pr, label);
          if (status !== 200) throw new Error(`DELETE not confirmed (HTTP ${status ?? 'unknown'})`);
          result.labelsRemoved.push(label);
        }
        phase = 'confirm';
        const remaining = labelNames(io.readLabels(repo, pr));
        live = livePr(io.readPr(repo, pr));
        result.confirmHead = live.head;
        if (!guard(live)) { restore(); return; }
        if (holds.some(label => remaining.includes(label) || live.labels.includes(label))) {
          Object.assign(result, { status: 'unconfirmed', detail: `A fix hold remains after read-back. ${inspect}` });
          restore();
        } else Object.assign(result, { ok: true, status: 'released' });
      } catch (error) {
        // Restore every attempted removal before unlocking; an ambiguous POST is never retried.
        if (phase !== 'restore') restore();
        throw error;
      }
    });
    if (!result.status) throw new Error('lock did not complete the release action');
  } catch (error) {
    Object.assign(result, { ok: false, refused: true,
      status: phase === 'confirm' || phase === 'restore' || phase === 'read' && result.labelsAttempted.length ? 'unconfirmed' : 'failed',
      detail: `${phase}: ${message(error)}.${phase === 'restore' ? ` Re-apply hold labels: ${result.labelsAttempted.join(', ')}.` : ''} ${inspect}` });
  }
  try {
    const logged = await io.append({ kind: FIX_HOLD_RELEASE_OP, repo, pr,
      detail: { ...result, stage: 'outcome', labelsAttempted: [...result.labelsAttempted], labelsRemoved: [...result.labelsRemoved],
        ...(result.labelsRestored ? { labelsRestored: [...result.labelsRestored] } : {}) } });
    if (logged !== true) throw new Error('event log unavailable');
  } catch {
    result.logWarning = 'Event log unavailable; preserve this result for the operator.';
  }
  return result;
}

export function fixHoldReleaseOperation() {
  return op(FIX_HOLD_RELEASE_OP, {
    // Missing actor/reason must reach validate and exit 1 before IO; adapter-level missing flags exit 2.
    input: { pr: { type: 'number', required: true }, actor: { type: 'string', required: false, default: '' },
      reason: { type: 'string', required: false, default: '' },
      repo: { type: 'string', required: false, default: CONSTELLATION_REPOS[DEFAULT_REPO_KEY].slug },
      'expected-head': { type: 'array', repeatable: true, required: false } },
    verdictFrom: 'assess',
    act: effect({ reads: ['input.pr', 'input.actor', 'input.reason', 'input.repo', 'input.expected-head'], effects: ({ input }) => {
      // The adapter fills an omitted optional flag with undefined; direct callers must omit the key.
      const { 'expected-head': guard, ...rest } = input;
      const payload = guard === undefined ? rest : input;
      validate(payload);
      return [{ type: FIX_HOLD_RELEASE_OP, payload, idempotent: false }];
    } }),
    assess: compute({ reads: ['findings.act'], fn: ({ findings }) => {
      const entry = findings.act?.effects?.[0];
      if (entry?.status !== 'applied' || !entry.result) throw new Error('fix-hold-release: effect did not complete');
      return entry.result;
    } }),
  });
}

export function finishFixHoldRelease({ run, code, lines }) {
  if (code !== 0) return { code, lines: [...(lines ?? []), ...(run?.verdict ? [JSON.stringify(run.verdict)] : [])] };
  return run?.verdict ? { code: run.verdict.ok ? 0 : 1, lines: [JSON.stringify(run.verdict)] }
    : { code, lines };
}
