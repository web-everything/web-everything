/**
 * @file scripts/lib/change-kind.mjs
 * @description THE one answer to "which kind is this change, and does it owe a review before it merges?". The
 *   producer's stamp, the drain's review gate and the merge gate all ask here.
 *
 *   Kind B, could let somebody in: a changed file is on the list (we:scripts/lib/could-let-somebody-in.mjs), the
 *   request text says so, the request carries the label `could-let-somebody-in` (a review run sets it on a yes), or
 *   the file list, the author, the request text or the labels cannot be read. In doubt: B.
 *   Kind A is everything else. With the setting `on`, a kind-A change drops only the reasons an agent may clear today
 *   (blast radius, size, dismissed findings, cross-repo) and merges on green checks; one review is owed after the
 *   merge, and the merge service labels the request `after-merge-review:owed` before it merges it. Human reasons,
 *   every other reason and every hold label stay.
 *
 *   `mergeGate.reviewAfterMerge`: `off` (no change, no line) | `report` (decides as `off` does and writes one line per
 *   request) | `on`. Standard `report`. Cascade: standard -> platform preferences -> repo settings ->
 *   MERGE_GATE_REVIEW_AFTER_MERGE. The variable can only be `off` or `report`: `on` comes from a settings file.
 *   Any invalid or unreadable layer means `off`, and so does a key written twice.
 *
 *   `mergeGate.reviewAfterMergeByRepo`: the same value for one repository, named by its key (`we`, `frontierui`,
 *   `plateau-app`, …). In each settings layer a repository's own entry stands before that layer's general value; a later
 *   layer still overrides an earlier one, and the variable applies to every repository. A repository that is not known, an
 *   invalid entry or a second spelling of the name means `off` for it. An entry under a name that is no repository, or a
 *   block that is not an object, means `off` for all of them.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { CONSTELLATION_REPOS, PENDING_REPOS, repoKeyForSlug } from './constellation-repos.mjs';
import { couldLetSomebodyIn } from './could-let-somebody-in.mjs';
import { requestOwner } from './our-account.mjs';
import { readDeclaredSettingsStrict, hasRepeatedKey } from './settings-files.mjs';

export const REVIEW_AFTER_MERGE_MODES = Object.freeze(['off', 'report', 'on']);
export const STANDARD_REVIEW_AFTER_MERGE = 'report';
export const REVIEW_AFTER_MERGE_ENV = 'MERGE_GATE_REVIEW_AFTER_MERGE';
/** The most files GitHub lists for one request. A list this long may be cut off. */
export const GITHUB_FILE_LIMIT = 3000;
/** The words a merge trace and the log carry for a kind-A merge. */
export const REVIEW_OWED_AFTER_MERGE = 'review owed after the merge';
/** The label a review run sets on a request it says could let somebody in. It only makes a change stricter. */
export const COULD_LET_IN_LABEL = 'could-let-somebody-in';
/** The label of a request merged without a review before it. Not a `review:` name: those hold or accept. */
export const REVIEW_OWED_LABEL = 'after-merge-review:owed';

/** The reasons of `scoreEscalation` an agent may clear today, as its reason texts begin. */
const CLEARABLE = ['blast-radius (', 'size (', 'dismissed-findings (', 'cross-repo impl+WE couple'];

const PLATFORM_PATH = new URL('./delivery-platform-preferences.json', import.meta.url);

const REPOS = Object.freeze({ ...CONSTELLATION_REPOS, ...PENDING_REPOS });

/** The key of the repository a key or `owner/name` slug stands for, or null. */
function repoKeyOf(name) {
  if (typeof name !== 'string') return null;
  const lower = name.toLowerCase();
  return repoKeyForSlug(lower) ?? Object.keys(PENDING_REPOS).find((key) => key === lower || PENDING_REPOS[key].slug.toLowerCase() === lower) ?? null;
}

/**
 * PURE: absent values do not override; an invalid or unreadable layer gives `off`.
 * `forRepo` (key or slug) asks for one repository; left out, the general value is answered. `platformByRepo` and
 * `repoByRepo` are the layers' `reviewAfterMergeByRepo` blocks.
 */
export function resolveReviewAfterMerge({ platform, repo, platformByRepo, repoByRepo, env, readErrors = [], forRepo } = {}) {
  let value = STANDARD_REVIEW_AFTER_MERGE, source = 'standard';
  const invalid = [...readErrors];
  const asked = forRepo === undefined ? null : repoKeyOf(forRepo);
  if (forRepo !== undefined && !asked) invalid.push('the repository is not known');
  for (const [name, general, byRepo] of [['platform', platform, platformByRepo], ['repo', repo, repoByRepo], ['env', env]]) {
    if (!(general === undefined || (name === 'env' && (general === '' || general === null)))) {
      if (!REVIEW_AFTER_MERGE_MODES.includes(general)) invalid.push(`${name} value is not off, report or on`);
      // The variable can only make the rule stricter.
      else if (name === 'env' && general === 'on') invalid.push('env value can only be off or report');
      else { value = general; source = name; }
    }
    if (byRepo === undefined) continue;
    if (byRepo === null || typeof byRepo !== 'object' || Array.isArray(byRepo)) { invalid.push(`${name} per-repository block is not an object`); continue; }
    for (const [written, own] of Object.entries(byRepo)) {
      if (!Object.hasOwn(REPOS, written)) {
        const meant = repoKeyOf(written);
        if (!meant) invalid.push(`${name} per-repository block names an unknown repository`);
        else if (meant === asked) invalid.push(`${name} names this repository in another spelling than its key`);
      } else if (written === asked) {
        if (!REVIEW_AFTER_MERGE_MODES.includes(own)) invalid.push(`${name} value for this repository is not off, report or on`);
        else { value = own; source = name; }
      }
    }
  }
  if (invalid.length) return { value: 'off', source: `fail-closed (${invalid.join('; ')})` };
  return { value, source };
}

/** IO: read the three layers and resolve. Never throws. */
export function loadReviewAfterMerge({ env = process.env, platformPath = PLATFORM_PATH, readFile = readFileSync, readDeclared = readDeclaredSettingsStrict, settingsAt, forRepo } = {}) {
  const readErrors = [];
  const blockOf = (settings, name) => {
    if (settings === null || typeof settings !== 'object' || Array.isArray(settings)) { readErrors.push(`${name} settings are not an object`); return {}; }
    const block = settings.mergeGate;
    if (block === undefined) return {};
    if (block === null || typeof block !== 'object' || Array.isArray(block)) { readErrors.push(`${name} mergeGate block is not an object`); return {}; }
    return block;
  };
  let platform = {}, repo = {};
  try {
    const text = String(readFile(platformPath, 'utf8'));
    platform = blockOf(JSON.parse(text), 'platform');
    if (hasRepeatedKey(text)) readErrors.push('platform file writes a key twice');
  }
  catch (e) { if (e?.code !== 'ENOENT') readErrors.push('platform file unreadable'); }
  try {
    const { settings, errors, duplicates } = readDeclared(settingsAt);
    if (errors?.length) readErrors.push('repo settings unreadable');
    if ((duplicates || []).some((d) => /^mergeGate(\.|$)/.test(String(d?.path)))) readErrors.push('mergeGate set by more than one settings file');
    repo = blockOf(settings, 'repo');
  } catch { readErrors.push('repo settings unreadable'); }
  return resolveReviewAfterMerge({ platform: platform.reviewAfterMerge, repo: repo.reviewAfterMerge, platformByRepo: platform.reviewAfterMergeByRepo,
    repoByRepo: repo.reviewAfterMergeByRepo, env: env?.[REVIEW_AFTER_MERGE_ENV], readErrors, forRepo });
}

// Any line of the request text that names the question, whatever stands around it. Only a bare "no" or one of
// these fixed styles-only forms is clear. Read through the next blank line so a wrapped qualifier cannot be lost.
const BODY_LINE = /^.*could[-_\u2010-\u2015\u2212]let[-_\u2010-\u2015\u2212]somebody[-_\u2010-\u2015\u2212]in.*$/gim;
const PLAIN_NO = /^[ \t>*_\x60-]*could-let-somebody-in[ \t*_\x60]*:[ \t*_\x60]*no(?:[.!]|,[ \t]*styles only|[ \t]*\(styles\))?[ \t*_\x60]*$/i;

/** The request's label names, or null when they cannot be read. */
function labelNamesOf(labels) {
  if (!Array.isArray(labels)) return null;
  const names = labels.map((l) => (typeof l === 'string' ? l : l?.name));
  return names.every((n) => typeof n === 'string') ? names.map((n) => n.toLowerCase()) : null;
}

/**
 * @param {{repo?: string, paths?: string[], complete?: boolean, owner?: 'ours'|'not-ours'|'unknown', body?: string,
 *   labels?: Array<string|{name: string}>}} change - `paths` holds every changed file and the old name of every
 *   renamed one; `complete` is true only when the list is known not to be cut off.
 * @returns {{kind: 'A'|'B', reason: string}}
 */
export function changeKind({ repo, paths, complete, owner, body, labels } = {}) {
  const B = (reason) => ({ kind: 'B', reason });
  if (Array.isArray(paths) && paths.length >= GITHUB_FILE_LIMIT) return B('file list at the limit GitHub returns');
  const way = couldLetSomebodyIn({ repo: typeof repo === 'string' ? repo.toLowerCase() : repo, paths, complete });
  if (way.answer) return B(way.reason);
  if (owner !== 'ours') return B(owner === 'not-ours' ? 'author is not one of our accounts' : 'author unreadable');
  if (typeof body !== 'string') return B('request text unreadable');
  const paragraphs = body.replace(/\r\n?|[\u2028\u2029]/g, '\n').split(/\n[ \t]*\n/);
  if (paragraphs.some(paragraph => [...paragraph.matchAll(BODY_LINE)]
    .some(({ index }) => !PLAIN_NO.test(paragraph.slice(index).trimEnd())))) return B('the request says it could let somebody in');
  const names = labelNamesOf(labels);
  if (!names) return B('request labels unreadable');
  if (names.includes(COULD_LET_IN_LABEL)) return B('a review says it could let somebody in');
  return { kind: 'A', reason: way.reason };
}

/** PURE: what kind A would drop from a `scoreEscalation` result. Nothing when a human reason is set. */
function kindAScore(score) {
  const reasons = Array.isArray(score?.reasons) ? score.reasons : [];
  if (!score || score.humanRequired) return { score, dropped: [] };
  const dropped = reasons.filter((r) => CLEARABLE.some((start) => r.startsWith(start)));
  if (!dropped.length) return { score, dropped };
  const kept = reasons.filter((r) => !dropped.includes(r));
  return { score: { ...score, reasons: kept, escalate: kept.length > 0 }, dropped };
}

/**
 * The one judgement every place makes. PURE apart from `readFacts`, which is asked only when the mode is not `off`;
 * a failing read is kind B.
 * @param {{mode: string, score: object, num?: number|string, readFacts: () => object}} o
 * @returns {{score: object, kind: 'A'|'B'|null, line: string|null, reviewOwed: boolean}} `score` is the input itself
 *   unless the mode is `on` and the change is kind A with something to drop. `reviewOwed`: kind A with the mode `on`.
 */
export function judgeChange({ mode, score, num = '?', readFacts }) {
  if (mode !== 'report' && mode !== 'on') return { score, kind: null, line: null, reviewOwed: false };
  let verdict;
  try { verdict = changeKind(readFacts()); }
  catch { verdict = { kind: 'B', reason: 'request facts unreadable' }; }
  const next = verdict.kind === 'A' ? kindAScore(score) : { score, dropped: [] };
  let effect = 'decides as today';
  if (next.dropped.length) {
    const left = next.score.escalate ? 'still owes a review before the merge' : 'no review before the merge';
    effect = `${mode === 'on' ? 'dropped' : 'would drop'} ${next.dropped.map((r) => r.split(' (')[0]).join(', ')}: ${left}`;
  }
  const line = `change-kind (${mode}): #${num} kind ${verdict.kind} — ${String(verdict.reason).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/gu, ' ')}; ${effect}`;
  return { score: mode === 'on' ? next.score : score, kind: verdict.kind, line, reviewOwed: mode === 'on' && verdict.kind === 'A' };
}

/** The repository's own request record, as `gh api repos/<slug>/pulls/<num>` returns it → `{owner, body, labels, head}`. Throws. */
export function readRequestFacts({ slug, num, gh }) {
  const request = gh(['api', `repos/${slug}/pulls/${Number(num)}`]);
  return { owner: requestOwner(request), body: request?.body === null ? '' : request?.body, labels: request?.labels, head: request?.head?.sha };
}

const runGh = (args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 });

/**
 * Write the owed review on the request and read it back. The caller has already been admitted to write to this
 * repository. `gh` runs one command and returns its text. True only when the repository answers with the label.
 * Never throws.
 */
export function markReviewOwed({ slug, num, gh = runGh }) {
  if (!slug) return false;
  try {
    // A repository refuses a label it has never had; `--force` makes this create-or-update.
    try { gh(['label', 'create', REVIEW_OWED_LABEL, '--repo', slug, '--color', 'D4C5F9', '--description', 'Merged without a review before it; one is owed', '--force']); }
    catch { /* the add below decides */ }
    gh(['pr', 'edit', String(Number(num)), '--repo', slug, '--add-label', REVIEW_OWED_LABEL]);
    const rows = JSON.parse(gh(['api', `repos/${slug}/issues/${Number(num)}/labels?per_page=100`]));
    return Array.isArray(rows) && rows.some((row) => row?.name === REVIEW_OWED_LABEL);
  } catch { return false; }
}
