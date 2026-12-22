// Unknown evidence retains the existing pre-merge review path. No result survives a pass.
import { repoKeyForSlug, ghRepoSlug } from './constellation-repos.mjs';
import { criticalWorkVerdict } from './critical-work.mjs';
import { scoreEscalation } from './review-escalation.mjs';
import { matchesSome } from './audit-path.mjs';
import { GUARD_FLOOR } from './protected-path-floor.mjs';
import { isTrustedMarkerAuthor } from './marker-authorship.mjs';
import { isReviewVerdictComment, verdictKind } from '../conveyor/mechanical-round-cap.mjs';
import { parseRedTeamComment, isPublishableRedTeamResult, RED_TEAM_COMMENT_MARKER } from './red-team-gate.mjs';
import { cascadePolicy, readPlatformPreferences } from './policy-cascade.mjs';
import { runGhSync } from './gh-throttle.mjs';
import { GH_ARGV } from './review-label-provider.mjs';

export const REVIEW_AFTER_LAND_REPOS = Object.freeze(['frontierui', 'plateau-app']);
const SHA = /^[0-9a-f]{40}$/i;
const ISO_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const ALLOWED_REFUSALS = new Set(['nothing-owed', 'already-reviewed-head', 'draft', 'owed-ci-rerun']);
const held = reason => ({ skip: false, reason });
const strict = reason => ({ nonStrict: false, reason });
const validUntil = until => typeof until === 'string' && ISO_OFFSET.test(until) && Number.isFinite(Date.parse(until))
  // utc-day-slice-ok: UTC-anchored round trip validates the supplied calendar date, not the current local day.
  && new Date(`${until.slice(0, 10)}T00:00:00Z`).toISOString().slice(0, 10) === until.slice(0, 10);
export const reviewAfterLandEnabled = (setting, now) => setting?.mode === 'on' && validUntil(setting.until)
  && Number.isFinite(now) && now < Date.parse(setting.until);
let lastSettingLog;

/** No shipped tool override. Environment can only turn the setting off. Read each pass. */
export function resolveReviewAfterLandSetting({ env = process.env, tool, now = Date.now(), log = console.error,
  readPlatform = () => readPlatformPreferences({ env }) } = {}) {
  let result;
  try {
    const prefs = readPlatform();
    if (!Array.isArray(prefs?.errors) || prefs.errors.length || !prefs.prefs) throw Error('preferences unreadable');
    const resolved = cascadePolicy('reviewAfterLand', tool, { env, operatorOverride: null,
      platform: prefs.prefs.reviewAfterLand, standard: { mode: 'off', until: null },
      envValues: env.WE_REVIEW_AFTER_LAND === 'off' ? { mode: 'off' } : {},
      valid: { mode: v => v === 'on' || v === 'off', until: validUntil }, log });
    result = { mode: !resolved.invalid.length && reviewAfterLandEnabled(resolved.value, now) ? 'on' : 'off',
      until: validUntil(resolved.value.until) ? resolved.value.until : null, source: resolved.sources.mode ?? 'standard' };
  } catch { result = { mode: 'off', until: null, source: 'unreadable' }; }
  const line = `review-after-land=${result.mode} until=${result.until ?? 'none'} (${result.source})`;
  if (line !== lastSettingLog) { log(line); lastSettingLog = line; }
  return result;
}

/** Synchronous bounded REST sandwich. Old names count for strictness, never for changed_files. */
export function readCompletePrFiles({ repo, pr, headSha, exec = runGhSync } = {}) {
  try {
    const slug = ghRepoSlug(repo);
    if (!SHA.test(headSha ?? '') || !Number.isSafeInteger(pr) || pr < 1) throw Error('invalid PR identity');
    const options = { encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024, throttle: { maxAttempts: 1 } };
    const read = () => JSON.parse(exec(GH_ARGV.readPrFileMetadata(slug, pr), options));
    const first = read();
    const valid = p => p?.state === 'open' && p.head?.sha?.toLowerCase() === headSha.toLowerCase()
      && Number.isSafeInteger(p.changed_files) && p.changed_files > 0 && p.changed_files <= 3000
      && p.base?.repo?.full_name?.toLowerCase() === slug.toLowerCase()
      && typeof p.base?.ref === 'string' && p.base.ref.length > 0 && p.base.ref === p.base.repo.default_branch && SHA.test(p.base.sha ?? '');
    if (!valid(first)) throw Error('head/base/count/state unproven; use pre-merge review');
    const raw = exec(GH_ARGV.readPrFileRowsJson(slug, pr), options);
    if (typeof raw !== 'string' || !raw.trim()) throw Error('missing file rows');
    const lines = raw.trimEnd().split('\n');
    if (lines.length > 3000) throw Error('file-list bound exceeded; use pre-merge review');
    const rows = lines.map(line => JSON.parse(line));
    const pathValid = path => typeof path === 'string' && path.length > 0 && path.length <= 4096 && !path.includes('\0');
    if (rows.some(r => !r || !pathValid(r.filename) || (r.previous_filename != null && !pathValid(r.previous_filename)))) throw Error('malformed file row');
    const names = new Set(rows.map(r => r.filename));
    const second = read();
    if (!valid(second) || second.changed_files !== first.changed_files || names.size !== rows.length
      || names.size !== first.changed_files || second.base.ref !== first.base.ref || second.base.sha !== first.base.sha)
      throw Error('incomplete or moving file evidence; retry next pass using pre-merge review');
    return { repo: slug, paths: [...new Set(rows.flatMap(r => [r.filename, ...(r.previous_filename == null ? [] : [r.previous_filename])]))],
      headSha: headSha.toLowerCase(), baseRef: first.base.ref, baseSha: first.base.sha, count: names.size, defaultBranch: first.base.repo.default_branch };
  } catch (error) { return { error: `review-after-land files: ${String(error?.message ?? error)}` }; }
}

/** Class only: independent of labels, holds, settings and clock. */
export function nonStrictPrivate({ repo, pr, evidence } = {}) {
  try {
    const key = repoKeyForSlug(repo);
    if (!REVIEW_AFTER_LAND_REPOS.includes(key)) return strict('repo excluded');
    if (pr?.state !== 'OPEN' || !SHA.test(pr.headRefOid ?? '')) return strict('open head unproven');
    if (!evidence || evidence.error || repoKeyForSlug(evidence.repo) !== key || evidence.headSha !== pr.headRefOid.toLowerCase()
      || !SHA.test(evidence.baseSha ?? '') || typeof evidence.baseRef !== 'string' || !evidence.baseRef
      || evidence.baseRef !== evidence.defaultBranch || (pr.baseRefName != null && pr.baseRefName !== evidence.baseRef)
      || !Number.isSafeInteger(evidence.count) || evidence.count < 1 || evidence.count > 3000
      || !Array.isArray(evidence.paths) || evidence.paths.length < evidence.count || evidence.paths.length > evidence.count * 2
      || new Set(evidence.paths).size !== evidence.paths.length
      || evidence.paths.some(p => typeof p !== 'string' || !p || p.length > 4096 || p.includes('\0'))) return strict('complete head/base file proof missing');
    const strictFiles = evidence.paths.filter(path => criticalWorkVerdict({ filesTouched: [path, `${key}:${path}`] }).critical
      || scoreEscalation({ changedFiles: [path], humanSurfaces: 'broad', careExemptPaths: [] }).humanRequired || matchesSome(path, GUARD_FLOOR));
    return strictFiles.length ? { ...strict('strict files'), strictFiles } : { nonStrict: true, reason: 'non-strict private PR' };
  } catch { return strict('class unreadable; use pre-merge review'); }
}

export function reviewAfterLandLabelsClear(labels) {
  if (!Array.isArray(labels)) return false;
  return labels.map(l => typeof l === 'string' ? l : l?.name).every(n => typeof n === 'string' && n.length > 0
    && !['review:human', 'review:held-mechanical', 'review:changes', 'red-team:blocked'].includes(n) && !n.startsWith('hold:'));
}

/** Planner verdict parsers; a complete readable thread is required even when it has no result. */
export function reviewAfterLandVerdictsClear(verdicts, pr) {
  if (verdicts?.complete !== true || !Array.isArray(verdicts.comments) || verdicts.comments.length > 1000) return false;
  let sendBack = false, redClear = true, lastAt = -Infinity;
  for (const c of verdicts.comments) {
    const at = Date.parse(c?.createdAt);
    if (typeof c?.body !== 'string' || !(c.author?.login ?? c.user?.login) || !Number.isFinite(at) || at <= lastAt) return false;
    lastAt = at;
    if (!isTrustedMarkerAuthor(c)) continue;
    if (isReviewVerdictComment(c)) {
      if (verdictKind(c) === 'changes') sendBack = true;
      else if (verdictKind(c) === 'accept') sendBack = false;
    }
    if (c.body.trimStart().startsWith(RED_TEAM_COMMENT_MARKER)) {
      const parsed = parseRedTeamComment(c.body);
      if (!parsed || parsed.pr !== Number(pr.number) || !SHA.test(parsed.rev) || !isPublishableRedTeamResult(parsed)) return false;
      if (!parsed.policyClear) redClear = !parsed.findings.some(f => f.confirmed || f.recheckOutcome === 'unverifiable');
    }
  }
  return !sendBack && redClear;
}

export function reviewAfterLand({ repo, pr, holds, evidence, setting, now } = {}) {
  try {
    if (!reviewAfterLandEnabled(setting, now)) return held('setting off or expired');
    if (!reviewAfterLandLabelsClear(pr?.labels)) return held('standing or unreadable labels');
    if (!holds || holds.deferred || !Array.isArray(holds.refusals) || holds.refusals.length > 1000
      || holds.refusals.some(r => !ALLOWED_REFUSALS.has(r?.kind))) return held('standing, oversized or unreadable planner holds; inspect and retry pre-merge review');
    if (!reviewAfterLandVerdictsClear(holds.verdicts, pr)) return held('standing or unreadable verdicts');
    const result = nonStrictPrivate({ repo, pr, evidence });
    return { skip: result.nonStrict, reason: result.nonStrict ? 'review-after-land' : result.reason, ...(result.strictFiles ? { strictFiles: result.strictFiles } : {}) };
  } catch { return held('evidence unreadable; use pre-merge review'); }
}
