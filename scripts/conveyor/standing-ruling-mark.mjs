/**
 * @file scripts/conveyor/standing-ruling-mark.mjs
 * @description The operator's STANDING RULING record (operator option B, 2026-10-20). PURE.
 *
 *   The operator records a ruling ONCE as a GitHub issue THEY author, in a listed repo. The issue body carries one
 *   machine record (`<!-- standing-ruling: {...} -->`) stating its bounds. Trust comes only from GitHub's own
 *   record of the issue: its author must be an operator, and if it was ever edited the last editor must be an
 *   operator too. The issue must be OPEN — closing it revokes the ruling, and every automation-posted grant citing
 *   it stops counting at the next read. Bounds come from the operator's record, never from a settings file.
 *
 *   Ruling id: `<owner>/<repo>#<issue number>`.
 *   A red-team ruling preview may use exactly `orchestrator:r1035` only without an operator-allowlist override
 *   at module load or in the reader env, under one valid ruling-preview record in an open, never-edited issue
 *   in web-everything/web-everything, authored by SOURCE_OPERATOR_LOGINS and covering the repo. It grants no writes.
 *   Plans refuse `no recorded preview delegation`; missing preview or fileCard/asJudge/notWorseThanMain refuse
 *   `delegated actor orchestrator:r1035 is preview-only` before identity, non-regression or judge checks.
 *   Sink recheck refuses `delegated actor cannot write` before resolving any posting identity.
 */
import { createHash } from 'node:crypto';
import { CONSTELLATION_REPOS } from '../lib/constellation-repos.mjs';
import { isTrustedMarkerAuthor, OPERATOR_LOGINS,SOURCE_OPERATOR_LOGINS } from '../lib/marker-authorship.mjs';
import { accountFacts, ourAccount } from '../lib/our-account.mjs';

export const STANDING_RULING_MARKER = '🧭 standing ruling — automatic review round grant';
export const STANDING_RULING_KIND = 'auto-round-grant';
/** Option B's hard ceiling: a ruling record may lower it, never raise it. */
export const STANDING_RULING_MAX_PER_PR = 3;
const RECORD_RE = /^<!-- standing-ruling: (.+) -->$/gm;
const SLUG_RE = /^[^/\s]+\/[^/\s]+$/;
// A ruling issue opens work, so its writer counts only by the account GitHub names (type and number), never by login.
const isPersonIn = (actor, logins) => {
  const ours = ourAccount(accountFacts({ author: actor }));
  return typeof actor?.login === 'string' && ours?.type === 'User' && logins.includes(ours.login);
};
const isOperator = (actor) => isPersonIn(actor, OPERATOR_LOGINS);
const isSourceOperator = (actor) => isPersonIn(actor, SOURCE_OPERATOR_LOGINS);

export const PREVIEW_DELEGATE_ACTOR = 'orchestrator:r1035';
export const PREVIEW_DELEGATION_MARKER = '🧭 standing ruling — delegated ruling preview';
const isoUtc = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 19) === value.slice(0, 19);

/** PURE: separate, never-edited preview authority. Oversized evidence requires operator inspection/re-filing. */
export function verifyPreviewDelegation(issue, { repo } = {}) {
  const refuse = why => ({ ok: false, why });
  if (repo !== CONSTELLATION_REPOS.we.slug || !issue || typeof issue !== 'object' || Array.isArray(issue)) return refuse('bad preview repo or issue');
  if (issue.repository?.nameWithOwner !== CONSTELLATION_REPOS.we.slug) return refuse('preview issue repository missing or mismatched');
  if (!Number.isSafeInteger(issue.number) || issue.number <= 0 || issue.state !== 'OPEN') return refuse('preview issue missing or closed');
  if (typeof issue.author?.login !== 'string' || !isSourceOperator(issue.author)) return refuse('preview author is not a source operator');
  if (!Object.hasOwn(issue, 'lastEditedAt') || !Object.hasOwn(issue, 'editor') || issue.lastEditedAt !== null || issue.editor !== null) return refuse('preview issue must never have been edited');
  const body = issue.body;
  if (typeof body !== 'string' || body.length > 65536 || !body.startsWith(PREVIEW_DELEGATION_MARKER + '\n')) return refuse('preview body missing, oversized or unmarked');
  const matches = [...body.matchAll(RECORD_RE)];
  if (matches.length !== 1 || body.split('<!-- standing-ruling:').length !== 2) return refuse('expected exactly one preview record');
  let r;
  try { r = JSON.parse(matches[0][1]); } catch { return refuse('unparseable preview record'); }
  if (r?.version !== 1 || r.kind !== 'ruling-preview' || r.scope !== 'preview-only' || r.delegate !== 'orchestrator' || r.actor !== PREVIEW_DELEGATE_ACTOR) return refuse('invalid preview authority');
  if (!Array.isArray(r.ops) || r.ops.length !== 1 || r.ops[0] !== 'record-red-team-ruling') return refuse('invalid preview ops');
  if (![r.ruledAt, r.confirmedAt].every(isoUtc)) return refuse('invalid preview UTC timestamps');
  if (!Array.isArray(r.repos) || r.repos.length !== 1 || r.repos[0] !== repo) return refuse('invalid preview repos');
  return { ...r, ok: true, id: `${repo}#${issue.number}`, author: issue.author.login.toLowerCase() };
}

/** PURE: a newer invalid issue cannot mask an older valid ruling. */
export function pickPreviewDelegation(issues, { repo } = {}) {
  let picked = null, highest = 0;
  for (const issue of Array.isArray(issues) ? issues : []) {
    const ruling = verifyPreviewDelegation(issue, { repo });
    if (ruling.ok && issue.number > highest) { picked = ruling; highest = issue.number; }
  }
  return picked;
}

/** PURE: the issue body the operator posts. Prose first, then the one machine record. */
export function buildStandingRulingBody({ by = 1, maxPerPr = 3, repos, ruledAt, confirmedAt, words }) {
  const record = { version: 1, kind: STANDING_RULING_KIND, scope: 'card-only', by, maxPerPr, repos, ruledAt, confirmedAt };
  const json = JSON.stringify(record).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  return [
    STANDING_RULING_MARKER, '',
    String(words).replace(/</g, '&lt;').replace(/>/g, '&gt;'), '',
    `Bounds: card-only PRs (net diff vs current main entirely under backlog/), +${by} review round per round-limit hit, at most ${maxPerPr} automatic grants per PR, repos ${repos.join(', ')}. Close this issue to revoke.`, '',
    `<!-- standing-ruling: ${json} -->`,
  ].join('\n');
}

/**
 * PURE: verify one issue (GraphQL shape: `{number, state, body, author{login}, lastEditedAt, editor{login}}`) as a
 * standing ruling of `repo`. Returns the ruling, or `{ ok:false, why }`.
 */
export function verifyStandingRuling(issue, { repo }) {
  if (!issue || typeof issue !== 'object') return { ok: false, why: 'no issue' };
  if (!SLUG_RE.test(String(repo ?? ''))) return { ok: false, why: 'bad repo' };
  if (!Number.isSafeInteger(issue.number) || issue.number <= 0) return { ok: false, why: 'no issue number' };
  if (String(issue.state ?? '').toUpperCase() !== 'OPEN') return { ok: false, why: 'ruling issue is not open (revoked)' };
  if (!isOperator(issue.author)) return { ok: false, why: 'ruling issue is not operator-authored' };
  if (issue.lastEditedAt && !isOperator(issue.editor)) return { ok: false, why: 'ruling issue was last edited by a non-operator' };
  const body = String(issue.body ?? '');
  if (!body.startsWith(STANDING_RULING_MARKER + '\n')) return { ok: false, why: 'no standing-ruling marker' };
  const matches = [...body.matchAll(RECORD_RE)];
  if (matches.length !== 1) return { ok: false, why: 'expected exactly one standing-ruling record' };
  let r;
  try { r = JSON.parse(matches[0][1]); } catch { return { ok: false, why: 'unparseable standing-ruling record' }; }
  if (r?.version !== 1 || r.kind !== STANDING_RULING_KIND || r.scope !== 'card-only') return { ok: false, why: 'not an auto-round-grant card-only ruling' };
  if (r.by !== 1) return { ok: false, why: 'ruling by must be 1' };
  if (!Number.isInteger(r.maxPerPr) || r.maxPerPr < 1 || r.maxPerPr > STANDING_RULING_MAX_PER_PR) return { ok: false, why: 'ruling maxPerPr out of range (1..3)' };
  if (![r.ruledAt, r.confirmedAt].every((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))) return { ok: false, why: 'ruling dates missing' };
  if (!Array.isArray(r.repos) || !r.repos.length || !r.repos.every((x) => typeof x === 'string' && SLUG_RE.test(x))) return { ok: false, why: 'ruling repos invalid' };
  if (!r.repos.includes(repo)) return { ok: false, why: `ruling does not cover ${repo}` };
  return {
    ok: true, id: `${repo}#${issue.number}`, author: issue.author.login.toLowerCase(), by: r.by, maxPerPr: r.maxPerPr,
    repos: [...r.repos], ruledAt: r.ruledAt, confirmedAt: r.confirmedAt,
  };
}

/** PURE: the newest valid ruling among `issues` (highest issue number), or null. */
export function pickStandingRuling(issues, { repo }) {
  const valid = (Array.isArray(issues) ? issues : []).map((i) => verifyStandingRuling(i, { repo })).filter((r) => r.ok);
  valid.sort((a, b) => Number(b.id.split('#')[1]) - Number(a.id.split('#')[1]));
  return valid[0] ?? null;
}

/** PURE: the heads cited by automation-shaped standing-ruling grant records on this thread (cheap pre-screen). */
export function citedGrantHeads(comments) {
  const heads = new Set();
  for (const c of Array.isArray(comments) ? comments : []) {
    if (!isTrustedMarkerAuthor(c)) continue;
    const body = typeof c?.body === 'string' ? c.body : '';
    if (!body.includes('"standingRuling"')) continue;
    for (const m of body.matchAll(/^<!-- round-extension: (.+) -->$/gm)) {
      try { const r = JSON.parse(m[1]); if (typeof r?.head === 'string' && /^[0-9a-f]{40}$/.test(r.head)) heads.add(r.head); } catch { /* not a record */ }
    }
  }
  return [...heads];
}

export const EXIT_CONTINUE_RULING_MARKER = '🧭 standing ruling — delegated exit-continue round grant';
export const EXIT_CONTINUE_RULING_KIND = 'exit-continue';
export const EXIT_CONTINUE_REPO = CONSTELLATION_REPOS.we.slug;
export const EXIT_CONTINUE_LIFETIME_PER_PR = 1;
export const EXIT_CONTINUE_BOUNDS_LINE = `Bounds: +1 review round per PR for its whole life, from one recorded CONTINUE exit ruling (revoking and re-granting never adds another); repo ${EXIT_CONTINUE_REPO} only; the ledger row must name the PR's exact head and this repo, and its text is copied verbatim; posted by the automation for the orchestrator, who confirms by role, never as the PR's builder or preparer. Close this issue to revoke.`;

/** PURE Lock 1: this is a separate authority from the card-only standing ruling. */
export function buildExitContinueRulingBody({ ruledAt, confirmedAt, words }) {
  const record = { version: 1, kind: EXIT_CONTINUE_RULING_KIND, scope: 'exit-ruling', by: 1, maxPerPr: 1,
    repos: [EXIT_CONTINUE_REPO], ruledAt, confirmedAt, delegate: 'orchestrator', confirmerExclusion: 'role' };
  const json = JSON.stringify(record).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  return [EXIT_CONTINUE_RULING_MARKER, '', String(words).replace(/</g, '&lt;').replace(/>/g, '&gt;'), '',
    EXIT_CONTINUE_BOUNDS_LINE, '', `<!-- standing-ruling: ${json} -->`].join('\n');
}

/** PURE: GitHub's author/editor evidence is required; a body alone confers no authority. */
export function verifyExitContinueRuling(issue, { repo } = {}) {
  if (!issue || typeof issue !== 'object' || Array.isArray(issue)) return { ok: false, why: 'no issue' };
  if (typeof repo !== 'string' || !SLUG_RE.test(repo) || repo !== EXIT_CONTINUE_REPO) return { ok: false, why: 'bad repo' };
  if (!Number.isSafeInteger(issue.number) || issue.number <= 0) return { ok: false, why: 'no issue number' };
  if (String(issue.state ?? '').toUpperCase() !== 'OPEN') return { ok: false, why: 'ruling issue is not open (revoked)' };
  if (!isOperator(issue.author)) return { ok: false, why: 'ruling issue is not operator-authored' };
  if (issue.lastEditedAt && !isOperator(issue.editor)) return { ok: false, why: 'ruling issue was last edited by a non-operator' };
  const body = String(issue.body ?? '').replace(/\r\n/g, '\n');
  if (!body.startsWith(EXIT_CONTINUE_RULING_MARKER + '\n')) return { ok: false, why: 'no exit-continue standing-ruling marker' };
  const matches = [...body.matchAll(RECORD_RE)];
  if (matches.length !== 1) return { ok: false, why: 'expected exactly one standing-ruling record' };
  let r;
  try { r = JSON.parse(matches[0][1]); } catch { return { ok: false, why: 'unparseable standing-ruling record' }; }
  if (r?.version !== 1 || r.kind !== EXIT_CONTINUE_RULING_KIND || r.scope !== 'exit-ruling') return { ok: false, why: 'not an exit-continue exit-ruling' };
  if (r.by !== 1 || r.maxPerPr !== EXIT_CONTINUE_LIFETIME_PER_PR) return { ok: false, why: 'exit-continue bounds must be 1 per PR' };
  if (r.delegate !== 'orchestrator' || r.confirmerExclusion !== 'role') return { ok: false, why: 'exit-continue requires orchestrator confirmation by role' };
  if (![r.ruledAt, r.confirmedAt].every(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.exec(d)?.[0] === d)) return { ok: false, why: 'ruling dates missing' };
  if (!Array.isArray(r.repos) || r.repos.length !== 1 || r.repos[0] !== EXIT_CONTINUE_REPO) return { ok: false, why: 'exit-continue ruling repos invalid' };
  return { ok: true, id: `${repo}#${issue.number}`, author: issue.author.login.toLowerCase() };
}

/** PURE: highest valid issue number wins, including when a newer issue is invalid. */
export function pickExitContinueRuling(issues, { repo } = {}) {
  let picked = null, highest = 0;
  for (const issue of Array.isArray(issues) ? issues : []) {
    const ruling = verifyExitContinueRuling(issue, { repo });
    if (ruling.ok && issue.number > highest) { picked = ruling; highest = issue.number; }
  }
  return picked;
}

/** PURE complete allow-list grammar. Case and alias forms can revoke/block, never grant. */
export function classifyExitKey(key) {
  if (typeof key !== 'string' || !key.length || /^[A-Za-z0-9._-]+$/.exec(key)?.[0] !== key) return { kind: 'refuse', why: 'exit ledger key charset invalid' };
  const lower = key.toLowerCase();
  if (!lower.replace(/[._-]/g, '').startsWith('reviewloopexit')) return { kind: 'ignore' };
  const prefix = 'review.loop.exit.';
  if (!lower.startsWith(prefix) || key.length === prefix.length) return { kind: 'refuse', why: 'exit ledger key prefix invalid' };
  const suffix = key.slice(prefix.length);
  const dot = suffix.indexOf('.');
  const head = dot < 0 ? suffix : suffix.slice(0, dot);
  if (!head) return { kind: 'refuse', why: 'exit ledger key head missing' };
  const tail = dot < 0 ? '' : suffix.slice(dot + 1);
  const match = /^(pr|we-)?([1-9][0-9]*)$/i.exec(head);
  if (match) {
    const pr = Number(match[2]);
    if (!Number.isSafeInteger(pr)) return { kind: 'refuse', why: 'exit ledger PR number invalid' };
    if (dot >= 0 && tail.toLowerCase() !== 'final') return { kind: 'refuse', why: 'exit ledger key tail invalid' };
    const canonical = key === `review.loop.exit.pr${match[2]}` || key === `review.loop.exit.pr${match[2]}.final`;
    const form = canonical ? 'canonical' : match[1]?.toLowerCase() === 'pr' ? 'case' : 'alias';
    return { kind: 'pr', pr, form, mainKeyed: canonical };
  }
  const leftover = head.toLowerCase().replace(/[_-]/g, '');
  if (leftover === 'pr' || leftover === 'we' || leftover === 'wepr' || /^(we)?(pr)?[0-9]/.test(leftover)) return { kind: 'refuse', why: 'exit ledger PR-like key invalid' };
  return { kind: 'ignore' };
}

const NEW_YORK_MINUTE = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** All possible write instants, including the entire truncated minute and both fold occurrences. */
function exitRowTimeWindow(setAt) {
  if (typeof setAt !== 'string') return null;
  const match = /^(20\d{2})-(\d{2})-(\d{2}) (\d{2}):(\d{2}) ET$/.exec(setAt);
  if (!match || match[0] !== setAt) return null;
  const [, year, month, day, hour, minute] = match.map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  // Date.UTC rolls impossible calendar fields forward; require an exact round trip first.
  const expected = `${setAt.slice(0, 10)}T${setAt.slice(11, 16)}:00.000Z`;
  if (new Date(wall).toISOString() !== expected) return null;
  const candidates = [];
  // NY's offsets in 2000–2099 are whole hours. This bounded search delegates gap/fold rules to Intl.
  for (let offsetHours = -14; offsetHours <= 14; offsetHours++) {
    const candidate = wall + offsetHours * 3_600_000;
    const parts = Object.fromEntries(NEW_YORK_MINUTE.formatToParts(candidate).map(p => [p.type, p.value]));
    if (`${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}` === setAt.slice(0, 16)) candidates.push(candidate);
  }
  return candidates.length ? { earliest: Math.min(...candidates), latestEnd: Math.max(...candidates) + 60_000 } : null;
}

function exitToken(value, name, grammar) {
  const matches = [...value.matchAll(new RegExp(`(?:^|\\s)${name}=([^\\s]*)`, 'g'))];
  if (matches.length !== 1) return null;
  const token = matches[0][1];
  return grammar.exec(token)?.[0] === token ? token : null;
}

/** PURE T4 snapshot parser: unreadable evidence anywhere refuses the entire snapshot. */
export function exitContinueLedger(text, { pr } = {}) {
  if (typeof text !== 'string') return { ok: false, why: 'exit ledger text unreadable' };
  if (!Number.isSafeInteger(pr) || pr <= 0) return { ok: false, why: 'exit ledger requested PR invalid' };
  const rows = [];
  let index = 0, firstGrantable = null;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const position = index++;
    const refuse = why => ({ ok: false, why: `${why} (non-empty line ${position})` });
    let source;
    try { source = JSON.parse(line); } catch { return refuse('exit ledger JSON malformed'); }
    if (!source || typeof source !== 'object' || Array.isArray(source)) return refuse('exit ledger row is not an object');
    if (source.ruling && typeof source.ruling === 'object' && Object.hasOwn(source.ruling, 'key')) return refuse('exit ledger nested ruling.key refused');
    if (!Object.hasOwn(source, 'key') || typeof source.key !== 'string' || !source.key.trim()) return refuse('exit ledger key missing or blank');
    const classification = classifyExitKey(source.key);
    if (classification.kind === 'refuse') return refuse(classification.why);
    if (classification.kind !== 'pr' || classification.pr !== pr) continue;
    const value = source.new?.value;
    if (typeof source.setAt !== 'string' || typeof value !== 'string') return refuse('exit ledger row setAt or value is not a string');
    const row = { index: position, key: source.key, mainKeyed: classification.mainKeyed, setAt: source.setAt, value,
      valueSha256: createHash('sha256').update(Buffer.from(value, 'utf8')).digest('hex'),
      kind: classification.mainKeyed && /^continue\b/i.test(value) ? 'continue' : 'other',
      head: exitToken(value, 'head', /^[0-9a-f]{40}$/), repo: exitToken(value, 'repo', SLUG_RE) };
    rows.push(row);
    if (!firstGrantable && row.mainKeyed && row.kind === 'continue' && row.head && row.repo === EXIT_CONTINUE_REPO && exitRowTimeWindow(row.setAt)) firstGrantable = row;
  }
  return { ok: true, rows, authoritative: rows.at(-1) ?? null, firstGrantable };
}

/** PURE T2: every possible grant write precedes the post; every other row is strictly later. */
export function exitContinueGrantableAt(ledger, { createdAt } = {}) {
  if (!ledger || ledger.ok !== true || !Array.isArray(ledger.rows)) return { ok: false, why: 'exit ledger not readable' };
  const first = ledger.firstGrantable;
  if (!first || !ledger.rows.includes(first)) return { ok: false, why: 'no grantable row' };
  if (typeof createdAt !== 'string' || /^(20\d{2})-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.exec(createdAt)?.[0] !== createdAt) return { ok: false, why: 'exit grant createdAt invalid' };
  const posted = Date.parse(createdAt);
  if (!Number.isFinite(posted) || new Date(posted).toISOString() !== createdAt.replace('Z', '.000Z')) return { ok: false, why: 'exit grant createdAt invalid' };
  for (const row of ledger.rows) {
    const window = exitRowTimeWindow(row.setAt);
    if (!window) return { ok: false, why: `exit ledger row time unreadable (index ${row.index})` };
    if (row === first) {
      if (window.latestEnd > posted) return { ok: false, why: 'grantable row minute not fully before posting' };
    } else if (window.earliest <= posted) return { ok: false, why: `other exit row at or before posting (index ${row.index})` };
  }
  return { ok: true, row: first };
}
