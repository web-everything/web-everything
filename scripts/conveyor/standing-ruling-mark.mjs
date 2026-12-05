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
import { isTrustedMarkerAuthor, OPERATOR_LOGINS } from '../lib/marker-authorship.mjs';
import { createHash } from 'node:crypto';
import { ghRepoSlug } from '../lib/constellation-repos.mjs';

export const STANDING_RULING_MARKER = '🧭 standing ruling — automatic review round grant';
export const STANDING_RULING_KIND = 'auto-round-grant';
/** Option B's hard ceiling: a ruling record may lower it, never raise it. */
export const STANDING_RULING_MAX_PER_PR = 3;
export const EXIT_CONTINUE_RULING_MARKER = '🧭 standing ruling — delegated exit-continue round grant';
export const EXIT_CONTINUE_RULING_KIND = 'exit-continue';
export const EXIT_CONTINUE_REPO = ghRepoSlug('we');
export const EXIT_CONTINUE_LIFETIME_PER_PR = 1;
export const EXIT_CONTINUE_BOUNDS_LINE = `Bounds: +1 review round per PR for its whole life, from one recorded CONTINUE exit ruling (revoking and re-granting never adds another); repo ${EXIT_CONTINUE_REPO} only; the ledger row must name the PR's exact head and this repo, and its text is copied verbatim; posted by the automation for the orchestrator, who confirms by role, never as the PR's builder or preparer. Close this issue to revoke.`;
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

/** Fixed delegation: settings and issue fields cannot widen any bound. */
export function buildExitContinueRulingBody({ ruledAt, confirmedAt, words }) {
  const record = { version: 1, kind: EXIT_CONTINUE_RULING_KIND, scope: 'exit-ruling', by: 1, maxPerPr: 1,
    repos: [EXIT_CONTINUE_REPO], ruledAt, confirmedAt, delegate: 'orchestrator', confirmerExclusion: 'role' };
  return [EXIT_CONTINUE_RULING_MARKER, '', String(words).replace(/</g, '&lt;').replace(/>/g, '&gt;'), '',
    EXIT_CONTINUE_BOUNDS_LINE, '', `<!-- standing-ruling: ${JSON.stringify(record)} -->`].join('\n');
}

export function verifyExitContinueRuling(issue, { repo }) {
  const refuse = why => ({ ok: false, why });
  if (repo !== EXIT_CONTINUE_REPO) return refuse(`exit-continue ruling covers ${EXIT_CONTINUE_REPO} only`);
  if (!Number.isSafeInteger(issue?.number) || issue.number <= 0) return refuse('no issue number');
  if (String(issue.state ?? '').toUpperCase() !== 'OPEN') return refuse('ruling issue is not open (revoked)');
  if (!isOperator(issue.author?.login)) return refuse('ruling issue is not operator-authored');
  if (issue.lastEditedAt && !isOperator(issue.editor?.login)) return refuse('ruling issue was last edited by a non-operator');
  const body = String(issue.body ?? '').replace(/\r\n/g, '\n');
  if (!body.startsWith(EXIT_CONTINUE_RULING_MARKER + '\n')) return refuse('no exit-continue standing-ruling marker');
  const records = [...body.matchAll(RECORD_RE)];
  if (records.length !== 1) return refuse('expected exactly one standing-ruling record');
  let r;
  try { r = JSON.parse(records[0][1]); } catch { return refuse('unparseable standing-ruling record'); }
  if (r?.version !== 1 || r.kind !== EXIT_CONTINUE_RULING_KIND || r.scope !== 'exit-ruling'
    || r.by !== 1 || r.maxPerPr !== EXIT_CONTINUE_LIFETIME_PER_PR || r.delegate !== 'orchestrator' || r.confirmerExclusion !== 'role'
    || !Array.isArray(r.repos) || r.repos.length !== 1 || r.repos[0] !== EXIT_CONTINUE_REPO) return refuse('invalid exit-continue bounds');
  if (![r.ruledAt, r.confirmedAt].every(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))) return refuse('ruling dates missing');
  return { ok: true, id: `${repo}#${issue.number}`, author: issue.author.login.toLowerCase() };
}

export function pickExitContinueRuling(issues, { repo }) {
  return (Array.isArray(issues) ? issues : []).map(i => verifyExitContinueRuling(i, { repo })).filter(r => r.ok)
    .sort((a, b) => Number(b.id.split('#')[1]) - Number(a.id.split('#')[1]))[0] ?? null;
}

// This leaf cannot import the grant reader: it is itself a review-authorization floor.
// Keep the Eastern-time verification local; the independently staged reader checks the same wall time.
function exitContinueRowTime(setAt) {
  if (typeof setAt !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(?: ET)?$/.exec(setAt);
  if (!m) return null;
  const [y, month, d, h, min, s] = m.slice(1).map(v => Number(v ?? 0));
  const wall = Date.UTC(y, month - 1, d, h, min, s);
  const format = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  for (const offset of [4, 5]) {
    const at = wall + offset * 3600_000;
    if (!Number.isFinite(at)) continue;
    const parts = Object.fromEntries(format.formatToParts(at).map(p => [p.type, p.value]));
    if ([parts.year, parts.month, parts.day, parts.hour, parts.minute, parts.second].map(Number)
      .every((v, i) => v === [y, month, d, h, min, s][i])) return new Date(at).toISOString();
  }
  return null;
}

/** One token of this kind, bounded by whitespace; a malformed/repeated token refuses that binding. */
function ledgerToken(value, name, pattern) {
  const tokens = [...value.matchAll(new RegExp(`(?:^|\\s)${name}=([^\\s]*)`, 'g'))];
  return tokens.length === 1 && pattern.test(tokens[0][1]) ? tokens[0][1] : null;
}

/** PURE: exact JSON-decoded words, file-order authority and permanent first grantable row. */
export function exitContinueLedger(text, { pr }) {
  if (typeof text !== 'string' || !Number.isSafeInteger(Number(pr)) || Number(pr) <= 0) return { ok: false, why: 'exit rulings input invalid' };
  const rows = [];
  for (const [index, line] of text.split('\n').filter(l => l.trim()).entries()) {
    let r;
    try { r = JSON.parse(line); }
    catch {
      const decoded = line.replace(/\\u([0-9a-f]{4})/gi, (_escape, hex) => String.fromCharCode(parseInt(hex, 16)));
      const namedPrs = [...decoded.matchAll(/review\.loop\.exit\.pr(\d+)(?=[".]|$)/gi)];
      // A reference in another field cannot identify a damaged key. Skip only a complete,
      // leading key for another PR, with no second key that could conceal a revocation.
      const field = /^\s*\{\s*("(?:[^"\\]|\\.)*")\s*:\s*("(?:[^"\\]|\\.)*")(?=\s*(?:[,}]|$))/.exec(line);
      let key;
      try { if (field && JSON.parse(field[1]) === 'key') key = JSON.parse(field[2]); } catch { /* incomplete key */ }
      const otherPr = typeof key === 'string' && /^review\.loop\.exit\.pr(\d+)(\.final)?$/i.exec(key);
      if (otherPr && Number(otherPr[1]) !== Number(pr) && [...decoded.matchAll(/"key"\s*:/g)].length === 1
        && namedPrs.length && namedPrs.every(match => Number(match[1]) !== Number(pr))) continue;
      return { ok: false, why: `exit rulings malformed line ${index}` };
    }
    const match = typeof r?.key === 'string' && /^review\.loop\.exit\.pr(\d+)(\.final)?$/i.exec(r.key);
    if (!match || Number(match[1]) !== Number(pr)) continue;
    if (typeof r.setAt !== 'string' || typeof r.new?.value !== 'string') return { ok: false, why: `exit rulings invalid row ${index}` };
    const value = r.new.value;
    rows.push({ index, key: r.key, setAt: r.setAt, value, valueSha256: createHash('sha256').update(Buffer.from(value, 'utf8')).digest('hex'),
      kind: /^continue\b/i.test(value) ? 'continue' : 'other', head: ledgerToken(value, 'head', /^[0-9a-f]{40}$/),
      repo: ledgerToken(value, 'repo', /^[^/\s]+\/[^/\s]+$/) });
  }
  return { ok: true, rows, authoritative: rows.at(-1) ?? null,
    firstGrantable: rows.find(r => r.kind === 'continue' && r.head && r.repo === EXIT_CONTINUE_REPO && exitContinueRowTime(r.setAt)) ?? null };
}
