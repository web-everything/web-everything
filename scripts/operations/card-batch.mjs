/** Pure card-batch admission and recovery plans; IO supplies verified remote history. */
import {
  loadCardBatchPolicy, validateCardBatchPolicy, cardOnlyEligibility, CARD_BATCH_KINDS,
} from '../lib/card-batch-policy.mjs';

const refuse = reason => ({ action: 'refuse', reason });
const millis = value => typeof value === 'number' ? value : Date.parse(value);

/** Merge by idempotency key, preserving the original member and input arrays. */
export function mergeMembers(members = [], additions = []) {
  const merged = [...members];
  for (const member of additions) {
    if (!merged.some(existing => existing.idemKey === member.idemKey)) merged.push(member);
  }
  return merged;
}

/** Entries must be oldest first, with tree/message evidence already checked by the IO shell. */
export function planReconcile(state, remoteLogEntries) {
  let headSha = state.headSha;
  let members = [...state.members];
  for (const entry of remoteLogEntries) {
    if (entry.parentSha !== headSha || entry.batchRef !== state.batchRef
      || !entry.member?.idemKey || !entry.member?.cardId
      || entry.member.commitSha !== entry.commitSha
      || members.some(member => member.idemKey === entry.member.idemKey)
      || !cardOnlyEligibility([{ status: 'A', mode: '100644', path: entry.cardPath }]).ok) {
      return refuse('head-mismatch');
    }
    members = mergeMembers(members, [entry.member]);
    headSha = entry.commitSha;
  }
  return { action: 'reconcile', state: { ...state, headSha, members } };
}

/** A sealed state is terminal; a successor starts with its predecessor's seq and no batchRef. */
export function planAdmit({ state, input, policy, now, owner }) {
  if (!CARD_BATCH_KINDS.includes(input.kind)) return refuse('unknown-kind');
  const checked = validateCardBatchPolicy(policy === undefined ? loadCardBatchPolicy() : policy);
  if (!checked.ok) return refuse('invalid-policy');
  if (!checked.policy[input.kind].enabled) return refuse('kind-disabled');
  if (!cardOnlyEligibility([{ status: 'A', mode: '100644', path: input.cardPath }]).ok) {
    return refuse('ineligible-change');
  }
  if (state?.lease && state.lease.owner !== owner && millis(state.lease.expiresAt) > millis(now)) {
    return refuse('lease-held');
  }
  if (Object.hasOwn(input, 'remoteHead') && state?.batchRef && input.remoteHead !== state.headSha) {
    if (!state.sealedAt && input.remoteLogEntries?.length) {
      const recovery = planReconcile(state, input.remoteLogEntries);
      if (recovery.action === 'reconcile' && recovery.state.headSha === input.remoteHead) return recovery;
    }
    return refuse('head-mismatch');
  }
  const member = state?.members?.find(member => member.idemKey === input.idemKey);
  if (member) return { action: 'dedupe', member, batchRef: state.batchRef };
  if (state?.sealedAt) return refuse('batch-sealed');
  const seq = state?.batchRef ? state.seq : (state?.seq ?? 0) + 1;
  return { action: 'admit', batchRef: state?.batchRef ?? `lane/card-batch-${input.kind}-${seq}`, seq };
}

const countValue = value => Number.isSafeInteger(value) && value >= 0;
const capValue = value => value === null || countValue(value);
const preventionHead = /^lane\/card-batch-prevention-\d+$/;
const preventionRef = /^lane\/card-batch-prevention-(\d+)(?:-r(\d+))?$/;

/** Total cap decision: zero, invalid bounds, day, then open. Null disables a bound. */
export function planBatchCap(input = {}) {
  const { maxPerDay, maxOpenPrs, createdToday, openPrs } = input ?? {};
  if (maxPerDay === 0) return 'batch-cap-day';
  if (maxOpenPrs === 0) return 'batch-cap-open';
  if (!capValue(maxPerDay) || !capValue(maxOpenPrs)) return 'batch-cap-unknown';
  if (maxPerDay !== null) {
    if (!countValue(createdToday)) return 'batch-cap-unknown';
    if (createdToday >= maxPerDay) return 'batch-cap-day';
  }
  if (maxOpenPrs !== null) {
    if (!countValue(openPrs)) return 'batch-cap-unknown';
    if (openPrs >= maxOpenPrs) return 'batch-cap-open';
  }
  return null;
}

/** The calendar day in ET, including DST; invalid evidence never becomes today's date. */
export function capDayET(value) {
  if (!(typeof value === 'string' || typeof value === 'number' || value instanceof Date)) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(date);
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type).value).join('-');
}

/** Window proof over all PR states, including merged PRs with deleted branches. */
export function checkCapLedger({ ledgerText, prs, since } = {}) {
  const start = typeof since === 'string' ? Date.parse(since) : NaN;
  if (!Number.isFinite(start)) return { status: 'incomplete', reason: 'bad-since' };
  if (!Array.isArray(prs) || prs.some(row => typeof row?.ref !== 'string' || typeof row.created !== 'string' || !Number.isFinite(Date.parse(row.created)))) {
    return { status: 'incomplete', reason: 'bad-pr-row' };
  }
  if (prs.length > 100 || (prs.length === 100 && Date.parse(prs.at(-1).created) >= start)) return { status: 'incomplete', reason: 'page-full' };
  if (typeof ledgerText !== 'string') return { status: 'incomplete', reason: 'bad-ledger-text' };
  if (ledgerText && !ledgerText.endsWith('\n')) return { status: 'incomplete', reason: 'torn-tail' };
  const opened = new Map(), violations = [];
  for (const line of ledgerText ? ledgerText.slice(0, -1).split('\n') : []) {
    let row;
    try { row = JSON.parse(line); } catch { return { status: 'fail', reason: 'bad-ledger-record' }; }
    if (typeof row?.at !== 'string' || !Number.isFinite(Date.parse(row.at))) return { status: 'fail', reason: 'bad-ledger-record' };
    if (row.decision === 'refused' && typeof row.reason === 'string') continue;
    if (row.decision !== 'opened' || typeof row.batchRef !== 'string' || !['push', 'recovery'].includes(row.confirmedBy)
      || !(row.cap && typeof row.cap === 'object' && !Array.isArray(row.cap) || row.cap === null && row.legacy === true)) {
      return { status: 'fail', reason: 'bad-ledger-record' };
    }
    opened.set(row.batchRef, (opened.get(row.batchRef) ?? 0) + 1);
    if (row.cap !== null) {
      for (const [bound, count] of [['maxPerDay', 'createdToday'], ['maxOpenPrs', 'openPrs']]) {
        if (!capValue(row.cap[bound]) || row.cap[bound] !== null && (!countValue(row.cap[count]) || row.cap[count] >= row.cap[bound])) {
          violations.push({ batchRef: row.batchRef, reason: 'invalid-cap-count', bound });
        }
      }
    }
  }
  for (const [batchRef, count] of opened) {
    if (count > 1) violations.push({ batchRef, reason: 'opening-count', count });
  }
  for (const pr of prs) {
    if (preventionHead.test(pr.ref) && Date.parse(pr.created) >= start && !opened.has(pr.ref)) {
      violations.push({ batchRef: pr.ref, reason: 'opening-count', count: opened.get(pr.ref) ?? 0 });
    }
  }
  return { status: violations.length ? 'fail' : 'pass', violations };
}

/** Proof only: admission counts every open ref, without this extraction overlap allowance. */
export function checkOpenSnapshot({ rows, maxOpenPrs } = {}) {
  if (!Array.isArray(rows) || rows.some(row => typeof row?.ref !== 'string')) return { status: 'incomplete', reason: 'bad-pr-row' };
  if (rows.length >= 100) return { status: 'incomplete', reason: 'page-full' };
  if (!countValue(maxOpenPrs)) return { status: 'incomplete', reason: 'bad-bound' };
  const open = [], groups = new Map();
  for (const { ref } of rows) {
    const match = preventionRef.exec(ref);
    if (!match) continue;
    if (open.includes(ref)) return { status: 'incomplete', reason: 'duplicate-ref' };
    open.push(ref);
    if (!groups.has(match[1])) groups.set(match[1], []);
    groups.get(match[1]).push(ref);
  }
  // Extraction preserves the base seq in every generation (card-batch-extract.mjs).
  const lineages = [...groups].filter(([, refs]) => refs.length >= 2).map(([seq, refs]) => ({ seq, refs }));
  const allowance = lineages.reduce((sum, lineage) => sum + lineage.refs.length - 1, 0);
  return { status: open.length <= maxOpenPrs + allowance ? 'pass' : 'fail', open, allowance, lineages };
}

/** Every spool disappearance must have admission or prune evidence over the whole window. */
export function checkSpoolAccounting({ heldRels, startRels, endRels, admittedRels, prunedRels } = {}) {
  const sets = [heldRels, startRels, endRels, admittedRels, prunedRels];
  if (sets.some(values => !(Array.isArray(values) || values instanceof Set) || [...values].some(value => typeof value !== 'string'))) {
    return { status: 'incomplete', reason: 'bad-spool-evidence' };
  }
  const retained = new Set(endRels), accounted = new Set([...admittedRels, ...prunedRels]);
  const missing = [...new Set([...heldRels, ...startRels])].filter(rel => !retained.has(rel) && !accounted.has(rel));
  return { status: missing.length ? 'fail' : 'pass', missing };
}
