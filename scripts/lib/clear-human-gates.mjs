/** Pure, fail-closed evidence check for an operator's exact-head clearance.
 * Callers must supply complete live reads; this module performs no IO or writes.
 * Refusals retain the human hold and name the evidence the operator must refresh.
 */
import { isTrustedMarkerAuthor } from './marker-authorship.mjs';
import { DECLARED_REQUIRED_STATUS_CHECKS } from './required-status-checks.mjs';

const fullSha = value => typeof value === 'string' && /^[a-f0-9]{40}$/i.test(value)
  && value.length === 40;
const holdCheck = name => /^(?:merge-gate|review-gate)$/i.test(name) && !/\s/.test(name);
const validNames = names => Array.isArray(names) && names.length > 0
  && names.every(name => typeof name === 'string' && name.length > 0 && name.trim() === name);
const accept = value => /^(?:`accept`|accept|✅ pass)(?:$|\s+[—–-]\s+.+$)/i.test(value.trim());

/** `{ok, missing}` covers review, red team, CI, security, and test audit. */
export function decideClearHumanGates(input = {}) {
  const { repo, headSha, labels, comments, rollup, requiredChecks, securityChecks,
    codeScanning, redTeamClear, audit } = input;
  const missing = [];
  const head = fullSha(headSha) ? headSha.toLowerCase() : null;
  if (!head) missing.push('head: supply the full 40-hex current head');

  const commentsReadable = Array.isArray(comments) && comments.every(comment =>
    comment && typeof comment.body === 'string'
    && typeof (comment.author?.login ?? comment.user?.login) === 'string');
  if (!commentsReadable) missing.push('review: comments unreadable; refresh complete comments');
  const trusted = commentsReadable ? comments.filter(isTrustedMarkerAuthor) : [];
  const notes = trusted.filter(comment => /^Net basis:/im.test(comment.body) || /DEGRADED BASIS/i.test(comment.body));
  // The supplied complete comment list is chronological, including same-time posts.
  const newest = notes.at(-1)?.body ?? '';
  const basisLines = newest.split(/\r?\n/).filter(line => /^Net basis:/i.test(line));
  const bases = basisLines.map(line => line.match(/^Net basis: `([a-f0-9]{40}|\?)\.\.([a-f0-9]{40}|\?)`(?:$|\s)/i));
  const newestVerdictLines = newest.split(/\r?\n/).filter(line => /^\*\*Verdict:\*\*/i.test(line));
  const outcomes = newest.split(/\r?\n/).filter(line => /^\*\*Advisory outcome:\*\*/i.test(line));
  const degraded = /DEGRADED BASIS/i.test(newest);
  const malformed = !(degraded && basisLines.length === 0)
    && (!newest || bases.some(basis => !basis) || basisLines.length !== 1)
    || newestVerdictLines.length !== 1 || outcomes.length > 1;
  // Every basis must be pinned, even if a different line names the current head.
  // Producer '?' and degraded notes are understood evidence, but cannot clear a hold.
  const unpinnedNewest = bases.some(basis => !basis || !fullSha(basis[1]) || !fullSha(basis[2]))
    || /DEGRADED BASIS/i.test(newest);
  const exact = bases.some(basis => basis && basis[2].toLowerCase() === head);
  const advisoryReady = !(malformed || unpinnedNewest) && exact;
  const accepted = outcomes.length
    ? accept(outcomes[0].replace(/^\*\*Advisory outcome:\*\*/i, ''))
    : accept((newestVerdictLines[0] ?? '').replace(/^\*\*Verdict:\*\*/i, ''));
  const labelNames = Array.isArray(labels) ? labels.map(label => typeof label === 'string' ? label : label?.name) : [];
  const reviewed = head && trusted.some(comment => comment.body.split(/\r?\n/).some(line =>
    /^<!-- reviewed-sha: [a-f0-9]{40} -->$/i.test(line)
    && line.slice(19, 59).toLowerCase() === head));
  if (!advisoryReady || !(labelNames.includes('review:accepted') && reviewed
    || labelNames.includes('advisory:accepted') && accepted)) {
    missing.push('review: no full-head record; obtain a trusted current-head review');
  }
  if (malformed) missing.push('advisory: malformed trusted advisory; post a complete replacement');
  if (!advisoryReady) missing.push('advisory: newest trusted advisory must name the exact full head with a resolved basis');

  if (redTeamClear !== true) missing.push('red team: run record-red-team-ruling for the current head');

  const declared = Object.hasOwn(DECLARED_REQUIRED_STATUS_CHECKS, repo ?? '')
    ? DECLARED_REQUIRED_STATUS_CHECKS[repo] : null;
  if (!declared) missing.push('CI: undeclared repository; declare its required checks');
  const liveValid = validNames(requiredChecks) && requiredChecks.some(name => !holdCheck(name));
  if (!liveValid) missing.push('CI: live required checks unreadable or invalid; refresh branch requirements');
  const required = new Set([...(declared ?? []), ...(liveValid ? requiredChecks.filter(name => !holdCheck(name)) : [])]);
  const securityValid = validNames(securityChecks);
  if (!securityValid) missing.push('security: declare security checks');
  const present = new Set();
  if (!Array.isArray(rollup) || rollup.length === 0) missing.push('CI: check rollup unreadable or empty; refresh complete checks');
  else for (const row of rollup) {
    const name = row?.name ?? row?.context;
    if (typeof name === 'string' && holdCheck(name)) continue;
    if (!row || typeof name !== 'string' || !name
      || (row.status !== undefined && row.status !== 'COMPLETED')
      || (row.conclusion ?? row.state) !== 'SUCCESS') {
      missing.push(`CI: check ${typeof name === 'string' ? name : '?'} is not completed SUCCESS`);
      continue;
    }
    present.add(name);
  }
  for (const name of required) if (!present.has(name)) missing.push(`CI: required check ${name} missing SUCCESS`);
  if (securityValid) for (const name of securityChecks) {
    if (!present.has(name)) missing.push(`security: check ${name} missing SUCCESS`);
  }
  if (!Array.isArray(codeScanning) || codeScanning.length !== 0) {
    missing.push('security: code-scanning evidence unreadable or alerts open; refresh and resolve alerts');
  }
  if (audit?.ok !== true || !head || !fullSha(audit?.record?.head)
    || audit.record.head.toLowerCase() !== head) {
    missing.push('audit: run the test audit on the exact current head');
  }
  return { ok: missing.length === 0, missing };
}
