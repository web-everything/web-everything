/** Merge-only carry: cross head-bound notes only for a clean two-parent merge of the accepted head
 * and origin/main's merge-base, with identical whitespace-sensitive patch, raw path/modes and manifest.
 * Formal reviews must be a readable list with no laterReviewHold, evaluated without an accept time.
 * Unknown evidence owes fresh review/red team. Carry consumes no round; dispatch is once/head/process. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { ensureCommitReadable } from './carry-equivalence.mjs';
import { parseReviewedSha, findAcceptVerdictComment, parseLatestHumanClearedSha, latestHumanClearanceSourceId } from './review-escalation.mjs';
import { latestAcceptRecord, isLaterVerdictBody, laterReviewHold } from './accept-carry-forward.mjs';
import { isTrustedMarkerAuthor, isAutomationAuthored, isOperatorAuthored, AUTOMATION_LOGINS } from './marker-authorship.mjs';
import { parseExitRulingMark, buildExitRulingMark } from '../conveyor/exit-ruling-mark.mjs';
import { parseMqFailureRoute, buildMqFailureRoute } from './mq-failure-route.mjs';
import { gateOutcomesForHead, parseRedTeamGateMarker, parseRedTeamComment, RED_TEAM_COMMENT_MARKER, redTeamResultCommentForHead, isPublishableRedTeamResult } from './red-team-gate.mjs';
import { parseVerdictCarriedMarker } from './review-verdict-carried-marker.mjs';
import { redTeamResultAccount, redTeamResultBreak, uncountedRedTeamResult } from './red-team-result-counts.mjs';
import { informationalProvenance } from './carried-provenance.mjs';
const HEX = /^[0-9a-f]{40}$/;
const gitReader = exec => (args, input) => String(exec('git', args, { encoding: 'utf8', input, timeout: 60_000, maxBuffer: 64 * 1024 * 1024 }));

/** IO sub-proof, separately testable even when the clean-tree check already refuses an edited merge. */
export function sameContribution({ exec, fromSha, toSha } = {}) {
  try {
    const git = gitReader(exec), patchId = contributionPatchId({ exec, sha: fromSha }), other = contributionPatchId({ exec, sha: toSha });
    if (!HEX.test(patchId ?? '') || !HEX.test(other ?? '') || patchId !== other) return { ok: false, reason: 'patch-id changed' };
    const bases = [fromSha, toSha].map(sha => git(['merge-base', 'origin/main', sha]).trim());
    if (!bases.every(base => HEX.test(base))) return { ok: false, reason: 'contribution base unreadable' };
    const raw = (sha, index, paths) => git(['diff', '--no-ext-diff', '--no-textconv', '--raw', '--no-abbrev', '-z', bases[index], sha, '--', ...paths]);
    const lists = [fromSha, toSha].map((sha, i) => raw(sha, i, ['.', ':(exclude).lane-manifest.json']).replace(/(:[0-7]{6} [0-7]{6}) [0-9a-f]{40} [0-9a-f]{40} /g, '$1 '));
    if (lists[0] !== lists[1]) return { ok: false, reason: 'path/mode/status changed' };
    if (raw(fromSha, 0, ['.lane-manifest.json']) !== raw(toSha, 1, ['.lane-manifest.json'])) return { ok: false, reason: 'lane manifest changed' };
    return { ok: true, patchId };
  } catch { return { ok: false, reason: 'contribution evidence unreadable; fresh review and red team owed' }; }
}

/** IO: one fetch, bounded reads, no throw. Git exit 1 from merge-tree means conflicts, never permission to carry. */
export function mergeOnlyMove({ exec, fromSha, toSha } = {}) {
  const refuse = reason => ({ ok: false, reason, fromSha, toSha });
  try {
    if (!HEX.test(fromSha ?? '') || !HEX.test(toSha ?? '')) return refuse('invalid move heads');
    const git = gitReader(exec); git(['fetch', 'origin', 'main']);
    const parents = git(['rev-list', '--parents', '-n', '1', toSha]).trim().split(/\s+/);
    if (parents.length !== 3 || parents[0] !== toSha || !parents.every(sha => HEX.test(sha))) return refuse('head is not a two-parent merge');
    if (parents[1] !== fromSha) return refuse('first parent differs from accepted head');
    const mainParent = parents[2];
    try { git(['merge-base', '--is-ancestor', mainParent, 'origin/main']); } catch { return refuse('main parent is not on origin/main'); }
    if (git(['merge-base', 'origin/main', toSha]).trim() !== mainParent) return refuse('merge-base differs from main parent');
    let tree;
    try { tree = git(['merge-tree', '--write-tree', fromSha, mainParent]).trim(); }
    catch (error) { return refuse(error?.status === 1 ? 'merge has conflicts' : error?.status === 129 ? 'git too old' : 'merge tree unreadable'); }
    if (!HEX.test(tree) || tree !== git(['rev-parse', `${toSha}^{tree}`]).trim()) return refuse('merge tree differs from clean merge');
    // The move already fetched main. Missing contribution objects must refuse rather than fetch again.
    const contribution = sameContribution({ exec: (file, args, options) => {
      if (args[0] === 'fetch') throw Error('merge-only move already fetched');
      return exec(file, args, options);
    }, fromSha, toSha });
    return contribution.ok ? { ...contribution, reason: 'proven merge-only head move', fromSha, toSha, mainParent } : refuse(contribution.reason);
  } catch { return refuse('merge-only evidence unreadable; fresh review and red team owed'); }
}

/** PURE: exact producer rendering, scope and trusted role; quoted or appended verdicts never qualify. */
export function isHeadBoundNote(comment, { oldHead, pr, repo } = {}) {
  if (!HEX.test(oldHead ?? '') || typeof comment?.body !== 'string') return false;
  const body = comment.body.replace(/\r\n/g, '\n'), exit = parseExitRulingMark(comment, { repo, pr });
  if (exit?.ok && exit.mark.head === oldHead && body === buildExitRulingMark(exit.mark)) return true;
  if (!isAutomationAuthored(comment) || isOperatorAuthored(comment)) return false;
  const route = parseMqFailureRoute({ comment, expected: { repo, pr, head: oldHead } });
  if (route && !route.stale && comment.body === buildMqFailureRoute(route)) return true;
  const fix = /^\*\*fix-run: codex repair unproductive on ([0-9a-f]{9})\*\*\n\n```text\n([^\r`]*)```\n\nThe next repair falls back to Claude\.$/.exec(comment.body);
  // Rows are checked one at a time: a repeated group over rows with several ": " backtracks exponentially.
  if (fix && fix[1] === oldHead.slice(0, 9)
    && (!fix[2] || fix[2].replace(/\n$/, '').split('\n').every(row => /^- [^\n]+: [^\n]{0,200}$/.test(row)))) return true;
  // Queue-removal prose has no head binding and may restate a live review hold.
  return false;
}

/** PURE: incomplete labels and formal-review evidence always hold the new carry path. */
export function mergeOnlyCarryAllowed({ labels, reviews } = {}) {
  const names = Array.isArray(labels) ? labels.map(label => typeof label === 'string' ? label : label?.name) : [];
  return Array.isArray(labels) && names.every(name => typeof name === 'string') && names.includes('review:accepted') && Array.isArray(reviews) && !laterReviewHold(reviews)
    && !names.some(name => (name.startsWith('review:') && name !== 'review:accepted') || name.startsWith('review-status:')
      || (name.startsWith('red-team:') && name !== 'red-team:clear') || name.startsWith('hold:'));
}

/** PURE: a merge-only carry cannot replace a pass, recovery, recorded result or unfinished carry. */
export function mergeOnlyCarryStateRefusal(state) {
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  if (!object(state) || !Object.hasOwn(state, 'status') || !Object.hasOwn(state, 'journal')) return 'red-team carry state unreadable; inspect stored evidence before carry';
  const { witness, evidence, status, journal } = state;
  if (!object(witness) || witness.ok === false || !object(witness.rawWriter)
    || !Object.hasOwn(witness.rawWriter, 'parsed')) return 'red-team recovery witness unreadable; inspect stored evidence before carry';
  if (witness.rawWriter.parsed !== null) return 'red-team recovery writer already exists; recover it before carry';
  if (!Array.isArray(witness.seats) || witness.seats.length || !object(witness.markers)
    || witness.markers.retry !== false || !Object.hasOwn(witness.markers, 'redispatch') || witness.markers.redispatch !== null)
    return 'red-team recovery evidence already exists or is unreadable; inspect before carry';
  if (!object(evidence) || evidence.ok === false) return evidence?.reason ?? 'red-team run evidence unreadable; inspect before carry';
  if (evidence.carryConflict || witness.carryEvidence?.carryConflict) return 'later review supersedes the carry';
  if (witness.carryEvidence?.ok === false) return witness.carryEvidence.reason ?? 'red-team carry evidence unreadable';
  if ((journal != null && (!object(journal) || journal.step !== 'done'))
    || (evidence.carry != null && (!object(evidence.carry) || evidence.carry.step !== 'done'))) return 'unfinished carry journal; recover it before carry';
  if (status != null || evidence.status != null) return 'red-team status already exists; recover it before carry';
  if (evidence.inFlight !== false || evidence.recorded !== false || evidence.seatRecorded !== false
    || ['queued', 'scheduled', 'completedRecorded', 'cleanRecorded'].some(key => evidence[key] !== undefined && evidence[key] !== false))
    return 'red-team work already exists or is unreadable; inspect run evidence before carry';
  return null;
}

/** IO: compare whitespace-sensitive net patches; missing objects get one fetch. Never throws. */
export function contributionPatchId({ exec, sha, base = 'origin/main' } = {}) {
  try {
    const git = gitReader(exec), boundedExec = (_file, args) => git(args);
    if (!ensureCommitReadable({ exec: boundedExec, sha }).ok || !ensureCommitReadable({ exec: boundedExec, sha: base }).ok) return null;
    const mb = git(['merge-base', base, sha]).trim();
    if (!HEX.test(mb)) return null;
    const diff = git(['diff', '--no-ext-diff', '--no-textconv', '--binary', mb, sha, '--', '.', ':(exclude).lane-manifest.json']);
    const id = git(['patch-id', '--verbatim'], diff).trim().split(/\s+/)[0];
    return HEX.test(id) ? id : null;
  } catch { return null; }
}

/** The carry asks the rule with the host's environment and with an empty one, as the merge queue does. */
const breakOf = parsed => redTeamResultBreak(parsed, { envs: [process.env, {}] });

/** One trusted comment as a red-team result, also when a carried-verdict envelope holds it. */
function asRedTeamResult(c, sha) {
  const carried = parseVerdictCarriedMarker(c.body);
  const body = carried?.toSha === sha && c.body.includes(RED_TEAM_COMMENT_MARKER)
    ? c.body.slice(c.body.indexOf(RED_TEAM_COMMENT_MARKER)) : c.body;
  return { c, body, parsed: parseRedTeamComment(body) };
}

/**
 * The results of head `sha`, and whether they forbid carrying the newest one. Both carries ask here (verdict and "not
 * required"), so the rule is one. Only results the merge queue would count travel: one edited result of this head, or
 * a newest "clean" that is not the red team app's, refuses. Unknown edit history (`unedited` missing) counts as edited.
 * A break recorded on the head (a finding the policy sends back, or one that cannot be read) is never left behind: only
 * the newest result may hold one, since it travels. Ruled or not is not judged here.
 */
export function redTeamResultsToCarry({ comments, pr, sha, unedited, redTeamAccount = redTeamResultAccount() } = {}) {
  const results = (Array.isArray(comments) ? comments : []).filter(isTrustedMarkerAuthor).map(c => asRedTeamResult(c, sha))
    .filter(x => x.parsed?.pr === Number(pr) && x.parsed.rev === sha);
  const latest = results.at(-1) ?? null;
  const known = new Set(Array.isArray(unedited) ? unedited : []);
  const uncounted = x => uncountedRedTeamResult(x.c, { broke: breakOf(x.parsed).sendsBack, unedited: known, redTeamAccount });
  const refused = results.some(x => uncounted(x) === 'edited') || Boolean(latest && uncounted(latest))
    || results.some(x => x.body !== latest.body && breakOf(x.parsed).holds);
  return { latest, refused };
}

/** PURE: a trusted accept survives only without a superseding verdict or unknown hold. */
export function findCarriableVerdict({ comments, headSha, pr, repo, move, unedited, redTeamAccount } = {}) {
  if (!HEX.test(headSha ?? '')) return null;
  const trusted = (Array.isArray(comments) ? comments : []).filter(isTrustedMarkerAuthor);
  const sha = parseReviewedSha(trusted);
  const gates = trusted.map(c => parseRedTeamGateMarker(c.body)).filter(m => m && m.rev === sha && (pr == null || m.pr === Number(pr)));
  const number = pr ?? gates.at(-1)?.pr ?? trusted.map(c => asRedTeamResult(c, sha)).find(x => x.parsed?.rev === sha)?.parsed.pr;
  const { latest: advisory, refused } = redTeamResultsToCarry({ comments: trusted, pr: number, sha, unedited, redTeamAccount });
  // A post-accept red team may still be running on the old head. Until it has
  // posted a record, moving the accept would strand any later old-head break.
  if ((!gates.length && !advisory) || refused) return null;
  // Only this carry path treats trusted, same-sha provenance as informational.
  // Keep every other comment for the shared approval guard, including untrusted holds.
  const verdictComments = (Array.isArray(comments) ? comments : []).filter(c => {
    if (move?.ok === true && move.fromSha === sha && move.toSha === headSha && isHeadBoundNote(c, { oldHead: sha, pr: number, repo })) return false;
    if (!isTrustedMarkerAuthor(c) || String(c?.body ?? '').split('\n').some(isLaterVerdictBody)) return true;
    return !informationalProvenance(c?.body, sha, number);
  });
  const record = latestAcceptRecord(verdictComments);
  if (!HEX.test(sha ?? '') || sha === headSha || !record || record.laterVerdict || record.laterBodyDerivedHold) return null;
  return { ...record, ...findAcceptVerdictComment(trusted, sha), sha,
    gateOutcomes: [...gateOutcomesForHead(trusted, number, sha)], advisory: advisory?.parsed ?? null, advisoryBody: advisory?.body ?? null };
}

/**
 * What a planned carry rests on: {@link findCarriableVerdict}'s answer and every trusted red-team record in the thread.
 * A carry is published only while a fresh read gives this same answer. Null when nothing can be carried, or when the
 * new head already has a result of its own.
 */
export function carryBasis({ comments, headSha, pr, repo, move, unedited, redTeamAccount } = {}) {
  const prior = findCarriableVerdict({ comments, headSha, pr, repo, move, unedited, redTeamAccount });
  if (!prior || redTeamResultCommentForHead(comments, pr, headSha)) return null;
  const records = comments.filter(c => isTrustedMarkerAuthor(c) && String(c.body ?? '').includes('<!-- we:red-team-')).map(c => c.body);
  return JSON.stringify([prior.sha, prior.advisoryBody, prior.gateOutcomes, records]);
}

/** PURE: no readable equal patch IDs means the original review path. */
export function decideRebaseVerdictCarry({ setting, prior, priorPatchId, headPatchId } = {}) {
  const carry = setting === 'on' && !!prior && HEX.test(priorPatchId ?? '') && HEX.test(headPatchId ?? '') && priorPatchId === headPatchId;
  return { carry, reason: carry ? 'identical whitespace-sensitive contribution patch' : 'no proven identical contribution to carry' };
}

export { buildVerdictCarriedMarker, parseVerdictCarriedMarker } from './review-verdict-carried-marker.mjs';

/** IO: env > review settings > off; invalid values fall through. */
export function resolveCarryAcrossRebase({ env = process.env, readFile = readFileSync } = {}) {
  const value = env?.WE_REVIEW_CARRY_ACROSS_REBASE;
  if (['on', 'off'].includes(value)) return { value, source: 'env' };
  try {
    const value = JSON.parse(readFile(join(dirname(fileURLToPath(import.meta.url)), '..', 'settings', 'review.json'), 'utf8'))?.carryAcrossRebase;
    if (['on', 'off'].includes(value)) return { value, source: 'settings' };
  } catch { /* default */ }
  return { value: 'off', source: 'default' };
}

/** IO: the rebase carry's env > tool > off chain; malformed explicit settings refuse. */
export function resolveMergeOnlyCarry({ env = process.env, readFile = readFileSync } = {}) {
  if (Object.hasOwn(env, 'WE_REVIEW_MERGE_ONLY_CARRY')) return { value: env.WE_REVIEW_MERGE_ONLY_CARRY === 'on' ? 'on' : 'off', source: 'env' };
  try {
    const value = JSON.parse(readFile(join(dirname(fileURLToPath(import.meta.url)), '..', 'settings', 'review.json'), 'utf8'))?.mergeOnlyCarry;
    if (['on', 'off'].includes(value)) return { value, source: 'settings' };
  } catch { /* unreadable settings refuse */ }
  return { value: 'off', source: 'default' };
}

/** PURE thread decision: an active clearance triggers carrying S's direct, completed result, never its acceptance. */
export function findClearedHeadCarriableVerdict({ comments, headSha, pr, unedited, redTeamAccount } = {}) {
  const refuse = reason => ({ carry: false, reason });
  if (!HEX.test(headSha ?? '') || !Array.isArray(comments)) return refuse('carry evidence unreadable');
  if (parseLatestHumanClearedSha(comments) !== headSha || latestHumanClearanceSourceId(comments) == null)
    return refuse('clearance not active on the live head');
  const stamps = comments.map(c => isTrustedMarkerAuthor(c)
    ? [...String(c?.body ?? '').matchAll(/<!--\s*reviewed-sha:\s*([0-9a-f]{7,40})\s*-->/gi)].map(m => m[1].toLowerCase()) : []);
  const i0 = stamps.findIndex(shas => shas.includes(headSha));
  if (i0 < 0 || stamps.slice(i0).flat().some(sha => sha !== headSha)) return refuse('another reviewed head after first acceptance');
  const prior = findCarriableVerdict({ comments: comments.slice(0, i0), headSha, pr, unedited, redTeamAccount });
  if (!prior) return refuse('no carriable source verdict before first acceptance');
  const record = latestAcceptRecord(comments);
  if (record?.sha !== headSha || record.laterVerdict || record.laterBodyDerivedHold) return refuse('live acceptance has a later verdict or hold');
  const source = redTeamResultCommentForHead(comments, pr, prior.sha);
  if (!source || source.carriedFrom !== undefined || source.commentIndex >= i0 || source.comment.id == null
    || source.comment.body !== prior.advisoryBody) return refuse('source result is not the original direct advisory');
  const parsed = source.parsed;
  if (parsed.findings.length || parsed.shapedLines.length || parsed.completedReview !== true || parsed.policyClear === true)
    return refuse('source is not a completed zero-finding review');
  if ([...gateOutcomesForHead(comments, pr, prior.sha)].some(outcome => outcome !== 'no-send-back')) return refuse('source gate does not permit carry');
  if (redTeamResultCommentForHead(comments, pr, headSha)) return refuse('live head already has a result');
  return { carry: true, prior: { ...prior, source } };
}

/** PURE: test the exact proposed envelope with the acceptance, clearance and publication readers. */
export function clearedHeadCarryPrecheck({ comments, reviews, pr, headSha, fromSha, body } = {}) {
  if (!Array.isArray(comments) || !Array.isArray(reviews) || typeof body !== 'string') return false;
  const probe = [...comments, { id: 'IC_cleared_head_carry_self_check', author: { login: AUTOMATION_LOGINS[0] }, body }];
  const record = latestAcceptRecord(probe, reviews);
  const result = redTeamResultCommentForHead(probe, pr, headSha);
  return record?.sha === headSha && !record.laterVerdict && !record.laterBodyDerivedHold
    && parseLatestHumanClearedSha(probe) === headSha && result?.carriedFrom === fromSha && isPublishableRedTeamResult(result?.parsed);
}

/** IO: env > review settings > off. The dark slice leaves the settings key absent. */
export function resolveCarryAcrossClearedHead({ env = process.env, readFile = readFileSync } = {}) {
  const value = env?.WE_REVIEW_CARRY_ACROSS_CLEARED_HEAD;
  if (['on', 'off'].includes(value)) return { value, source: 'env' };
  try {
    const value = JSON.parse(readFile(join(dirname(fileURLToPath(import.meta.url)), '..', 'settings', 'review.json'), 'utf8'))?.carryAcrossClearedHead;
    if (['on', 'off'].includes(value)) return { value, source: 'settings' };
  } catch { /* unreadable settings keep the carry off */ }
  return { value: 'off', source: 'default' };
}
