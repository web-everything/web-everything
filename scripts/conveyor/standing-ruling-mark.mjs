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
 */
import { createHash } from 'node:crypto';
import { CONSTELLATION_REPOS } from '../lib/constellation-repos.mjs';
import { isTrustedMarkerAuthor, OPERATOR_LOGINS } from '../lib/marker-authorship.mjs';

export const STANDING_RULING_MARKER = '🧭 standing ruling — automatic review round grant';
export const STANDING_RULING_KIND = 'auto-round-grant';
/** Option B's hard ceiling: a ruling record may lower it, never raise it. */
export const STANDING_RULING_MAX_PER_PR = 3;
const RECORD_RE = /^<!-- standing-ruling: (.+) -->$/gm;
const SLUG_RE = /^[^/\s]+\/[^/\s]+$/;
const isOperator = (login) => typeof login === 'string' && OPERATOR_LOGINS.includes(login.toLowerCase());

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
  if (!isOperator(issue.author?.login)) return { ok: false, why: 'ruling issue is not operator-authored' };
  if (issue.lastEditedAt && !isOperator(issue.editor?.login)) return { ok: false, why: 'ruling issue was last edited by a non-operator' };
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

export const EXIT_CONTINUE_RULING_MARKER = '🧭 standing ruling — delegated exit-continue round grant';
export const EXIT_CONTINUE_RULING_KIND = 'exit-continue';
export const EXIT_CONTINUE_REPO = CONSTELLATION_REPOS.we.slug;
export const EXIT_CONTINUE_LIFETIME_PER_PR = 1;
export const EXIT_CONTINUE_BOUNDS_LINE = `Bounds: +1 review round per PR for its whole life, from one recorded CONTINUE exit ruling (revoking and re-granting never adds another); repo ${EXIT_CONTINUE_REPO} only; the ledger row must name the PR's exact head and this repo, and its text is copied verbatim; posted by the automation for the orchestrator, who confirms by role, never as the PR's builder or preparer. Close this issue to revoke.`;

/** PURE: Lock 1's distinct, once-per-PR operator ruling. No consumer grants credit here. */
export function buildExitContinueRulingBody({ ruledAt, confirmedAt, words }) {
  const record = { version: 1, kind: EXIT_CONTINUE_RULING_KIND, scope: 'exit-ruling', by: 1,
    maxPerPr: EXIT_CONTINUE_LIFETIME_PER_PR, repos: [EXIT_CONTINUE_REPO], ruledAt, confirmedAt,
    delegate: 'orchestrator', confirmerExclusion: 'role' };
  const json = JSON.stringify(record).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  return [EXIT_CONTINUE_RULING_MARKER, '', String(words).replace(/</g, '&lt;').replace(/>/g, '&gt;'), '',
    EXIT_CONTINUE_BOUNDS_LINE, '', `<!-- standing-ruling: ${json} -->`].join('\n');
}

/** PURE: operator authorship and last-editor checks mirror the existing card-only verifier. */
export function verifyExitContinueRuling(issue, { repo }) {
  if (!issue || typeof issue !== 'object' || Array.isArray(issue)) return { ok: false, why: 'no issue' };
  if (typeof repo !== 'string' || !SLUG_RE.test(repo) || repo !== EXIT_CONTINUE_REPO) return { ok: false, why: 'bad repo' };
  if (!Number.isSafeInteger(issue.number) || issue.number <= 0) return { ok: false, why: 'no issue number' };
  if (String(issue.state ?? '').toUpperCase() !== 'OPEN') return { ok: false, why: 'ruling issue is not open (revoked)' };
  if (!isOperator(issue.author?.login)) return { ok: false, why: 'ruling issue is not operator-authored' };
  if (issue.lastEditedAt && !isOperator(issue.editor?.login)) return { ok: false, why: 'ruling issue was last edited by a non-operator' };
  const body = String(issue.body ?? '').replace(/\r\n/g, '\n');
  if (!body.startsWith(EXIT_CONTINUE_RULING_MARKER + '\n')) return { ok: false, why: 'no exit-continue standing-ruling marker' };
  const matches = [...body.matchAll(RECORD_RE)];
  if (matches.length !== 1) return { ok: false, why: 'expected exactly one standing-ruling record' };
  let r;
  try { r = JSON.parse(matches[0][1]); } catch { return { ok: false, why: 'unparseable standing-ruling record' }; }
  if (r?.version !== 1 || r.kind !== EXIT_CONTINUE_RULING_KIND || r.scope !== 'exit-ruling') return { ok: false, why: 'not an exit-continue exit-ruling' };
  if (r.by !== 1 || r.maxPerPr !== EXIT_CONTINUE_LIFETIME_PER_PR) return { ok: false, why: 'exit-continue bounds must be 1' };
  if (r.delegate !== 'orchestrator' || r.confirmerExclusion !== 'role') return { ok: false, why: 'exit-continue confirmer invalid' };
  if (![r.ruledAt, r.confirmedAt].every(d => typeof d === 'string' && d.length === 10 && /^\d{4}-\d{2}-\d{2}$/.test(d))) return { ok: false, why: 'ruling dates missing' };
  if (!Array.isArray(r.repos) || r.repos.length !== 1 || r.repos[0] !== EXIT_CONTINUE_REPO) return { ok: false, why: 'exit-continue ruling repos invalid' };
  return { ok: true, id: `${repo}#${issue.number}`, author: issue.author.login.toLowerCase() };
}

/** PURE: a malformed higher-numbered issue cannot hide a valid lower-numbered ruling. */
export function pickExitContinueRuling(issues, { repo }) {
  const valid = (Array.isArray(issues) ? issues : []).map(i => verifyExitContinueRuling(i, { repo })).filter(r => r.ok);
  valid.sort((a, b) => Number(b.id.split('#')[1]) - Number(a.id.split('#')[1]));
  return valid[0] ?? null;
}

// Round-trip calendar fields: Date's silent overflow must never turn an impossible time into evidence.
function utcInstant({ year, month, day, hour, minute, second = 0, millisecond = 0 }) {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, millisecond);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day
    || date.getUTCHours() !== hour || date.getUTCMinutes() !== minute || date.getUTCSeconds() !== second) return null;
  return date.getTime();
}

const NEW_YORK_TIME = new Intl.DateTimeFormat('en-US-u-ca-iso8601-nu-latn', {
  timeZone: 'America/New_York', hourCycle: 'h23', era: 'short',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});
function newYorkParts(instant) {
  const parts = Object.fromEntries(NEW_YORK_TIME.formatToParts(instant).map(p => [p.type, p.value]));
  return { year: parts.era === 'BC' ? 1 - Number(parts.year) : Number(parts.year), month: Number(parts.month),
    day: Number(parts.day), hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second) };
}

/** Exact ET wall time. Probe both sides of the date for offsets; a gap has no candidate, a fold takes the first. */
function exitRowTime(setAt) {
  if (typeof setAt !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}) ET$/.exec(setAt);
  if (!match || match[0] !== setAt) return null;
  const [, year, month, day, hour, minute] = match.map(Number);
  const wall = utcInstant({ year, month, day, hour, minute });
  if (wall === null) return null;
  const candidates = [];
  for (const shift of [-86400000, 0, 86400000]) {
    const sample = wall + shift;
    const offset = utcInstant(newYorkParts(sample)) - sample;
    const candidate = wall - offset;
    const parts = newYorkParts(candidate);
    if (parts.year === year && parts.month === month && parts.day === day && parts.hour === hour
      && parts.minute === minute && parts.second === 0) candidates.push(candidate);
  }
  return candidates.length ? Math.min(...candidates) : null;
}

function parseCreationTime(createdAt) {
  if (typeof createdAt !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?Z$/.exec(createdAt);
  if (!match || match[0] !== createdAt) return null;
  const [, year, month, day, hour, minute, second] = match.map(Number);
  const millisecond = Number((match[7] ?? '').slice(0, 3).padEnd(3, '0'));
  return utcInstant({ year, month, day, hour, minute, second, millisecond });
}

// Count malformed/empty occurrences too: a second token can only remove evidence.
function exitToken(value, name, grammar) {
  const matches = [...value.matchAll(new RegExp(`(?:^|\\s)${name}=([^\\s]*)`, 'g'))];
  if (matches.length !== 1 || !grammar.test(matches[0][1])) return null;
  return matches[0][1];
}

/** PURE: parse all lines before matching keys. Any unreadable line refuses the entire snapshot (T4). */
export function exitContinueLedger(text, { pr }) {
  if (typeof text !== 'string') return { ok: false, why: 'exit ledger is not text' };
  if (!Number.isSafeInteger(pr) || pr <= 0) return { ok: false, why: 'invalid exit ledger PR' };
  const rows = [];
  let index = 0;
  let firstGrantable = null;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const rowIndex = index++;
    const refuse = why => ({ ok: false, why: `exit ledger row ${rowIndex}: ${why}` });
    let source;
    try { source = JSON.parse(line); } catch { return refuse('unparseable JSON'); }
    if (!source || typeof source !== 'object' || Array.isArray(source)) return refuse('not an object');
    if (source.ruling && typeof source.ruling === 'object' && Object.hasOwn(source.ruling, 'key')) return refuse('nested ruling.key');
    const key = source.key;
    if (typeof key !== 'string' || !key.trim()) return refuse('missing or invalid key');
    const match = /^review\.loop\.exit\.pr(\d+)(\.final)?$/i.exec(key);
    if (!match || match[0] !== key) {
      if (/^\s*review\.loop\.exit\.pr\d+/i.test(key)) return refuse('malformed exit key');
      continue;
    }
    const number = Number(match[1]);
    if (!Number.isSafeInteger(number) || number <= 0) return refuse('invalid exit PR number');
    if (number !== pr) continue;
    const setAt = source.setAt;
    const value = source.new?.value;
    if (typeof setAt !== 'string' || typeof value !== 'string') return refuse('non-string setAt or value');
    const mainKeyed = /^review\.loop\.exit\.pr(\d+)(?:\.final)?$/.test(key);
    const kind = mainKeyed && /^continue\b/i.test(value) ? 'continue' : 'other';
    const head = exitToken(value, 'head', /^[0-9a-f]{40}$/);
    const repo = exitToken(value, 'repo', SLUG_RE);
    const row = { index: rowIndex, key, mainKeyed, setAt, value,
      valueSha256: createHash('sha256').update(Buffer.from(value, 'utf8')).digest('hex'), kind, head, repo };
    rows.push(row);
    if (!firstGrantable && mainKeyed && kind === 'continue' && head !== null && repo === EXIT_CONTINUE_REPO
      && exitRowTime(setAt) !== null) firstGrantable = row;
  }
  return { ok: true, rows, authoritative: rows.at(-1) ?? null, firstGrantable };
}

/** PURE: firstGrantable must exist by posting; every other row, even an earlier PARK, must be strictly after. */
export function exitContinueGrantableAt(ledger, { createdAt }) {
  if (ledger?.ok !== true) return { ok: false, why: 'exit ledger unavailable' };
  if (!ledger.firstGrantable) return { ok: false, why: 'no grantable row' };
  const posted = parseCreationTime(createdAt);
  if (posted === null) return { ok: false, why: 'invalid GitHub createdAt' };
  if (!Array.isArray(ledger.rows) || !ledger.rows.includes(ledger.firstGrantable)) return { ok: false, why: 'invalid exit ledger rows' };
  for (const row of ledger.rows) {
    const time = exitRowTime(row.setAt);
    if (time === null) return { ok: false, why: `exit ledger row ${row.index}: unparseable setAt` };
    if (row === ledger.firstGrantable && time > posted) return { ok: false, why: `exit ledger row ${row.index}: grantable row after createdAt` };
    if (row !== ledger.firstGrantable && time <= posted) return { ok: false, why: `exit ledger row ${row.index}: other row at or before createdAt` };
  }
  return { ok: true, row: ledger.firstGrantable };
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
