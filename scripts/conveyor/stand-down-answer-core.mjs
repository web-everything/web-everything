/** Operator ceremony record for we:scripts/conveyor/stand-down-answer.mjs. Pure readers. */
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { readStoredRedTeamStatus, sealedStatusPath } from '../lib/red-team-sealed-status.mjs';
import { AUTOMATION_LOGINS, OPERATOR_LOGINS, isTrustedMarkerAuthor } from '../lib/marker-authorship.mjs';
import { standDownComments, standDownHead, isStandDownSuperseded, isLoadFlakeStandDown } from './stand-down.mjs';
import { rearmWindow, REARM_COMMENT_MARKER, NO_CHANGE_COMMENT_MARKER } from './rearm-review.mjs';
import { isAdvisoryMechanismStandDownSuperseded } from './advisory-fix-mark.mjs';

export const OPERATOR_ANSWER_MARKER = '<!-- conveyor-stand-down-answer:v1 -->';

/** Bind an inclusive span of normalized node ids and exact bodies, never display metadata. */
export function releaseSpanDigest(comments, from, to) {
  if (!Array.isArray(comments) || !Number.isSafeInteger(from) || !Number.isSafeInteger(to)
    || from < 0 || from > to || to >= comments.length) return null;
  try {
    const span = comments.slice(from, to + 1);
    for (const c of span) if (c?.id == null || typeof c.body !== 'string') return null;
    return createHash('sha256').update(JSON.stringify(span.map(c => [String(c.id), c.body]))).digest('hex');
  } catch { return null; } // Unreadable span is never approval evidence.
}

/** The writer and hold readers use exactly the same eligibility bounds. */
export function legacyReleaseCandidates(comments, { candidateIndices, targetIndex, answer, headRefOid, headChangedAt } = {}) {
  if (!Array.isArray(comments) || !Array.isArray(candidateIndices) || !Number.isSafeInteger(targetIndex)
    || targetIndex < 0 || targetIndex >= comments.length) return [];
  return [...new Set(candidateIndices)].filter(i => Number.isSafeInteger(i) && i >= 0 && i < targetIndex)
    .sort((a, b) => a - b).map(index => legacyReleaseRow(comments, index, { targetIndex, answer, headRefOid, headChangedAt }));
}

export function legacyReleaseRow(comments, index, { targetIndex, answer, headRefOid, headChangedAt } = {}) {
  const row = { id: null, index, eligible: false, why: 'unreadable', digest: null };
  try {
    if (!Array.isArray(comments) || !Number.isSafeInteger(index) || !Number.isSafeInteger(targetIndex)
      || index < 0 || index >= targetIndex || targetIndex >= comments.length) return row;
    const legacy = comments[index], target = comments[targetIndex];
    const trusted = c => isTrustedMarkerAuthor({ ...c, viewerDidAuthor: false });
    row.id = legacy.id == null ? null : String(legacy.id);
    row.digest = releaseSpanDigest(comments, index, targetIndex);
    if (!trusted(legacy) || legacy.id == null || !isTerminalStandDown(legacy) || standDownHead(legacy.body) !== null) row.why = 'unbound';
    else if (typeof headRefOid !== 'string' || !/^[a-f0-9]{40}$/i.test(headRefOid)
      || !Number.isFinite(Date.parse(headChangedAt)) || !Number.isFinite(Date.parse(legacy.createdAt))
      || Date.parse(headChangedAt) > Date.parse(legacy.createdAt)) row.why = 'head-evidence';
    else {
      const claim = rearmWindow(comments.slice(0, index + 1)).claims.at(-1);
      const targetHead = standDownHead(target.body);
      if (typeof claim !== 'string' || !headRefOid.toLowerCase().startsWith(claim.toLowerCase())) row.why = 'raised-at-head';
      else if (!isNoCodeRearmAnswer(answer) || typeof answer.head !== 'string' || !/^[a-f0-9]{40}$/i.test(answer.head)
        || answer.head.toLowerCase() !== headRefOid.toLowerCase() || answer.standDownId !== String(target.id)
        || !trusted(target) || !isTerminalStandDown(target) || !targetHead || targetHead.length < 7
        || !headRefOid.toLowerCase().startsWith(targetHead.toLowerCase())) row.why = 'answer';
      else if (comments.slice(index + 1, targetIndex).some(c => parseOperatorAnswer(c) || parseStandDownRelease(c) || (trusted(c) && (
        /^\s*🔒 conveyor fix-begin — fix claim held/.test(c.body)
        || /^\s*(?:✅|🔁)\s+(?:human\s+)?review\s+[—-]/i.test(c.body)
        || [REARM_COMMENT_MARKER, NO_CHANGE_COMMENT_MARKER].some(m => c.body?.trimStart().startsWith(m))
        || parseNoCodeRearmReceipt(c) || (isTerminalStandDown(c) && standDownHead(c.body) !== null))))) row.why = 'between';
      else row.why = row.digest === null ? 'digest' : null;
    }
    row.eligible = row.why === null;
  } catch { row.why = 'unreadable'; row.eligible = false; }
  return row;
}

export const RELEASE_MARKER = '<!-- conveyor-stand-down-release:v1 -->';

export function buildStandDownRelease({ answerId, answerDigest, standDownId, releases, head, reason, actor, channel }) {
  const idValid = id => typeof id === 'string' && /^[\w=-]+$/.test(id) && !/[\r\n]/.test(id);
  const digestValid = digest => typeof digest === 'string' && digest.length === 64 && /^[a-f0-9]{64}$/i.test(digest);
  if (!idValid(answerId) || !idValid(standDownId) || answerId === standDownId) throw Error('invalid release answer or stand-down id');
  if (!digestValid(answerDigest)) throw Error('invalid release answer digest');
  if (!Array.isArray(releases) || releases.length < 1 || releases.length > 20
    || Array.from(releases).some(r => !idValid(r?.id) || r.id === standDownId || !digestValid(r.digest))
    || new Set(releases.map(r => r.id)).size !== releases.length) {
    throw Error('release requires 1-20 unique earlier ids with sha256 digests; preview the complete thread before retrying');
  }
  if (typeof head !== 'string' || head.length !== 40 || !/^[a-f0-9]{40}$/i.test(head)) throw Error('release head must be a 40-hex SHA');
  for (const [key, value] of Object.entries({ reason, actor, channel })) {
    if (typeof value !== 'string' || !value.trim()) throw Error(`${key} must be non-empty`);
  }
  if (!/^[\w-]+$/.test(actor) || /[\r\n]/.test(actor)) throw Error('actor must be a GitHub login');
  if (/[\r\n]/.test(channel)) throw Error('channel must be one line');
  const entries = releases.map(({ id, digest }) => ({ id, digest }));
  const record = Buffer.from(JSON.stringify({ answerId, answerDigest, standDownId, releases: entries, head, reason, actor, channel })).toString('base64');
  const escape = text => text.replace(/<!--/g, '&lt;!--').replace(/-->/g, '--&gt;');
  const quote = escape(reason).split('\n').map(line => `> ${line}`).join('\n');
  return `${RELEASE_MARKER}\n## Operator release — re-recorded stand-down\n\nRelayed on the operator's explicit instruction: @${actor}, via ${escape(channel)}.\nReleases earlier unbound stand-down(s) ${entries.map(r => `\`${r.id}\``).join(', ')} re-recorded by \`${standDownId}\`, under operator answer \`${answerId}\` (no code owed, head \`${head}\`). This does not clear review gates.\n\n${quote}\n\n<!-- conveyor-stand-down-release-record:${record} -->`;
}

export function parseStandDownRelease(comment) {
  try {
    if (!isTrustedMarkerAuthor({ ...comment, viewerDidAuthor: false })) return null;
    const login = String(comment?.author?.login ?? '').toLowerCase();
    if (![...AUTOMATION_LOGINS, ...OPERATOR_LOGINS].includes(login)) return null;
    const body = comment?.body;
    if (typeof body !== 'string' || !body.startsWith(`${RELEASE_MARKER}\n`)) return null;
    const match = body.match(/\n<!-- conveyor-stand-down-release-record:([A-Za-z0-9+/=]+) -->$/);
    if (!match) return null;
    const record = JSON.parse(Buffer.from(match[1], 'base64').toString('utf8'));
    return buildStandDownRelease(record) === body ? record : null;
  } catch { return null; } // Malformed or unreadable evidence never releases a hold.
}

/** Every parse-valid answer is a ruling boundary, even if its target no longer exists. */
export function noAnswerBetween(comments, from, to) {
  return !comments.slice(from + 1, to).some(c => parseOperatorAnswer(c));
}

/** Explicit approval binds the live span and answer content on every evaluation. */
export function isLegacyStandDownReleased(comments, index, evidence) {
  try {
    if (!Array.isArray(comments) || !Number.isSafeInteger(index) || index < 0 || index >= comments.length) return false;
    const ids = new Set();
    for (const comment of comments) {
      if (comment?.id == null || typeof comment.body !== 'string' || typeof comment.author?.login !== 'string'
        || !comment.author.login.trim() || ids.has(String(comment.id))) return false;
      ids.add(String(comment.id));
    }
    for (let i = index + 1; i < comments.length; i += 1) {
      const answer = parseOperatorAnswer(comments[i]);
      if (!isNoCodeRearmAnswer(answer)) continue;
      const named = namedStandDownIndex(comments, i, answer);
      if (named <= index) continue;
      const row = legacyReleaseRow(comments, index, { ...evidence, targetIndex: named, answer });
      if (!row.eligible) continue;
      const answerDigest = createHash('sha256').update(comments[i].body).digest('hex');
      for (let r = i + 1; r < comments.length; r += 1) {
        const release = parseStandDownRelease(comments[r]);
        if (release?.answerId === String(comments[i].id) && release.answerDigest === answerDigest
          && release.standDownId === answer.standDownId && release.head.toLowerCase() === answer.head.toLowerCase()
          && noAnswerBetween(comments, i, r)
          && release.releases.some(entry => entry.id === row.id && entry.digest === row.digest)) return true;
      }
    }
  } catch { return false; }
  return false;
}

/**
 * #3850 (live 2026-10-04) — STRUCTURED DISPOSITIONS. An answer that rules the PR itself should not land (e.g.
 * "close as superseded") is not a repair: handed to an LLM fixer as free text, fix-3850 read it as "delete the
 * card's files" and was (rightly) denied `git rm`/AGENTS.md edits, ending `blocked-on-infra` with the PR open.
 * `close-superseded` is executed mechanically by the conveyor, without dispatching a fixer.
 * `rearm-review` explicitly permits an unchanged-head rearm after the operator rules no code is owed.
 */
export const DISPOSITIONS = Object.freeze(['close-superseded', 'rearm-review']);

/**
 * The disposition an answer carries: the explicit record field, or — for an answer recorded before the field
 * existed — a reason that OPENS with exactly "close as superseded" / "close this PR as superseded" and then ends
 * the clause (`:` `.` `—` `;` `,` or the end of the text). A DESTRUCTIVE action is never read out of looser prose:
 * "Supersedes the earlier ruling — keep the PR", "Supersede the old implementation with …" and "Close issue #123
 * as superseded; continue this repair" all name some OTHER object or ask for continued work, so they infer
 * nothing (an operator who means it uses `--disposition=close-superseded`).
 * @param {{disposition?: string, reason?: string}|null} answer
 * @returns {string|null}
 */
export function answerDisposition(answer) {
  if (!answer) return null;
  if (DISPOSITIONS.includes(answer.disposition)) return answer.disposition;
  const head = String(answer.reason ?? '').trim().toLowerCase();
  return /^close(?: (?:this|the) (?:pr|pull request))? as superseded\s*(?:[:.,;—–-]|$)/.test(head)
    && !/\b(?:continue|keep|retain|but|however|instead)\b/.test(head) ? 'close-superseded' : null;
}

export function buildOperatorAnswer({ standDownId, reason, actor, channel, disposition, supersedes, noCodeOwed, head }) {
  for (const [key, value] of Object.entries({ standDownId, reason, actor, channel })) {
    if (typeof value !== 'string' || !value.trim()) throw new Error(`${key} must be non-empty`);
  }
  if (disposition !== undefined && !DISPOSITIONS.includes(disposition)) {
    throw new Error(`disposition must be one of: ${DISPOSITIONS.join(', ')}`);
  }
  if (noCodeOwed !== undefined && (typeof noCodeOwed !== 'boolean' || disposition !== 'rearm-review')) {
    throw new Error('noCodeOwed must be boolean and is only valid with --disposition=rearm-review');
  }
  if (head !== undefined && (noCodeOwed !== true || typeof head !== 'string' || !/^[0-9a-f]{40}$/i.test(head))) {
    throw new Error('head must be a 40-hex SHA and is only valid with noCodeOwed=true');
  }
  if (!/^[\w=-]+$/.test(standDownId) || /[\r\n]/.test(standDownId)) throw new Error('invalid stand-down comment id');
  if (supersedes !== undefined && (disposition !== 'rearm-review' || (!/^[\w=-]+$/.test(String(supersedes)) || /[\r\n]/.test(String(supersedes))))) {
    throw new Error('supersedes is only valid with --disposition=rearm-review and a comment id');
  }
  if (!/^[\w-]+$/.test(actor)) throw new Error('actor must be a GitHub login');
  if (/[\r\n]/.test(channel)) throw new Error('channel must be one line');
  // Encode the record separately so arbitrary operator prose cannot manufacture another marker.
  const record = Buffer.from(JSON.stringify({ standDownId, reason, actor, channel, ...(disposition ? { disposition } : {}), ...(supersedes !== undefined ? { supersedes } : {}), ...(noCodeOwed !== undefined ? { noCodeOwed } : {}), ...(head !== undefined ? { head } : {}) })).toString('base64');
  const surface = channel.replace(/<!--/g, '&lt;!--').replace(/-->/g, '--&gt;');
  const quote = reason.replace(/<!--/g, '&lt;!--').replace(/-->/g, '--&gt;').split('\n').map((line) => `> ${line}`).join('\n');
  const dispositionText = disposition === 'rearm-review'
    ? 'operator ruled no code is owed; review may be re-armed on the unchanged head'
    : 'executed mechanically by the conveyor; no fix agent is dispatched.';
  return `${OPERATOR_ANSWER_MARKER}\n## Operator answer — ruling to implement\n\nRelayed on the operator's explicit instruction: @${actor}, via ${surface}.\nSupersedes stand-down comment \`${standDownId}\`. This answers the escalation; it does not clear review gates.\n${supersedes !== undefined ? `Supersedes the earlier operator answer \`${supersedes}\` (stand-down still unaddressed after it).\n` : ''}\n${quote}\n\n${noCodeOwed !== undefined ? `**No code owed:** \`${noCodeOwed}\`\n\n` : ''}${disposition ? `**Disposition:** \`${disposition}\` — ${dispositionText}\n\n` : ''}<!-- conveyor-stand-down-answer-record:${record} -->`;
}

export function parseOperatorAnswer(comment) {
  // Require the actual posting principal, never a body assertion or viewerDidAuthor alone.
  const login = String(comment?.author?.login ?? '').toLowerCase();
  if (![...AUTOMATION_LOGINS, ...OPERATOR_LOGINS].includes(login)) return null;
  const body = comment?.body;
  if (typeof body !== 'string' || !body.startsWith(`${OPERATOR_ANSWER_MARKER}\n`)) return null;
  const match = body.match(/\n<!-- conveyor-stand-down-answer-record:([A-Za-z0-9+/=]+) -->$/);
  if (!match) return null;
  try {
    const record = JSON.parse(Buffer.from(match[1], 'base64').toString('utf8'));
    return buildOperatorAnswer(record) === body ? record : null;
  } catch { return null; }
}

export function isTerminalStandDown(comment) { return isTerminal(comment); }

function isTerminal(comment) {
  // A legacy load-flake hold is no longer a terminal stand-down, but an operator can still answer (end) it by id.
  return standDownComments([comment]).length > 0 || (isTrustedMarkerAuthor(comment) && isLoadFlakeStandDown(comment));
}

export function operatorAnswerForStandDown(comments, index) {
  if (!Array.isArray(comments) || !isTerminal(comments[index]) || !comments[index].id) return null;
  const target = String(comments[index].id);
  for (let i = index + 1; i < comments.length; i += 1) {
    const answer = parseOperatorAnswer(comments[i]);
    if (answer?.standDownId === target) return answer;
  }
  return null;
}

/**
 * A stand-down is resolved by an operator answer that names it — or (#4522, live 2026-10-09) by a LATER answer
 * carrying a DISPOSITION, which rules the whole PR, not one question. #4522 had two stand-downs (a fixer's, then
 * supersede-watch's); the `close-superseded` answer named the latest, the earlier one stayed "unresolved", and
 * REFUSAL 1 (`stood-down`) fired before the disposition branch every tick, so the PR never closed. Since plateau
 * #220 (2026-10-10) any answer is NEWEST-WINS: it also resolves every terminal record at or before the one it names;
 * a disposition reaches every record before the answer. A stand-down posted AFTER the answer is untouched.
 */
export function isOperatorAnswerStandDownSuperseded(comments, index) {
  if (operatorAnswerForStandDown(comments, index) !== null) return true;
  if (!Array.isArray(comments) || !isTerminal(comments[index])) return false;
  for (let i = index + 1; i < comments.length; i += 1) {
    const answer = parseOperatorAnswer(comments[i]);
    if (!answer) continue;
    const named = namedStandDownIndex(comments, i, answer);
    if (named < 0) continue;
    // NEWEST WINS (live plateau #220, 2026-10-10): an answer to a stand-down also answers every terminal record at
    // or before it — the operator answered the newest question the PR was blocked on, and an older record left
    // standing would refuse `stood-down` forever. A disposition rules the whole PR, so it reaches every record
    // before the answer. A record posted AFTER the named one (a newer question the operator has not seen) stays.
    // `rearm-review` rules only the stand-down it names: it never reaches a newer or older unnamed record.
    const disposition = answerDisposition(answer);
    if (disposition === 'rearm-review' ? index === named : (index <= named || disposition)) return true;
  }
  return false;
}

/** Index of the terminal comment `answer` (at `comments[i]`) names, before it on this thread; -1 when none. */
function namedStandDownIndex(comments, i, answer) {
  for (let j = i - 1; j >= 0; j -= 1) {
    const c = comments[j];
    if (isTerminal(c) && c.id != null && String(c.id) === answer.standDownId) return j;
  }
  return -1;
}

/** Does `answer` (at `comments[i]`) name a terminal comment that precedes it on this thread? */
function answersEarlierStandDown(comments, i, answer) {
  return namedStandDownIndex(comments, i, answer) >= 0;
}

/**
 * `createdAt` of the latest operator answer that answers a stand-down before it, or null. Retry counters that a
 * stand-down caps (the load-flake reverify attempts) restart from here: the operator's answer IS the human step the
 * cap asked for, so counting the attempts made before it would exhaust the very first retry it ordered (live
 * plateau #220: answered at 12:16Z, re-dispatched, then "Retry cap reached" at 12:37Z on 3 pre-answer attempts).
 * @param {Array<object>|null|undefined} comments - oldest first.
 * @returns {string|null}
 */
export function latestOperatorAnswerAt(comments) {
  if (!Array.isArray(comments)) return null;
  for (let i = comments.length - 1; i >= 0; i -= 1) {
    const answer = parseOperatorAnswer(comments[i]);
    if (answer && answersEarlierStandDown(comments, i, answer)) return comments[i]?.createdAt ?? null;
  }
  return null;
}

export function latestUnresolvedStandDown(comments) {
  if (!Array.isArray(comments)) throw new Error('PR comments were not returned');
  for (let i = comments.length - 1; i >= 0; i -= 1) {
    if (isTerminal(comments[i]) && !isStandDownSuperseded(comments, i)
      && !isAdvisoryMechanismStandDownSuperseded(comments, i)
      && !isOperatorAnswerStandDownSuperseded(comments, i)) return comments[i];
  }
  return null;
}

export function latestOperatorAnswer(comments) {
  if (!Array.isArray(comments)) return null;
  for (let i = comments.length - 1; i >= 0; i -= 1) {
    const answer = parseOperatorAnswer(comments[i]);
    if (answer && answersEarlierStandDown(comments, i, answer)) return answer;
  }
  return null;
}

export function withOperatorAnswer(prompt, answer) {
  if (!answer) return prompt;
  // #3850 — closing as superseded is never a fixer's job (reconcile-core routes it before any dispatch). Belt-and-braces
  // for a prompt that still carries one: say so, and forbid the file deletion fix-3850 attempted.
  if (answerDisposition(answer) === 'close-superseded') {
    return `# Operator ruling — DISPOSITION \`${answerDisposition(answer)}\` (conveyor-executed)\n\nThe operator ruled this PR should not land (verbatim: ${answer.reason}). The conveyor closes it mechanically. Do NOT delete, revert or edit files to implement this; stop and report.\n\n${prompt}`;
  }
  return `# Operator ruling — implement this answer to the stand-down\n\nRelayed on @${answer.actor}'s explicit instruction via ${answer.channel}.\nThe operator's answer, verbatim:\n\n${answer.reason}\n\nApply this ruling to the escalated question. Review gates remain in force. Escalate any remaining conflict with the goal or ratified decisions; do not infer permission to change lifecycle fields.\n\n${prompt}`;
}

/** #3850 — the marker on the conveyor's own superseded-close comment (posted by the promote-draft pass). */
export const CLOSE_SUPERSEDED_MARKER = '<!-- conveyor-close-superseded:v1 -->';

/**
 * #3850 — has the latest operator answer's `close-superseded` ALREADY been executed? True when a trusted
 * {@link CLOSE_SUPERSEDED_MARKER} comment postdates the latest answer comment. Without it a PR a human reopens
 * (to rescue its card, say) is re-planned `close-superseded` — and re-closed with another comment — every tick
 * until someone deletes the answer. A NEW answer posted after the marker is a fresh ruling and plans again.
 * @param {Array<object>|null|undefined} comments - oldest first, as `gh pr view --json comments` returns them.
 * @returns {boolean}
 */
export function isCloseSupersededExecuted(comments) {
  if (!Array.isArray(comments)) return false;
  // The SAME "latest answer" the planner acts on (`latestOperatorAnswer`: it must answer a stand-down that
  // precedes it) — a stray well-formed answer naming no stand-down must not move the boundary.
  let answerAt = -1;
  for (let i = comments.length - 1; i >= 0; i -= 1) {
    const answer = parseOperatorAnswer(comments[i]);
    if (answer && answersEarlierStandDown(comments, i, answer)) { answerAt = i; break; }
  }
  if (answerAt < 0) return false;
  return comments.slice(answerAt + 1).some((c) => isTrustedMarkerAuthor(c) && typeof c?.body === 'string'
    && c.body.trimStart().startsWith(CLOSE_SUPERSEDED_MARKER));
}

/** A no-code ruling is consumed mechanically, never passed to a fixer. */
export function isNoCodeRearmAnswer(answer) {
  return answerDisposition(answer) === 'rearm-review' && answer.noCodeOwed === true;
}

export function NO_CODE_REARM_RECEIPT(answerId, head) {
  if (typeof answerId !== 'string' || !/^[\w=-]+$/.test(answerId) || /[\r\n]/.test(answerId)
    || typeof head !== 'string' || head.length !== 40 || !/^[a-f0-9]{40}$/i.test(head)) throw Error('invalid no-code rearm receipt');
  return `<!-- no-code-rearm answer=${answerId} head=${head} -->`;
}

export function parseNoCodeRearmReceipt(comment) {
  if (!isTrustedMarkerAuthor(comment)) return null;
  const match = /^<!-- no-code-rearm answer=([\w=-]+) head=([a-f0-9]{40}) -->$/i.exec(comment?.body ?? '');
  return match ? { answerId: match[1], head: match[2] } : null;
}

/** An explicit replacement may retry a receipted failure, never reopen a completed or newer window. */
export function noCodeRearmWindowHonours(comments, answer, headRefOid) {
  let beforeAt = comments.length;
  let candidate = answer;
  // Walk backwards through explicit replacements; every link must have its own trusted receipt.
  // Indices strictly decrease; replay the root window once instead of rescanning it for every retry.
  while (isNoCodeRearmAnswer(candidate) && candidate.supersedes) {
    let priorAt = -1, prior;
    for (let i = beforeAt - 1; i >= 0; i--) {
      const parsed = parseOperatorAnswer(comments[i]);
      if (parsed && answersEarlierStandDown(comments, i, parsed)) { priorAt = i; prior = parsed; break; }
    }
    if (priorAt < 0 || !isNoCodeRearmAnswer(prior)
      || String(comments[priorAt].id) !== candidate.supersedes || prior.standDownId !== candidate.standDownId) break;
    const between = comments.slice(priorAt + 1, beforeAt);
    if (!between.some(c => {
      const receipt = parseNoCodeRearmReceipt(c);
      return receipt?.answerId === candidate.supersedes && receipt.head.toLowerCase() === headRefOid?.toLowerCase();
    })) break;
    if (between.some(c => isTrustedMarkerAuthor(c) && (
      isTerminal(c) || /^\s*🔒 conveyor fix-begin — fix claim held/.test(c.body)
      || /^\s*🔁\s+(?:human\s+)?review\s+[—-]\s+changes requested/i.test(c.body)
      || [REARM_COMMENT_MARKER, NO_CHANGE_COMMENT_MARKER].some(m => c.body?.trimStart().startsWith(m))))) break;
    candidate = prior;
    beforeAt = priorAt;
  }
  return rearmWindow(comments.slice(0, beforeAt)).wouldHonour(candidate);
}

/** Absence is evidence only in a readable, populated store using the writers' exact path. */
export function readNoCodeRedTeamStatus({ repo, pr, head, env = process.env, listDir = readdirSync, read = readStoredRedTeamStatus } = {}) {
  const unreadable = why => ({ unreadable: true, why });
  if (typeof repo !== 'string' || !/^[\w.-]+\/[\w.-]+$(?![\s\S])/.test(repo)
    || !['number', 'string'].includes(typeof pr) || !Number.isSafeInteger(Number(pr)) || !/^[1-9]\d*$(?![\s\S])/.test(String(pr))
    || typeof head !== 'string' || head.length !== 40 || !/^[0-9a-f]{40}$/.test(head)) return unreadable('identity');
  let path, listing;
  try {
    path = sealedStatusPath({ repo, pr, head }, env);
    listing = listDir(dirname(path));
  } catch { return unreadable('store unreadable'); }
  if (!Array.isArray(listing) || !listing.every(name => typeof name === 'string')) return unreadable('store unreadable');
  if (!listing.some(name => name.endsWith('.json'))) return unreadable('store empty');
  if (!listing.includes(basename(path))) return null;
  try {
    const status = read({ repo, pr, head, env });
    if (status === null) return unreadable('status vanished');
    return status && typeof status === 'object' && !Array.isArray(status) ? status : unreadable('read failed');
  } catch { return unreadable('read failed'); }
}

/** A pending label may precede acceptance; only complete evidence can distinguish that state. */
export function redTeamPendingBlocksNoCodeRearm({ labels, comments, headRefOid, redTeamStatus } = {}) {
  const held = reason => ({ blocks: true, reason });
  if (!Array.isArray(labels) || !labels.every(l => typeof l === 'string')
    || !Array.isArray(comments) || !comments.every(c => typeof c?.body === 'string')
    || typeof headRefOid !== 'string' || headRefOid.length !== 40 || !/^[0-9a-f]{40}$/i.test(headRefOid)) {
    return held('red-team evidence unreadable');
  }
  if (labels.some(l => ['review:accepted', 'advisory:accepted', 'ready-to-merge', 'red-team:clear'].includes(l))) return held('red-team hold stands');
  for (const comment of comments) {
    if (!isTrustedMarkerAuthor(comment) || !(comment.author?.login ?? comment.user?.login)) continue;
    for (const match of comment.body.matchAll(/<!-- we:red-team-advisory pr=\d+ rev=([0-9a-f]{7,64}) -->/gi)) {
      if (headRefOid.toLowerCase().startsWith(match[1].toLowerCase())) return held('red-team hold stands');
    }
  }
  if (redTeamStatus === undefined) return { blocks: false, reason: null }; // Read-only planner.
  // INTENDED RELAXATION (NOCODE-REARM-PREACCEPT-REDTEAM-PENDING): pre-verdict pending admits only on a readable store with no file for this head
  if (redTeamStatus === null) return { blocks: false, reason: null };
  if (typeof redTeamStatus !== 'object' || redTeamStatus.unreadable === true) return held('red-team status unreadable');
  return held('red-team pass in flight');
}

/** Pure, fail-closed admission on complete evidence supplied by either caller. */
export function noCodeRearmPlan({ comments, labels, headRefOid, redTeamStatus } = {}) {
  const result = (state, why, answerId = null) => ({ state, answerId, why });
  if ((!Array.isArray(labels) || labels.includes('red-team:pending'))
    && (!Array.isArray(labels) || !labels.every(l => typeof l === 'string')
      || !Array.isArray(comments) || !comments.every(c => typeof c?.body === 'string')
      || typeof headRefOid !== 'string' || headRefOid.length !== 40 || !/^[0-9a-f]{40}$/i.test(headRefOid))) {
    return result('held', 'red-team evidence unreadable');
  }
  if (!Array.isArray(comments)) return result('held', 'comments unreadable');
  let answerAt = -1, answer;
  for (let i = comments.length - 1; i >= 0; i--) {
    const candidate = parseOperatorAnswer(comments[i]);
    if (candidate && answersEarlierStandDown(comments, i, candidate)) { answerAt = i; answer = candidate; break; }
  }
  if (!answer && comments.some(c => isNoCodeRearmAnswer(parseOperatorAnswer({ ...c, author: { login: OPERATOR_LOGINS[0] } })))) {
    return result('held', 'poster is not an operator or trusted relay');
  }
  if (!isNoCodeRearmAnswer(answer)) return result('none', 'no no-code ruling');
  const answerId = String(comments[answerAt].id ?? '');
  const held = why => result('held', why, answerId);
  if (!/^[\w=-]+$/.test(answerId) || /[\r\n]/.test(answerId)) return held('answer id unreadable');
  if (typeof headRefOid !== 'string' || headRefOid.length !== 40 || !/^[a-f0-9]{40}$/i.test(headRefOid)) return held('head unreadable');
  const ruledHead = standDownHead(comments[namedStandDownIndex(comments, answerAt, answer)].body);
  if (!Array.isArray(labels) || !labels.every(l => typeof l === 'string')) return held('labels unreadable');
  if (!labels.includes('review:changes')) return result('none', 'review:changes is gone', answerId);
  // A ruling only owns its original window. Later work/verdicts and pushes retire it for
  // ordinary planning, while the executor still refuses every result except `ready`.
  // Legacy headless answers were admitted before the ceremony required a pinned head.
  // Their latest trusted claim (or verdict) can retire them, never authorize a rearm.
  const legacyWindow = ruledHead ? null : rearmWindow(comments.slice(0, answerAt));
  const retirementHead = ruledHead ?? legacyWindow.claims?.at(-1) ?? legacyWindow.reviewedHead;
  if (retirementHead && !headRefOid.toLowerCase().startsWith(retirementHead.toLowerCase())) return result('none', 'ruling superseded by a changed head', answerId);
  const after = comments.slice(answerAt + 1).filter(isTrustedMarkerAuthor);
  if (after.some(c => /^\s*🔒 conveyor fix-begin — fix claim held/.test(c.body)
    || /^\s*🔁\s+(?:human\s+)?review\s+[—-]\s+changes requested/i.test(c.body))) {
    return result('none', 'ruling superseded by a later fix claim or changes verdict', answerId);
  }
  if (!ruledHead) return held('stand-down has no head; a fresh answer is needed');
  if (labels.includes('red-team:blocked')) return held('red-team hold stands');
  if (labels.includes('red-team:pending')) {
    const pending = redTeamPendingBlocksNoCodeRearm({ labels, comments, headRefOid, redTeamStatus });
    if (pending.blocks) return held(pending.reason);
  }
  if (!noCodeRearmWindowHonours(comments.slice(0, answerAt), answer, headRefOid)) return held('answer does not clear the rearm window');
  if (comments.indexOf(latestUnresolvedStandDown(comments)) > answerAt) return held('unanswered stand-down after answer');
  if (comments.some(c => parseNoCodeRearmReceipt(c)?.answerId === answerId)
    || after.some(c => [REARM_COMMENT_MARKER, NO_CHANGE_COMMENT_MARKER].some(m => c.body?.trimStart().startsWith(m)))) {
    return result('spent', 'the no-code ruling was already spent', answerId);
  }
  // Bound admission of a live rearm without reviving a retired or spent ruling.
  if (comments.length > 2000) return held('thread exceeds 2000 comments; operator must inspect the complete thread before a fresh answer');
  return result('ready', labels.includes('red-team:pending') && redTeamStatus === undefined
    ? 'ready; red-team status is re-read by the executor before any write' : 'operator ruled no code owed', answerId);
}
