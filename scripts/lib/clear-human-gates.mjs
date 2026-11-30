/** Exact-head, fail-closed R1035 admission for the clear-human CLI. */
import { parseReviewedSha } from './review-escalation.mjs';
import { isTrustedMarkerAuthor } from './marker-authorship.mjs';
import { latestAdvisory, parseAdvisories, trustedAdvisoryComments, labelNames } from './advisory-labels.mjs';
import { DECLARED_REQUIRED_STATUS_CHECKS, readRequiredStatusChecksDetailed } from './required-status-checks.mjs';
import { CONSTELLATION_REPOS } from './constellation-repos.mjs';
import { execFileSyncThrottled } from './gh-throttle.mjs';
import { createGhProvider } from './review-label-provider.mjs';
import { checkCanonicalAuditForOpen } from '../operations/canonical-audit-gate.mjs';
import { liveRedTeam } from '../conveyor/delegated-clear-human.mjs';
import { createFreshGh } from './red-team-status-labels.mjs';
export { liveRedTeam };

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
const degradedBasis = body => /^⚠️ DEGRADED BASIS \(`[^`\r\n]+`\) — the net diff vs current main could not be resolved,/m.test(body);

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
  if (!commentsValid) missing.push('review: comments unreadable');
  else {
    const trusted = trustedAdvisoryComments(comments);
    // Include unparsable notes in chronology so a new bad note cannot expose an
    // older accept. A fresh exact-head review supersedes the bad/unpinned note.
    const newest = trusted.map((comment, index) => ({ comment, index, time: Date.parse(comment.createdAt) || 0 }))
      .filter(({ comment }) => /^(?:\*\*Verdict:\*\*|Net basis:)/m.test(comment.body))
      .sort((a, b) => b.time - a.time || b.index - a.index)[0];
    const basisLines = newest?.comment.body.match(/^Net basis:[^\r\n]*/gim) ?? [];
    const malformed = newest && (parseAdvisories([newest.comment]).length !== 1 || basisLines.length !== 1);
    if (malformed && !unpinnedBasis(newest.comment.body) && !degradedBasis(newest.comment.body))
      missing.push('review: malformed trusted advisory; dispatch an exact-head advisory review');
    const advisory = malformed ? undefined : latestAdvisory(trusted);
    const advisoryAtHead = !!head && fullSha(advisory?.head) && advisory.head.toLowerCase() === head;
    // The shared parser's legacy fallback treats every non-changes verdict as accept.
    // Admission needs positive evidence instead; an outcome line, if present, owns the decision.
    const advisoryBody = trusted[advisory?.index]?.body ?? '';
    const outcomeLines = advisoryBody.match(/^\*\*Advisory outcome:\*\*[^\r\n]*/gim) ?? [];
    const verdictLines = advisoryBody.match(/^\*\*Verdict:\*\*[^\r\n]*/gm) ?? [];
    const advisoryAccepts = verdictLines.length === 1 && (outcomeLines.length
      ? outcomeLines.length === 1 && /^\*\*Advisory outcome:\*\*[ \t]+(?:accept|`accept`)(?:[ \t]*|[ \t]+—[^\r\n]*)$/i.test(outcomeLines[0])
      : /^\*\*Verdict:\*\*[ \t]+(?:accept|✅ pass — no blocking findings)[ \t]*$/i.test(verdictLines[0]));
    if (!advisoryAtHead) missing.push('review: newest trusted advisory must name the exact full head; dispatch an advisory review');
    const reviewed = parseReviewedSha(comments.filter(isTrustedMarkerAuthor));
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
    for (const row of rollup) {
      const name = row?.name ?? row?.context;
      if (typeof name !== 'string' || !name.trim()) { missing.push('CI: malformed check row'); continue; }
      if (holdCheck.test(name)) continue;
      const verdict = row.conclusion || row.state;
      if ((row.status !== undefined && row.status !== 'COMPLETED')
        || !(required.has(name) ? verdict === 'SUCCESS' : ['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(verdict)))
        missing.push(`CI: ${safeName(name)} must be ${required.has(name) ? 'SUCCESS' : 'complete and successful, neutral or skipped'}`);
    }
    for (const name of required) if (!rollup.some(row => (row?.name ?? row?.context) === name)) missing.push(`CI: ${safeName(name)} missing`);
  }
  if (!Array.isArray(codeScanning)) missing.push('security: code-scanning open-alerts unreadable');
  else if (codeScanning.length) missing.push('security: open code-scanning alerts; resolve alerts before retrying');
  if (audit?.ok !== true || !head || audit?.record?.head !== head) missing.push('audit: exact-head canonical audit missing, unreadable or WEAKENED; run codex-audit or record an exact-ref ruling');
  return { ok: missing.length === 0, missing };
}

const unreadable = () => ({ ok: false, missing: ['clear-human gates unreadable'] });
const timedOut = error => error?.code === 'ETIMEDOUT' || error?.signal === 'SIGKILL';
const originSlug = remote => {
  const match = /^(?:git@github\.com:|https:\/\/github\.com\/|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(remote);
  return match?.[1];
};

/** All transport is bounded and injectable. Comments use the provider's paginated/count-checked reader. */
export function liveClearHumanGates({ repo, pr, headSha, cwd = process.cwd(), env = process.env,
  exec = execFileSyncThrottled, provider,
  readRequiredChecks = readRequiredStatusChecksDetailed, readRedTeam = liveRedTeam,
  checkAudit = checkCanonicalAuditForOpen } = {}) {
  let timeout = false;
  const run = (bin, args, opts = {}) => {
    try { return exec(bin, args, { ...opts, cwd, env: opts.env ?? env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 15000, killSignal: 'SIGKILL' }); }
    catch (error) { if (timedOut(error)) timeout = true; throw error; }
  };
  const gh = createFreshGh((args, opts) => run('gh', args, opts), env);
  let state;
  try {
    state = JSON.parse(gh(['pr', 'view', String(pr), '--repo', repo, '--json', 'headRefOid,headRefName,labels,statusCheckRollup']));
  } catch { return unreadable(); }
  if (!fullSha(headSha) || !fullSha(state?.headRefOid)) return { ok: false, missing: ['head: full 40-hex live head required'] };
  if (state.headRefOid.toLowerCase() !== headSha.toLowerCase())
    throw Object.assign(Error('live head differs from --expect-head'), { code: 'CLEAR_HUMAN_HEAD_CHANGED' });
  headSha = headSha.toLowerCase();
  try {
    if (originSlug(String(run('git', ['config', '--get-all', 'remote.origin.url'])).trim()) !== repo)
      return { ok: false, missing: ['repo: cwd origin does not match --repo'] };
  } catch { return unreadable(); }
  const missing = [];
  let comments, requiredChecks, redTeamClear, codeScanning, audit;
  try {
    const reader = provider ?? createGhProvider({ exec: gh });
    comments = reader.readComments(repo, pr);
  } catch (error) { if (timedOut(error) || timeout) return unreadable(); missing.push('review: complete comments unreadable'); }
  try { requiredChecks = readRequiredChecks({ repo, readOnly: true, gh })?.checks; }
  catch (error) { if (timedOut(error) || timeout) return unreadable(); missing.push('CI: live required checks unreadable'); }
  try { redTeamClear = readRedTeam({ repo })({ ...state, number: Number(pr), comments }, headSha); }
  catch (error) { if (timedOut(error)) return unreadable(); missing.push('red team: evidence unreadable; record-red-team-ruling required for capped breaks'); }
  try {
    const pages = JSON.parse(gh(['api', '--paginate', '--slurp', `repos/${repo}/code-scanning/alerts?ref=refs/pull/${Number(pr)}/head&state=open&per_page=100`]));
    codeScanning = Array.isArray(pages) && pages.every(Array.isArray) ? pages.flat() : pages;
  } catch (error) { if (timedOut(error) || timeout) return unreadable(); missing.push('security: code-scanning open-alerts unreadable'); }
  if (typeof state.headRefName !== 'string' || !state.headRefName.trim()) missing.push('audit: PR head ref unreadable');
  else {
    try {
      run('git', ['fetch', '--no-tags', 'origin', `refs/pull/${Number(pr)}/head`]);
      if (String(run('git', ['rev-parse', '--verify', `${headSha}^{commit}`])).trim().toLowerCase() !== headSha)
        missing.push('audit: head commit not local');
      else audit = checkAudit({ repo: cwd, ref: state.headRefName, sha: headSha, refreshMain: true, env, exec: run });
    } catch (error) {
      if (timedOut(error) || timeout) return unreadable();
      missing.push('audit: head commit not local or canonical evidence unreadable');
    }
  }
  if (timeout) return unreadable();
  const decision = decideClearHumanGates({ repo, headSha, labels: state.labels, comments, rollup: state.statusCheckRollup,
    requiredChecks, securityChecks: CLEAR_HUMAN_SECURITY_CHECKS[repo], codeScanning, redTeamClear, audit });
  const allMissing = [...new Set([...missing, ...decision.missing])];
  return { ok: allMissing.length === 0, missing: allMissing };
}
