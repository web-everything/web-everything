/** Exact-head, fail-closed R1035 admission for the clear-human CLI. */
import { parseReviewedSha, REVIEWED_SHA_MARKER } from './review-escalation.mjs';
import { isTrustedMarkerAuthor } from './marker-authorship.mjs';
import { parseAdvisories, trustedAdvisoryComments, labelNames } from './advisory-labels.mjs';
import { DECLARED_REQUIRED_STATUS_CHECKS } from './required-status-checks.mjs';
import { CONSTELLATION_REPOS } from './constellation-repos.mjs';

export const CLEAR_HUMAN_SECURITY_CHECKS = Object.freeze({
  [CONSTELLATION_REPOS.we.slug]: Object.freeze(['CodeQL']),
});
const fullSha = value => typeof value === 'string' && value.length === 40 && /^[a-f0-9]{40}$/i.test(value);
const holdCheck = /^(merge-gate|review-gate)$/i;
const validChecks = value => Array.isArray(value) && value.length > 0 && value.every(name =>
  typeof name === 'string' && name.trim() === name && name.length > 0 && name.length <= 200 && !holdCheck.test(name) && !/[\x00-\x1f\x7f]/.test(name));
// Evidence text never enters a refusal. Only bounded, inert check names are included.
const safeName = value => String(value).replace(/[^a-zA-Z0-9 .:/()_-]/g, '?').slice(0, 100);
// review-pr emits '?' for an unresolved endpoint. It is a legible unpinned
// review, never an acceptance record and never corrupt evidence.
const unpinnedBasis = body => /^Net basis: `(?:[a-f0-9]{40}|\?)\.\.(?:[a-f0-9]{40}|\?)`/im.test(body)
  && /^Net basis: `[^`]*\?[^`]*`/im.test(body);
const degradedBasis = body => /^⚠️ DEGRADED BASIS \(`[^`\r\n]+`\) — the net diff vs current main could not be resolved,/im.test(body);
const ADVISORY_SHAPE = /^(?:\*\*Verdict:\*\*|Net basis:|\*\*Advisory outcome:\*\*|(?:⚠️?[ \t]*)?DEGRADED BASIS)/im;

function readCheckRow(row) {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) return null;
  const prototype = Object.getPrototypeOf(row);
  if (prototype !== Object.prototype && prototype !== null) return null;
  const kind = row.__typename !== undefined ? row.__typename
    : row.name !== undefined ? 'CheckRun' : row.context !== undefined ? 'StatusContext' : null;
  if (kind === 'CheckRun') {
    if (typeof row.name !== 'string' || !row.name.trim() || row.context !== undefined || row.state !== undefined) return null;
    return { name: row.name, complete: row.status === 'COMPLETED', verdict: row.conclusion };
  }
  if (kind === 'StatusContext') {
    if (typeof row.context !== 'string' || !row.context.trim()
      || row.name !== undefined || row.status !== undefined || row.conclusion !== undefined) return null;
    return { name: row.context, complete: typeof row.state === 'string' && row.state !== '', verdict: row.state };
  }
  return null;
}

export function decideClearHumanGates({ repo, headSha, labels, comments, rollup, requiredChecks,
  securityChecks, codeScanning, redTeamClear, audit } = {}) {
  const missing = [];
  const head = fullSha(headSha) ? headSha.toLowerCase() : null;
  if (!head) missing.push('head: full 40-hex live head required');
  const labelsValid = Array.isArray(labels) && labels.every(label => {
    const name = typeof label === 'string' ? label : label?.name;
    return typeof name === 'string' && name.trim() === name && name.length > 0;
  });
  const names = labelsValid ? labelNames(labels) : [];
  if (!labelsValid) missing.push('review: labels unreadable');
  const commentsValid = Array.isArray(comments) && comments.every(comment => typeof comment?.body === 'string'
    && typeof (comment.author?.login ?? comment.user?.login) === 'string'
    && (comment.author?.login ?? comment.user?.login).trim());
  const markerComments = commentsValid ? comments.filter(isTrustedMarkerAuthor).filter(comment =>
    comment.body.match(new RegExp(`<!--\\s*${REVIEWED_SHA_MARKER}\\s*:`, 'gi'))) : [];
  if (!commentsValid) missing.push('review: comments unreadable');
  else if (trustedAdvisoryComments(comments).some(comment => ADVISORY_SHAPE.test(comment.body)
    && (typeof comment.createdAt !== 'string' || !Number.isFinite(Date.parse(comment.createdAt)))))
    missing.push('review: trusted advisory timestamp missing or invalid; obtain complete timestamped comments before retrying');
  else if (markerComments.some(comment => typeof comment.createdAt !== 'string' || !Number.isFinite(Date.parse(comment.createdAt))))
    missing.push('review: trusted reviewed-sha timestamp missing or invalid; obtain complete timestamped comments before retrying');
  else {
    const trusted = trustedAdvisoryComments(comments);
    // Include unparsable notes in chronology so a new bad note cannot expose an
    // older accept. A fresh exact-head review supersedes the bad/unpinned note.
    const notes = trusted.filter(comment => ADVISORY_SHAPE.test(comment.body))
      .map(comment => ({ comment, time: Date.parse(comment.createdAt) }));
    const top = notes.reduce((latest, note) => Math.max(latest, note.time), -Infinity);
    const tied = notes.filter(note => note.time === top);
    if (tied.length > 1)
      missing.push('review: trusted advisories share the newest timestamp; dispatch a fresh exact-head advisory review');
    const newest = tied.length === 1 ? tied[0] : undefined;
    const basisLines = newest?.comment.body.match(/^Net basis:[^\r\n]*/gim) ?? [];
    const newestVerdictLines = newest?.comment.body.match(/^\*\*Verdict:\*\*[^\r\n]*/gim) ?? [];
    // The shared parser accepts SHA prefixes and returns only the head.
    const basisBase = basisLines[0]?.match(/^Net basis: `([a-f0-9]+)\.\./i)?.[1];
    const malformed = newest && (parseAdvisories([newest.comment]).length !== 1 || basisLines.length !== 1 || newestVerdictLines.length !== 1
      || !fullSha(basisBase));
    if (malformed && !unpinnedBasis(newest.comment.body) && !degradedBasis(newest.comment.body))
      missing.push('review: malformed trusted advisory; dispatch an exact-head advisory review');
    const unpinnedNewest = !!newest && (unpinnedBasis(newest.comment.body) || degradedBasis(newest.comment.body));
    const advisory = !newest || malformed || unpinnedNewest ? undefined : parseAdvisories([newest.comment])[0];
    const advisoryAtHead = !!head && fullSha(advisory?.head) && advisory.head.toLowerCase() === head;
    // The shared parser's legacy fallback treats every non-changes verdict as accept.
    // Admission needs positive evidence instead; an outcome line, if present, owns the decision.
    const advisoryBody = advisory ? newest.comment.body : '';
    const outcomeLines = advisoryBody.match(/^\*\*Advisory outcome:\*\*[^\r\n]*/gim) ?? [];
    const verdictLines = advisoryBody.match(/^\*\*Verdict:\*\*[^\r\n]*/gim) ?? [];
    const advisoryAccepts = verdictLines.length === 1 && (outcomeLines.length
      ? outcomeLines.length === 1 && /^\*\*Advisory outcome:\*\*[ \t]+(?:accept|`accept`)(?:[ \t]*|[ \t]+—[^\r\n]*)$/i.test(outcomeLines[0])
      : /^\*\*Verdict:\*\*[ \t]+(?:accept|✅ pass — no blocking findings)[ \t]*$/i.test(verdictLines[0]));
    if (!advisoryAtHead) missing.push('review: newest trusted advisory must name the exact full head; dispatch an advisory review');
    const topMarkerTime = markerComments.reduce((latest, comment) => Math.max(latest, Date.parse(comment.createdAt)), -Infinity);
    const records = markerComments.filter(comment => Date.parse(comment.createdAt) === topMarkerTime).map(comment => ({
      count: comment.body.match(new RegExp(`<!--\\s*${REVIEWED_SHA_MARKER}\\s*:`, 'gi')).length,
      sha: parseReviewedSha([comment]),
    }));
    let reviewed = null;
    if (records.some(record => record.count !== 1 || record.sha === null))
      missing.push('review: malformed trusted reviewed-sha record; re-record acceptance at the exact head');
    else if (new Set(records.map(record => record.sha)).size > 1)
      missing.push('review: trusted reviewed-sha records share the newest timestamp with different heads; re-record acceptance at the exact head');
    else reviewed = records[0]?.sha ?? null;
    const accepted = !!head && fullSha(reviewed) && reviewed === head && names.includes('review:accepted');
    if (!accepted && !(advisoryAtHead && advisoryAccepts && advisory.outcome === 'accept' && names.includes('advisory:accepted')))
      missing.push('review: no full-head record with its live acceptance label');
  }
  if (redTeamClear !== true) missing.push('red team: clear not proven at the head; round-capped breaks require record-red-team-ruling');
  // Live protection includes review holds that this ceremony clears. Exclude only
  // exact hold names; preserve malformed entries for the fail-closed validation.
  if (Array.isArray(requiredChecks)) requiredChecks = requiredChecks.filter(name =>
    !(typeof name === 'string' && name.trim() === name && holdCheck.test(name)));
  const declared = DECLARED_REQUIRED_STATUS_CHECKS[repo];
  if (!validChecks(declared)) missing.push('CI: required checks undeclared');
  if (!validChecks(requiredChecks)) missing.push('CI: live required checks unreadable or invalid');
  const declaredSecurity = CLEAR_HUMAN_SECURITY_CHECKS[repo];
  if (!validChecks(declaredSecurity) || !validChecks(securityChecks)) missing.push('security evidence undeclared or invalid');
  const required = new Set([...(validChecks(declared) ? declared : []), ...(validChecks(requiredChecks) ? requiredChecks : []),
    ...(validChecks(declaredSecurity) ? declaredSecurity : []), ...(validChecks(securityChecks) ? securityChecks : [])]);
  if (!Array.isArray(rollup) || !rollup.length || rollup.length >= 100) missing.push('CI: rollup unreadable, empty or possibly truncated; obtain complete check evidence');
  else {
    const checks = rollup.map(readCheckRow);
    for (const check of checks) {
      if (!check) { missing.push('CI: malformed check row'); continue; }
      if (holdCheck.test(check.name)) continue;
      if (!check.complete || typeof check.verdict !== 'string'
        || !(required.has(check.name) ? check.verdict === 'SUCCESS' : ['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(check.verdict)))
        missing.push(`CI: ${safeName(check.name)} must be ${required.has(check.name) ? 'SUCCESS' : 'complete and successful, neutral or skipped'}`);
    }
    for (const name of required) if (!checks.some(check => check?.name === name)) missing.push(`CI: ${safeName(name)} missing`);
  }
  if (!Array.isArray(codeScanning)) missing.push('security: code-scanning open-alerts unreadable');
  else if (codeScanning.length) missing.push('security: open code-scanning alerts; resolve alerts before retrying');
  if (audit?.ok !== true || !head || audit?.record?.head !== head) missing.push('audit: exact-head canonical audit missing, unreadable or WEAKENED; run codex-audit or record an exact-ref ruling');
  return { ok: missing.length === 0, missing };
}
