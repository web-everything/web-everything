/** Dead speculative run settlement. Contract: docs/agent/testing/red-team-dead-run-settle.md. */
import { openSync, fstatSync, readSync, closeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { recordRedTeamStatus, redTeamStatusDir } from './drain-red-team-evidence.mjs';
import { redTeamOwedFor } from './review-red-team-policy.mjs';
import { VERDICTS } from './jury-core.mjs';
const realHead = v => typeof v === 'string' && /^[0-9a-f]{40}$/i.test(v);
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const revOf = run => run?.findings?.read?.netBasis?.rev;
const MAX_BYTES = 4 * 1024 * 1024;
const message = e => String(e?.message ?? e).replace(/[\x00-\x1f\x7f-\x9f]/g, '').slice(0, 300);
const text = v => typeof v === 'string' && v.trim().length > 0;
const knownVerdict = v => Object.values(VERDICTS).includes(v);

export function readStatusSnapshot({ repo, pr, head, env }) {
  let fd;
  try {
    if (!text(repo) || !/^[\w.-]+\/[\w.-]+$/.test(repo) || !Number.isSafeInteger(pr) || pr <= 0 || !realHead(head)) throw Error('status key invalid');
    fd = openSync(join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`), 'r');
    const before = fstatSync(fd);
    if (!before.isFile() || before.size > MAX_BYTES) throw Error('status oversized or not a file; operator must inspect');
    // One extra byte detects growth without reading past the admitted size (at most MAX_BYTES + 1).
    const buffer = Buffer.allocUnsafe(before.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const n = readSync(fd, buffer, length, buffer.length - length, length);
      if (n === 0) break;
      length += n;
    }
    const bytes = buffer.subarray(0, length), after = fstatSync(fd);
    if (bytes.length > MAX_BYTES || before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs
      || bytes.length !== after.size) throw Error('status changed during snapshot; operator must inspect');
    const parsed = JSON.parse(bytes.toString('utf8'));
    if (!object(parsed) || parsed.repo !== repo || Number(parsed.pr) !== pr || parsed.head !== head
      || !['queued', 'running', 'finished', 'failed', 'skipped'].includes(parsed.status)
      || !(parsed.result == null || typeof parsed.result === 'string' || object(parsed.result))
      || revOf(parsed.loopPayload) !== head) throw Error('status identity, payload head or vocabulary unreadable');
    if (['queued', 'running'].includes(parsed.status)
      && (['host', 'pidNamespace', 'pidStart', 'startedAt', 'createdAt'].some(k => parsed[k] != null && !text(parsed[k]))
        || parsed.pid != null && (!Number.isSafeInteger(parsed.pid) || parsed.pid <= 0)
        || !['host', 'pidNamespace', 'pidStart', 'startedAt', 'createdAt'].some(k => text(parsed[k])))) throw Error('status owner shape unreadable');
    return { bytes, sha256: createHash('sha256').update(bytes).digest('hex'), parsed, statusAt: after.mtimeMs };
  } catch (error) {
    if (fd === undefined && error?.code === 'ENOENT') return null;
    return { unreadable: message(error) };
  }
  finally { if (fd !== undefined) closeSync(fd); }
}

const readStart = run => Date.parse(run?.stepTimings?.find(t => t?.step === 'read')?.startedAt);
const unfinished = run => !object(run.verdict) || run.pending != null || run.outcome === 'refused'
  || !Array.isArray(run.effects) || run.effects.some(e => ['pending', 'in-flight', 'refused'].includes(e?.status));
/** Pure proof. `runs` is a complete direct scan, never a newest-run hint. */
export function deadRunOwed({ snapshot, witness, head, labels, runs }) {
  const unknown = why => ({ owed: null, why });
  try {
    if (!realHead(head) || !snapshot?.parsed || !Array.isArray(labels) || !labels.every(text)) return unknown('unreadable evidence; operator must inspect');
    if (redTeamOwedFor(snapshot.parsed.loopPayload)
      || (witness && witness.ok !== false && witness.newest && redTeamOwedFor(witness.newest))
      || labels.includes('review:accepted')) return { owed: true };
    if (labels.includes('review:pending')) return unknown('review pending; operator must inspect');
    if (witness?.unfinishedReviewException === true || witness?.newest?.pending?.kind === 'confirm') {
      return unknown('review confirmation undecided; operator must inspect');
    }
    if (witness && witness.ok !== false && witness.newest && revOf(witness.newest) === head
      && object(witness.newest.verdict) && knownVerdict(witness.newest.verdict.verdict)) return { owed: false };
    const bounds = witness?.settleBounds, hit = bounds?.unfinishedHit;
    if (witness?.ok !== false || witness.reason !== 'review-unfinished' || bounds?.unfinishedUndecided !== false
      || Object.hasOwn(bounds, 'unreadBoundaryAt') || revOf(hit?.run) !== head || redTeamOwedFor(hit.run)
      || !knownVerdict(hit.run.verdict?.verdict) || !knownVerdict(hit.run.findings?.confirm)
      || hit.run.findings.confirm === 'accept') return unknown('review proof unknown; operator must inspect');
    if (!Array.isArray(runs) || !runs.length || runs.length > 400 || !text(hit.id) || !Number.isFinite(readStart(hit.run))) return unknown('direct run scan incomplete; operator must inspect');
    let matched = false;
    for (const run of runs) {
      if (!object(run) || run.op !== 'review-pr' || !object(run.input)) return unknown('direct run identity unreadable; operator must inspect');
      if (run.input.repo !== snapshot.parsed.repo || Number(run.input.pr) !== Number(snapshot.parsed.pr)) continue;
      if (!Number.isFinite(readStart(run))) return unknown('run start unreadable; operator must inspect');
      if (run.id === hit.id) {
        if (matched || JSON.stringify(run) !== JSON.stringify(hit.run)) return unknown('run changed during proof; operator must inspect');
        matched = true;
      } else if (readStart(run) >= readStart(hit.run) || unfinished(run)) return unknown('newer or unfinished review; operator must inspect');
    }
    return matched ? { owed: false } : unknown('unfinished run missing from scan; operator must inspect');
  } catch (error) { return unknown(`review proof unreadable: ${message(error)}; operator must inspect`); }
}

/** Conservative raw ps absence check: repo flags never exclude a process for this PR. */
function rawJobHold(psText, pr) {
  if (typeof psText !== 'string' || Buffer.byteLength(psText) > MAX_BYTES) return 'ps unreadable or oversized; operator must inspect processes';
  let processRows = 0;
  for (const line of psText.split('\n')) {
    if (!line.trim() || /^\s*PID\s+ELAPSED\s+COMMAND\s*$/.test(line)) continue;
    if (!/^\s*[1-9]\d*\s+(?:\d+-)?\d+(?::\d{2}){1,2}\s+\S/.test(line)) return 'ps rows unreadable; operator must inspect processes';
    processRows += 1;
    if (!/(?:^|[\s/])(review-job|review-extra-seats|review-loop-cli|fix-run|ci-heal|deliver-item-run|red-team-gate-apply)\.mjs(?=\s|$)/.test(line)) continue;
    const flags = [...line.matchAll(/(?:^|\s)--pr(?==|\s|$)/g)];
    const value = /(?:^|\s)--pr(?:=|\s+)([1-9]\d*)(?=\s|$)/.exec(line);
    if (flags.length !== 1 || !value || !Number.isSafeInteger(Number(value[1]))) return 'live job identity ambiguous; operator must inspect processes';
    if (Number(value[1]) === pr) return 'live job for PR';
  }
  return processRows ? null : 'ps unreadable: no process rows; operator must inspect processes';
}
export function planDeadRedTeamRun({ snapshot, ownerAlive, liveJobs, psText, labels, owed, nowMs,
  graceMs = 15 * 60_000, staleRunMs = 120 * 60_000 }) {
  const wait = reason => ({ kind: 'wait', reason });
  if (!snapshot?.parsed || snapshot.unreadable || !Number.isFinite(nowMs) || !Number.isFinite(snapshot.statusAt)
    || snapshot.statusAt > nowMs || !Number.isSafeInteger(graceMs) || graceMs <= 0
    || !Number.isSafeInteger(staleRunMs) || staleRunMs <= 0 || ![true, false, null].includes(ownerAlive)
    || !Array.isArray(liveJobs) || ![true, false, null].includes(owed?.owed)) return wait('unreadable settle evidence; operator must inspect');
  const processHold = rawJobHold(psText, Number(snapshot.parsed.pr));
  if (typeof psText !== 'string' || Buffer.byteLength(psText) > MAX_BYTES) return wait(processHold);
  if (!['queued', 'running'].includes(snapshot.parsed.status)) return { kind: 'none', reason: 'status already terminal' };
  if (processHold || liveJobs.some(j => !object(j) || !Number.isSafeInteger(Number(j.pr))
    || (Number(j.pr) === Number(snapshot.parsed.pr) && (j.repo == null || j.repo === snapshot.parsed.repo)))) return wait(processHold ?? 'live job for PR or unreadable job identity; operator must inspect');
  if (ownerAlive === true) return wait('owner live');
  const age = nowMs - snapshot.statusAt;
  if (age < graceMs) return wait('status within 15-minute grace');
  if (ownerAlive === null && age < staleRunMs) return wait('owner unknown, not stale');
  if (ownerAlive === null) return { kind: 'red-team-dead-run-unknown', reason: 'owner unknown; operator must inspect' };
  if (owed.owed === true) return { kind: 'red-team-dead-run-owed', reason: 'red team owed; operator must inspect existing recovery' };
  if (owed.owed === null) return { kind: 'red-team-dead-run-unknown', reason: owed.why ?? 'owed proof unknown; operator must inspect' };
  return owed?.owed === false ? { kind: 'settle', reason: 'dead owner, no live PR process, grace elapsed and red team not owed' }
    : wait('unreadable owed proof; operator must inspect');
}

export function settleDeadRedTeamRun({ repo, pr, head, snapshot, env,
  record = recordRedTeamStatus, readSnapshot = readStatusSnapshot }) {
  if (!realHead(head) || snapshot?.parsed?.repo !== repo || Number(snapshot?.parsed?.pr) !== pr
    || snapshot?.parsed?.head !== head || revOf(snapshot.parsed.loopPayload) !== head
    || !/^[0-9a-f]{64}$/.test(snapshot.sha256 ?? '')) throw Error('settle refused: snapshot identity or payload head unreadable');
  const outcome = record({ repo, pr, loopPayload: snapshot.parsed.loopPayload, status: 'finished', result: 'not-owed' },
    { env, expectedSha256: snapshot.sha256 });
  const after = readSnapshot({ repo, pr, head, env });
  if (after?.unreadable || after?.parsed?.head !== head || revOf(after?.parsed?.loopPayload) !== head
    || after?.parsed?.status !== 'finished' || after.parsed.result !== 'not-owed'
    || typeof outcome?.published !== 'boolean') throw Error('settle not confirmed');
  return { published: outcome.published };
}
