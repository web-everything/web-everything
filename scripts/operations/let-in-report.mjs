#!/usr/bin/env node
/**
 * Read-only: the security seat's "could this let somebody in?" answer beside what the red team found on the same head.
 *   node scripts/operations/let-in-report.mjs [--since=<date>] [--json]
 * It prints neither `way` nor any finding text. It changes nothing.
 */
import { closeSync, openSync, readSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sharedRunsDir } from './run-store.mjs';
import { parseRunRecord } from './run-record.mjs';
import { readStore, resolveScorecardStorePath } from '../conveyor/run-scorecard-store.mjs';
import { couldLetSomebodyIn } from '../lib/could-let-somebody-in.mjs';
import { completedRedTeamSeat, isSecurityFinding } from '../lib/red-team-run-result.mjs';
import { FINDING_CLASSES } from '../lib/finding-class-policy.mjs';
import { recordedBreak } from '../lib/review-red-team-policy.mjs';

export const REPORT_LIMITS = Object.freeze({ records: 5000, recordBytes: 8 * 1024 * 1024, storeBytes: 256 * 1024 * 1024 });

const isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const validPr = (v) => ['number', 'string'].includes(typeof v) && Number.isSafeInteger(Number(v)) && Number(v) > 0;
const combination = (r) => JSON.stringify([r.question, r.model, r.effort]);
const headKey = (repo, pr, head) => `${String(repo).toLowerCase()}#${Number(pr)}@${head}`;

const pick = (object, keys) => Object.fromEntries(keys.filter((k) => object?.[k] !== undefined).map((k) => [k, object[k]]));

/** Only what `answerOf` reads, so that a whole run record is not held while the others are read. */
const slim = (run) => ({
  ...pick(run, ['op']),
  input: pick(run.input, ['repo', 'pr']),
  verdict: pick(run.verdict, ['letIn']),
  findings: { read: pick(run.findings?.read, ['repo', 'pr', 'netBasis', 'netChangedFiles', 'netRenameSources',
    'degraded', 'headMismatch', 'headUnpinned']) },
  telemetry: (Array.isArray(run.telemetry) ? run.telemetry : []).filter((t) => t?.step === 'judgeSecurity').slice(-1),
});

/** When the security seat finished; a record without that time is ordered by its file's. */
function answeredAt(run, fallback) {
  const rows = (Array.isArray(run.stepTimings) ? run.stepTimings : []).filter((t) => t?.step === 'judgeSecurity');
  const at = Date.parse(rows.at(-1)?.finishedAt);
  return Number.isFinite(at) ? at : fallback;
}

/** JSON has no field offsets: read the full record, bounded even if it grows after stat, then retain only slim.
 * `read` exposes the actual byte ranges to deterministic tests. An extra byte detects an oversized record. */
function readRecord(path, maxBytes, read) {
  const fd = openSync(path, 'r');
  try {
    const chunks = [];
    let position = 0;
    while (position <= maxBytes) {
      const buffer = Buffer.alloc(Math.min(64 * 1024, maxBytes + 1 - position));
      const bytes = read(fd, buffer, 0, buffer.length, position);
      if (!bytes) return Buffer.concat(chunks, position).toString('utf8');
      position += bytes;
      if (position > maxBytes) throw new Error('oversized');
      chunks.push(buffer.subarray(0, bytes));
    }
    throw new Error('oversized');
  } finally { closeSync(fd); }
}

/** The newest review-pr records, bounded in number, bytes read and retained fields. Damaged records are skipped. */
export function readReviewRecords(dir, { since = 0, limits = REPORT_LIMITS, read = readSync } = {}) {
  let damaged = 0, names;
  try { names = readdirSync(dir); } catch { return { records: [], damaged, overLimit: 0, unreadable: true }; }
  const files = [];
  for (const name of names) {
    if (!name.startsWith('review-pr-') || !name.endsWith('.json')) continue;
    try {
      const stat = statSync(join(dir, name));
      if (stat.isFile() && stat.mtimeMs >= since) files.push({ path: join(dir, name), at: stat.mtimeMs, size: stat.size });
    } catch { damaged += 1; }
  }
  files.sort((a, b) => b.at - a.at);
  const records = [];
  for (const file of files.slice(0, limits.records)) {
    try {
      if (file.size > limits.recordBytes) throw new Error('oversized');
      const parsed = parseRunRecord(readRecord(file.path, limits.recordBytes, read));
      if (!parsed.ok) throw new Error('damaged');
      // A file written before `since` cannot hold an answer after it; a later write can still hold an older one.
      const at = answeredAt(parsed.record, file.at);
      if (at >= since) records.push({ run: slim(parsed.record), at });
    } catch { damaged += 1; }
  }
  return { records, damaged, overLimit: Math.max(0, files.length - limits.records), unreadable: false };
}

/** One answered review run, or `null`. Model and effort are what ran (telemetry), else what was asked for. */
function answerOf({ run, at }) {
  const letIn = run?.verdict?.letIn;
  const read = run?.findings?.read;
  const head = read?.netBasis?.rev;
  if (run?.op !== 'review-pr' || !isRecord(letIn) || !['no', 'yes', 'none'].includes(letIn.answer) || !head) return null;
  const ran = (Array.isArray(run.telemetry) ? run.telemetry : []).filter((t) => t?.step === 'judgeSecurity').at(-1);
  const rawPr = run.input?.pr ?? read.pr;
  if (!validPr(rawPr)) throw new Error('damaged PR identity');
  const repo = String(run.input?.repo || read.repo || ''), pr = Number(rawPr);
  const paths = [read.netChangedFiles, read.netRenameSources ?? []].every(Array.isArray)
    ? [...read.netChangedFiles, ...read.netRenameSources ?? []] : [];
  return {
    at, repo, pr, head,
    answer: letIn.answer,
    ...(typeof letIn.reason === 'string' ? { reason: letIn.reason === 'missing' ? 'missing' : 'malformed' } : {}),
    ...(letIn.remark ? { remark: 'way missing' } : {}),
    question: String(letIn.question ?? ''),
    model: String(ran?.model ?? letIn.model ?? ''),
    effort: String(ran?.effort ?? letIn.effort ?? ''),
    pathList: couldLetSomebodyIn({ repo, paths,
      complete: read.degraded !== true && read.headMismatch !== true && read.headUnpinned !== true }).answer ? 'way in' : 'no way in',
  };
}

function tokensOf(row) {
  const u = isRecord(row.usage) ? row.usage : {};
  const total = [row.tokens, u.total_tokens].find(Number.isFinite);
  if (total !== undefined) return total;
  const parts = [u.input_tokens, u.output_tokens].filter(Number.isFinite);
  return parts.length ? parts.reduce((a, b) => a + b, 0) : null;
}

/** Cost of every red-team row of one head, failed attempts included: tokens, else minutes, else unknown. */
function costOf(rows) {
  const tokens = rows.map(tokensOf);
  if (tokens.every((n) => n !== null)) return { tokens: tokens.reduce((a, b) => a + b, 0) };
  if (rows.every((r) => Number.isFinite(r.durationMs))) {
    return { minutes: Math.round(rows.reduce((a, r) => a + r.durationMs, 0) / 6000) / 10 };
  }
  return { unknown: true };
}

/** What the red team ended with on one head, or `null` when none finished. */
function redTeamOf(rows) {
  const finished = rows.filter(completedRedTeamSeat);
  if (!finished.length) return null;
  const listed = (row) => (Array.isArray(row.findings) ? row.findings.filter(isRecord) : []);
  const confirmedOf = (row) => listed(row).filter(recordedBreak)
    .map((f) => ({ security: isSecurityFinding(f), class: FINDING_CLASSES.includes(f.findingClass) ? f.findingClass : 'unclassified' }));
  const last = finished.at(-1);
  const confirmed = confirmedOf(last);
  return {
    breaks: listed(last).length,
    confirmed: confirmed.length,
    confirmedSecurity: confirmed.map((c) => `${c.security ? 'security' : 'not security'} (${c.class})`),
    // Any finished pass on this head counts: a later clean one does not take a confirmed way in back.
    securityBreak: finished.some((row) => confirmedOf(row).some((c) => c.security)),
    cost: costOf(rows),
  };
}

/**
 * @param {{records: Array<{run: object, at: number}>, rows: Array<object>}} o
 * Only answers with the newest question, model and effort are counted; `leftOut` says how many were not.
 */
export function buildLetInReport({ records, rows }) {
  let damaged = 0;
  const answers = [];
  for (const record of records) {
    try { const a = answerOf(record); if (a) answers.push(a); } catch { damaged += 1; }
  }
  const redTeams = new Map();
  for (const row of rows) {
    if (!isRecord(row)) { damaged += 1; continue; }
    if (row.seat !== 'red-team' || !row.rev) continue;
    if (typeof row.repo !== 'string' || typeof row.rev !== 'string' || !validPr(row.pr)) {
      damaged += 1;
      continue;
    }
    const key = headKey(row.repo, row.pr, row.rev);
    const held = redTeams.get(key);
    if (held) held.push(row); else redTeams.set(key, [row]);
  }
  const results = new Map();
  const resultOf = (key) => {
    if (!results.has(key)) results.set(key, redTeams.has(key) ? redTeamOf(redTeams.get(key)) : null);
    return results.get(key);
  };
  answers.sort((a, b) => b.at - a.at);
  const newest = answers[0] ? combination(answers[0]) : null;
  const heads = new Map();
  let leftOut = 0;
  for (const a of answers) {
    const key = headKey(a.repo, a.pr, a.head);
    let redTeam;
    try { redTeam = resultOf(key); } catch { damaged += 1; continue; }
    if (!redTeam) continue;
    if (combination(a) !== newest) { leftOut += 1; continue; }
    const held = heads.get(key);
    if (held) { held.saidNo ||= a.answer === 'no'; continue; }
    heads.set(key, { answer: a, redTeam, saidNo: a.answer === 'no' });
  }
  const lines = [...heads.values()].map(({ answer: { at: _at, question: _q, model: _m, effort: _e, ...a }, redTeam }) => {
    const { securityBreak: _s, ...result } = redTeam;
    return { request: `${a.repo}#${a.pr}`, head: a.head, answer: a.answer, ...(a.reason ? { reason: a.reason } : {}),
      ...(a.remark ? { remark: a.remark } : {}), pathList: a.pathList, ...result };
  });
  const found = [...heads.values()];
  const count = (test) => found.filter(test).length;
  const total = (unit) => Math.round(lines.reduce((a, l) => a + (l.cost[unit] ?? 0), 0) * 10) / 10;
  const [question, model, effort] = newest ? JSON.parse(newest) : [];
  return {
    counted: newest ? { question, model, effort } : null,
    leftOut,
    damaged,
    lines,
    sums: {
      heads: lines.length,
      no: count((h) => h.answer.answer === 'no'),
      yes: count((h) => h.answer.answer === 'yes'),
      none: count((h) => h.answer.answer === 'none'),
      breaks: lines.reduce((a, l) => a + l.breaks, 0),
      confirmed: lines.reduce((a, l) => a + l.confirmed, 0),
      headsWithSecurityBreak: count((h) => h.redTeam.securityBreak),
      tokens: total('tokens'),
      minutes: total('minutes'),
      costUnknown: count((h) => h.redTeam.cost.unknown === true),
    },
    noBesideSecurityBreak: found.filter((h) => h.saidNo && h.redTeam.securityBreak)
      .map((h) => ({ request: `${h.answer.repo}#${h.answer.pr}`, head: h.answer.head })),
  };
}

const costText = (c) => (c.tokens !== undefined ? `${c.tokens} tokens` : c.minutes !== undefined ? `${c.minutes} min` : 'unknown');

export function renderLetInReport(report) {
  const { sums: s, counted: c } = report;
  return [
    c ? `Counted: question ${c.question}, model ${c.model}, effort ${c.effort}. Left out (older combination): ${report.leftOut}.`
      : 'No answered review yet.',
    'request | head | answer | path list | breaks | confirmed | confirmed ones | red-team cost',
    ...report.lines.map((l) => [l.request, l.head.slice(0, 12),
      `${l.answer}${l.reason ? ` (${l.reason})` : ''}${l.remark ? ` (${l.remark})` : ''}`, l.pathList, l.breaks, l.confirmed,
      l.confirmedSecurity.join(', ') || '-', costText(l.cost)].join(' | ')),
    `Sums: ${s.heads} head(s); no ${s.no}, yes ${s.yes}, none ${s.none} (none counts as yes); ${s.breaks} break(s), `
      + `${s.confirmed} confirmed; ${s.headsWithSecurityBreak} head(s) with a confirmed security break; `
      + `${s.tokens} tokens + ${s.minutes} min, ${s.costUnknown} unknown.`,
    `Damaged records skipped: ${report.damaged}.`,
    `"no" beside a confirmed security break: ${report.noBesideSecurityBreak.length}`,
    ...report.noBesideSecurityBreak.map((n) => `  ${n.request} ${n.head}`),
  ].join('\n');
}

export function runLetInReport(argv = process.argv.slice(2), env = process.env) {
  let since = 0, json = false;
  for (const arg of argv) {
    if (arg === '--json') json = true;
    else if (arg.startsWith('--since=') && Number.isFinite(Date.parse(arg.slice(8)))) since = Date.parse(arg.slice(8));
    else return { code: 2, text: 'usage: let-in-report.mjs [--since=<date>] [--json]' };
  }
  const found = readReviewRecords(env.OPERATION_RUNS_DIR?.trim() || sharedRunsDir(env), { since });
  if (found.unreadable) return { code: 1, text: 'let-in-report: the run records could not be read' };
  let rows;
  try {
    const path = resolveScorecardStorePath(env);
    let size = 0;
    try { size = statSync(path).size; } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (size > REPORT_LIMITS.storeBytes) throw new Error('oversized');
    rows = readStore({ path, strict: true }).records;
    if (!Array.isArray(rows)) throw new Error('malformed');
  } catch { return { code: 1, text: 'let-in-report: the red-team usage records could not be read' }; }
  const report = buildLetInReport({ records: found.records, rows });
  report.damaged += found.damaged;
  report.recordsOverLimit = found.overLimit;
  const over = found.overLimit ? `\nRecords beyond the limit, not read: ${found.overLimit}.` : '';
  return { code: 0, text: json ? JSON.stringify(report, null, 2) : `${renderLetInReport(report)}${over}` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { code, text } = runLetInReport();
  process.stdout.write(`${text}\n`);
  process.exitCode = code;
}
