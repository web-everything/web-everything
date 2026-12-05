/** Fixed, operator-delegated +1 exit grant. Pure; the ledger and issue are verified afresh by the IO shell. */
import { refuseDirectEntry } from '../lib/direct-entry-guard.mjs';
import { OPERATOR_LOGINS } from '../lib/marker-authorship.mjs';
import { EXIT_CONTINUE_REPO } from '../conveyor/standing-ruling-mark.mjs';
import {
  buildRoundExtensionComment, countGrantedRoundExtensions, countStandingRulingGrantRecords, exitContinueGrantRecords,
  exitContinueRowTime, MAX_TOTAL_ROUND_EXTENSIONS, roundExtensionGrants,
} from '../conveyor/round-extension-mark.mjs';
import { op } from './registry.mjs';
import { compute, effect } from './step-kinds.mjs';

export const EXTEND_ROUNDS_DELEGATED_OP = 'extend-rounds-delegated';
export const DELEGATED_ROUND_EXTENSION_EFFECT = 'github.delegated-round-extension';

export function delegatedGrantScope(read) {
  return { exitContinue: { ruling: read.ruling, ledger: read.ledger, uneditedComments: read.uneditedComments,
    headsOfPr: read.headsOfPr, liveHead: read.headRefOid } };
}

/** Replay first: a successful write can always retry its gate, even after a later CONTINUE. */
export function planDelegatedRoundExtension(read, input) {
  const { pr, head, setAt } = input;
  const comments = read?.comments;
  const records = exitContinueGrantRecords(comments);
  const scope = { repo: EXIT_CONTINUE_REPO, pr, standingRuling: delegatedGrantScope(read ?? {}) };
  const counted = roundExtensionGrants(comments, scope);
  for (const comment of records) {
    const matches = [...comment.body.matchAll(/^<!-- round-extension: (.+) -->$/gm)];
    if (matches.length !== 1) continue;
    let r;
    try { r = JSON.parse(matches[0][1]); } catch { continue; }
    const episode = `${EXIT_CONTINUE_REPO}#${pr}@${head}:exit:${setAt}:${r?.exitRuling?.valueSha256}`;
    if (r?.episode !== episode) continue;
    if (counted.some(g => g.index === comments.indexOf(comment))) return { alreadyGranted: true };
    throw new Error('extend-rounds-delegated refused: existing grant record is not counted');
  }
  const errors = [], row = read?.ledger?.authoritative, first = read?.ledger?.firstGrantable;
  const at = exitContinueRowTime(row?.setAt);
  const now = typeof read?.now === 'string' ? Date.parse(read.now) : NaN;
  if (!Number.isSafeInteger(pr) || pr <= 0) errors.push('pr must be a positive integer');
  if (typeof head !== 'string' || !/^[0-9a-f]{40}$/.test(head)) errors.push('head must be 40-hex');
  if (read?.state !== 'OPEN') errors.push('PR must be OPEN');
  if (head !== read?.headRefOid) errors.push('head does not match the live head');
  if (!read?.ruling || !new RegExp(`^${EXIT_CONTINUE_REPO}#[1-9]\\d*$`).test(read.ruling.id)
    || !OPERATOR_LOGINS.includes(read.ruling.author)) errors.push('no verified exit-continue standing ruling');
  if (read?.ledger?.ok !== true) errors.push(`ledger unreadable: ${read?.ledger?.why ?? 'invalid ledger'}`);
  if (!row || row.kind !== 'continue' || !/^[0-9a-f]{40}$/.test(row.head) || row.repo !== EXIT_CONTINUE_REPO || !at) errors.push('authoritative row is not grantable');
  if (row?.setAt !== setAt) errors.push('authoritative.setAt does not match input.setAt');
  if (row?.head !== head) errors.push('authoritative.head does not match input.head');
  if (!Array.isArray(comments) || !Array.isArray(read?.uneditedComments) || !Array.isArray(read?.headsOfPr)) errors.push('thread, edit history or head evidence unreadable');
  if (!read?.headsOfPr?.includes(head)) errors.push('head not proven to belong to this PR');
  if (records.length || (first && row && (first.index !== row.index || first.setAt !== row.setAt || first.valueSha256 !== row.valueSha256))) errors.push('lifetime delegated grant already used');
  if (!Number.isFinite(now)) errors.push('clock unreadable');
  else if (at && now > Date.parse(at) + 24 * 3600_000) errors.push('CONTINUE row older than 24 h');
  else if (at && now < Date.parse(at) - 5 * 60_000) errors.push('CONTINUE row outside posting window');
  const granted = countGrantedRoundExtensions(comments, { repo: EXIT_CONTINUE_REPO, pr })
    + countStandingRulingGrantRecords(comments, { repo: EXIT_CONTINUE_REPO, pr, kind: 'all' });
  if (granted + 1 > MAX_TOTAL_ROUND_EXTENSIONS) errors.push('10-round extension ceiling leaves no room');
  if (errors.length) throw new Error(`extend-rounds-delegated refused: ${errors.join('; ')}`);
  const record = { repo: EXIT_CONTINUE_REPO, pr, head, by: 1, actor: read.ruling.author, delegate: 'orchestrator',
    channel: 'delegated-exit-ruling', reason: row.value, at, standingRuling: read.ruling.id,
    exitRuling: { index: row.index, setAt: row.setAt, valueSha256: row.valueSha256 },
    episode: `${EXIT_CONTINUE_REPO}#${pr}@${head}:exit:${row.setAt}:${row.valueSha256}` };
  return { record, body: buildRoundExtensionComment(record) };
}

export function extendRoundsDelegatedOperation({ readExtensionContext } = {}) {
  if (typeof readExtensionContext !== 'function') throw new TypeError('extend-rounds-delegated: needs a readExtensionContext reader');
  return op(EXTEND_ROUNDS_DELEGATED_OP, {
    input: { pr: 'number', head: 'string', setAt: 'string', preview: { type: 'boolean', required: false, default: false } },
    verdictFrom: 'plan',
    read: compute({ reads: ['input.pr'], fn: view => readExtensionContext({ pr: view.input.pr }) }),
    plan: compute({ reads: ['findings.read', 'input.pr', 'input.head', 'input.setAt'], fn: view => planDelegatedRoundExtension(view.findings.read, view.input) }),
    write: effect({ reads: ['verdict', 'input.preview', 'input.pr', 'input.head', 'input.setAt'], effects: view => view.input.preview ? [] : [{
      type: DELEGATED_ROUND_EXTENSION_EFFECT, idempotent: false, payload: { ...view.verdict, input: { pr: view.input.pr, head: view.input.head, setAt: view.input.setAt } },
    }] }),
  });
}

refuseDirectEntry(import.meta.url, EXTEND_ROUNDS_DELEGATED_OP, 'node scripts/operations/run.mjs extend-rounds-delegated');
