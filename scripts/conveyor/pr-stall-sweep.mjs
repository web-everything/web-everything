/**
 * @file scripts/conveyor/pr-stall-sweep.mjs
 * @description THE AUTOMATIC PR STALL SWEEP. Rides the card-335 health PR
 *   job: every `intervalMinutes` it reads every open PR (read-only `pr-sweep` reader), judges round caps / referral holds,
 *   classifies each stalled row (`pr-stall-classify.mjs`). Only actionModes.restart-red-team=on executes, with proven
 *   dead ownership and locked execute-time budgets; every other action stays shadow, including global `on`.
 *   Settings: `prStallSweep` through the policy cascade (standard -> platform ->
 *   `we:scripts/settings/pr-stall-sweep.json` -> env `WE_PR_STALL_SWEEP_<KEY>`); any unusable mode or unreadable layer
 *   means off. Rate limits apply to "would do" too. Any incomplete read plans nothing. Audit log:
 *   `~/workspace/.operations/pr-stall-sweep/YYYY-MM.jsonl` (`WE_PR_STALL_SWEEP_DIR` only for a dir named `pr-stall-sweep`):
 *   `pass`, `would-do`, `would-skip`, `operator`, `intent`, `did`, `error`, and identity-bound `operator-reset`.
 */
import fs, { appendFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeSync, closeSync, unlinkSync } from 'node:fs';
import { types } from 'node:util';
import { execFileSync } from 'node:child_process';
import { readStatusSnapshot as defaultReadStatusSnapshot, deadRunOwed, planDeadRedTeamRun, settleDeadRedTeamRun } from '../lib/red-team-dead-run-settle.mjs';
import { readNamedCandidates, assertReviewRunEvidence } from '../lib/review-run-index.mjs';
import { NAME_RE, readRun, sharedRunsDir } from '../operations/run-store.mjs';
import { own, asText, optText, isoDate, denseArray, plainCopy, label, errText } from '../lib/strict-read.mjs';
import { runGhSync } from '../lib/gh-throttle.mjs';
import { homedir, hostname } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { dispatchManualPass } from '../operations/manual-daemon-pass-io.mjs';
import { isUnderTest } from '../lib/under-test.mjs';
import { readRedTeamStatus as defaultReadRedTeamStatus, readRecoveryWitness, redTeamStatusDir } from '../lib/drain-red-team-evidence.mjs';
import { pidNamespace, pidStartTime } from '../lib/pid-alive.mjs';
import { foreignStaleOwnerDead } from '../lib/red-team-foreign-host-stale.mjs';
import { readConfirmedBreaks } from '../lib/red-team-gate.mjs';
import { detectRoundCap, judgeRound } from '../lib/round-judge.mjs';
import { assessPrSweep } from '../operations/pr-sweep-core.mjs';
import { createPrSweepReader, STALLED_AFTER_ENV, tailOf } from '../operations/pr-sweep-io.mjs';
import { readSettings } from '../lib/settings-files.mjs';
import { withFileLock } from '../lib/atomic-json-file.mjs';
import { resolveRoundJudgeMode } from './round-judge-shadow.mjs';
import { classifyStall, JUDGED_STATES, CLASSIFY_DEFAULTS, CLASSIFY_VALID } from './pr-stall-classify.mjs';
import { resolveStallSweepSettings, STALL_SWEEP_DIR_ENV } from './pr-stall-settings.mjs';
export { resolveStallSweepSettings, STALL_SWEEP_MODES, STALL_SWEEP_MODE_ENV, STALL_SWEEP_DIR_ENV, STALL_SWEEP_DEFAULTS } from './pr-stall-settings.mjs';
const STALE_RUN_MS = 120 * 60_000;
const msg = errText;
const objectRow = p => p !== null && typeof p === 'object' && !Array.isArray(p);
const positive = v => Number.isSafeInteger(v) && v > 0;
const text = (v, max = 262_144, empty = true) => asText(v, { max, empty }).ok;
const shaValid = v => typeof v === 'string' && /^[0-9a-f]{40}$/i.test(v);

/** Only copied JSON-domain data enters field validation or downstream assessment. */
function describeCopiedPr(p) {
  const failures = new Map();
  const check = (field, value, valid) => {
    if (!valid && !failures.has(field)) failures.set(field, value == null ? 'missing' : 'invalid');
  };
  check('repo', p.repo, text(p.repo, 256, false));
  check('number', p.number, positive(p.number));
  check('headRefOid', p.headRefOid, shaValid(p.headRefOid));
  for (const field of ['updatedAt', 'createdAt', 'headCommittedAt']) check(field, p[field], isoDate(p[field]).ok);
  check('body', p.body, text(p.body));
  check('isDraft', p.isDraft, typeof p.isDraft === 'boolean');
  check('state', p.state, text(p.state, 256, false));
  for (const field of ['title', 'url']) if (Object.hasOwn(p, field)) check(field, p[field], text(p[field]));
  if (Object.hasOwn(p, 'headSha')) check('headSha', p.headSha, shaValid(p.headSha));
  const entries = (field, validate) => {
    const a = denseArray(p[field]); check(field, p[field], a.ok);
    if (a.ok) for (let i = 0; i < a.value.length; i++) validate(a.value[i], `${field}[${i}]`);
  };
  entries('statusCheckRollup', (c, field) => {
    if (!objectRow(c)) { check(field, c, false); return; }
    const name = c.name ?? c.context;
    check(field, name, text(name, 256));
    const states = [c.status, c.conclusion, c.state];
    const valid = states.every(v => optText(v, { max: 256 }).ok) && states.some(v => typeof v === 'string' && v !== '');
    check(field, states.find(v => v != null), valid);
    if (typeof c.status === 'string' && c.status.toUpperCase() === 'COMPLETED') check(`${field}.conclusion`, c.conclusion, text(c.conclusion, 256));
    for (const key of ['completedAt', 'createdAt', 'startedAt']) if (c[key] != null) check(`${field}.${key}`, c[key], isoDate(c[key]).ok);
  });
  entries('labels', (l, field) => {
    const value = typeof l === 'string' ? l : objectRow(l) ? l.name : undefined;
    check(field, objectRow(l) ? value : l, text(value));
  });
  entries('labelEvents', (e, field) => {
    if (!objectRow(e)) { check(field, e, false); return; }
    check(`${field}.label`, e.label, text(e.label)); check(`${field}.at`, e.at, isoDate(e.at).ok);
  });
  entries('comments', (c, field) => {
    if (!objectRow(c)) { check(field, c, false); return; }
    const login = objectRow(c.author) ? c.author.login : undefined;
    check(`${field}.author.login`, login, text(login));
    check(`${field}.body`, c.body, text(c.body)); check(`${field}.createdAt`, c.createdAt, isoDate(c.createdAt).ok);
    for (const key of ['id', 'databaseId']) if (Object.hasOwn(c, key)) check(`${field}.${key}`, c[key], typeof c[key] === 'string' || Number.isSafeInteger(c[key]));
    if (Object.hasOwn(c, 'url')) check(`${field}.url`, c.url, text(c.url));
    if (Object.hasOwn(c, 'user')) check(`${field}.user`, c.user, c.user === null || objectRow(c.user) && text(c.user.login, 256, false));
  });
  return [...failures].map(([field, reason]) => ({ field, reason }));
}
export function describeUnreadablePr(raw) {
  const copy = plainCopy(raw);
  if (!copy.ok) return [{ field: '$', reason: copy.reason }];
  return objectRow(copy.value) ? describeCopiedPr(copy.value) : [{ field: '$', reason: 'not an object' }];
}

/** Keep the inherited per-row diagnostics, without letting rejected rows prove completeness. */
function copySweepPrs(value) {
  const list = denseArray(value);
  const rows = [], errors = [];
  if (!list.ok) errors.push(`sweep: pr list unreadable (${list.reason})`);
  else for (let i = 0; i < list.value.length; i++) {
    const copy = plainCopy(list.value[i]);
    if (!copy.ok) { errors.push(`sweep row ${i}: ${copy.reason}`); continue; }
    const p = copy.value;
    if (!objectRow(p)) { errors.push(`sweep row ${i}: not an object`); continue; }
    const issues = describeCopiedPr(p);
    if (issues.length) errors.push(`sweep ${label(p.repo)}#${label(p.number)}: unreadable PR evidence (${issues.map(({ field, reason }) => `${field}: ${reason}`).join('; ')})`);
    else rows.push(p);
  }
  return { ok: true, value: rows, errors };
}

/** The only non-JSON envelope value is this explicitly allowed callback. Never invoke accessors. */
function copySweepHoldOptions(value) {
  const invalid = reason => ({ ok: false, reason });
  if (types.isProxy(value) || !objectRow(value)) return invalid('not a plain object');
  try {
    const proto = Object.getPrototypeOf(value);
    if (proto !== null && proto !== Object.prototype) return invalid('not a plain object');
    const keys = Reflect.ownKeys(value);
    if (keys.length > 1) return invalid('unknown keys');
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const copied = Object.create(null);
    for (const key of keys) {
      if (key !== 'cardReadable') return invalid('unknown key');
      const descriptor = descriptors[key];
      if (!Object.hasOwn(descriptor, 'value')) return invalid('accessor property');
      const callback = descriptor.value;
      if (typeof callback !== 'function') return invalid('cardReadable: not a function');
      copied.cardReadable = callback;
    }
    return { ok: true, value: copied };
  } catch { return invalid('unreadable properties'); }
}

const repoValid = value => typeof value === 'string' && value.length <= 200
  && /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9_.-]+$/.test(value)
  && !['.', '..'].includes(value.split('/')[1]);
const envelopeField = (required, validate, copy = plainCopy, defaultValue) => Object.freeze({ required, validate, copy, defaultValue });
const envelopeArray = validate => value => {
  const array = denseArray(value);
  return !array.ok ? array.reason : array.value.every(validate) ? null : 'invalid';
};
/** Completeness/liveness must be supplied. Only repository selection can mean an absent empty array. */
export const SWEEP_ENVELOPE_FIELDS = Object.freeze({
  now: envelopeField(true, v => typeof v === 'number' && Number.isFinite(v) && Number.isFinite(new Date(v).getTime()) ? null : 'invalid'),
  repos: envelopeField(false, envelopeArray(repoValid), plainCopy, () => []),
  liveJobs: envelopeField(true, envelopeArray(j => objectRow(j) && text(j.kind, 256, false) && text(j.source, 256, false)
    && positive(j.pr) && Object.hasOwn(j, 'repo') && (j.repo === null || text(j.repo, 256, false))
    && (!Object.hasOwn(j, 'startedAt') || typeof j.startedAt === 'number' && Number.isFinite(j.startedAt)))),
  drainSkips: envelopeField(true, envelopeArray(j => objectRow(j) && positive(j.num) && Object.hasOwn(j, 'repo')
    && (j.repo === null || text(j.repo, 256, false)) && text(j.kind, 256, false) && text(j.reason))),
  unreadable: envelopeField(true, envelopeArray(v => text(v, 200, false))),
  stalledAfterMinutes: envelopeField(false, v => typeof v === 'number' && Number.isFinite(v) && v > 0 ? null : 'invalid'),
  stalledAfterSource: envelopeField(false, v => text(v, 256, false) ? null : 'invalid'),
  holdOptions: envelopeField(false, () => null, copySweepHoldOptions),
  standDownLapse: envelopeField(false, v => v === 'on' || v === 'off' ? null : 'invalid'),
  prs: envelopeField(true, () => null, copySweepPrs),
});

/** Read only known own data descriptors, once, before assessment. Missing evidence never proves emptiness. */
export function readSweepSnapshot(raw) {
  const fatal = reason => ({ fatal: `snapshot unreadable (${reason})`, rows: [], errors: [] });
  if (raw === null || raw === undefined) return fatal('now: missing');
  if (typeof raw !== 'object') return fatal(`now: not an object (${typeof raw})`);
  if (types.isProxy(raw)) return fatal('now: proxy not allowed');
  if (!objectRow(raw)) return fatal('not an object');
  const proto = Object.getPrototypeOf(raw);
  if (proto !== null && proto !== Object.prototype) return fatal('not a plain object');
  const env = Object.create(null);
  let rows = [], errors = [];
  for (const [field, rule] of Object.entries(SWEEP_ENVELOPE_FIELDS)) {
    const descriptor = Object.getOwnPropertyDescriptor(raw, field);
    if (descriptor === undefined) {
      if (rule.required) return fatal(`${field}: missing`);
      if (rule.defaultValue) env[field] = rule.defaultValue();
      continue;
    }
    if (!Object.hasOwn(descriptor, 'value')) return fatal(`${field}: accessor property`);
    const copied = rule.copy(descriptor.value);
    if (!copied.ok) return fatal(`${field}: ${copied.reason}`);
    const reason = rule.validate(copied.value);
    if (reason) return fatal(`${field}: ${reason}`);
    if (field === 'prs') { rows = copied.value; errors = copied.errors; }
    else env[field] = copied.value;
  }
  return { fatal: null, env, rows, errors };
}

/** Only ESRCH proves absence; unexpected probe failures leave ownership unknown. */
export function pendingOwnerPidAlive(pid, kill = (p, s) => process.kill(p, s)) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return null;
  try { kill(pid, 0); return true; }
  catch (e) { return e?.code === 'ESRCH' ? false : e?.code === 'EPERM' ? true : null; }
}

/** Where `pr-sweep-io#resolveStalledAfter` took the threshold from (env > settings > standard), for the pass log. */
function stalledAfterSource(env) {
  const ok = (v) => v !== undefined && v !== null && v !== '' && Number(v) > 0;
  if (ok(env[STALLED_AFTER_ENV])) return 'env';
  try { if (ok(readSettings({})?.prSweep?.stalledAfterMinutes)) return 'settings'; } catch { return 'unknown'; }
  return 'standard';
}
/** The audit dir. The env override only counts for a directory named `pr-stall-sweep`. */
export function stallSweepDir(env = process.env) {
  const o = env?.[STALL_SWEEP_DIR_ENV]?.trim();
  if (o && basename(resolve(o)) === 'pr-stall-sweep') return resolve(o);
  return join(homedir(), 'workspace', '.operations', 'pr-stall-sweep');
}
const monthOf = (now) => new Date(now).toISOString().slice(0, 7);
const prHeadValid = (v) => typeof v === 'string' && /^[\w.-]+\/[\w.-]+#[1-9]\d*@[0-9a-f]{40}$/.test(v) && !v.includes('\n');
/** The operator rulings that authorize a restart-counter reset; any other ruling is not an authority. */
export const RESET_RULINGS = Object.freeze(['R804']);
const resetValid = (r) => prHeadValid(r.prHead) && r.prHead === `${r.repo}#${r.pr}@${r.head}`
  && Number.isSafeInteger(r.pr) && r.pr > 0
  && ['actor', 'reason', 'ruling'].every(k => typeof r[k] === 'string' && r[k].trim())
  && RESET_RULINGS.includes(r.ruling);
/** A reset clears restart count/spacing/idempotency only, never the hourly spend of other actions. */
function afterRestartResets(history) {
  const resets = new Map();
  for (const r of history) if (r.phase === 'operator-reset' && resetValid(r)) {
    resets.set(r.prHead, Math.max(resets.get(r.prHead) ?? -Infinity, Date.parse(r.ts)));
  }
  return history.filter(r => r.action !== 'restart-red-team' || Date.parse(r.ts) >= (resets.get(r.prHead) ?? -Infinity));
}
/** Intent spends the budget; its did receipt must not spend it again. Orphan did records still block repeats. */
function spending(history) {
  const intents = new Set(history.filter(r => r.phase === 'intent').map(r => `${r.prHead}|${r.key}|${r.action}`));
  return history.filter(r => ['would-do', 'intent'].includes(r.phase)
    || (r.phase === 'did' && !intents.has(`${r.prHead}|${r.key}|${r.action}`)));
}

/** An action record must carry everything the rate limits count by; a partial one makes the history incomplete. */
const wellFormed = (r) => !!r && typeof r === 'object' && !Array.isArray(r) && typeof r.phase === 'string' && Number.isFinite(Date.parse(r.ts))
  && (r.phase !== 'operator-reset' || resetValid(r))
  && (!['would-do', 'intent', 'did'].includes(r.phase) || (prHeadValid(r.prHead)
    && typeof r.key === 'string' && r.key.startsWith(`${r.prHead}:`) && typeof r.action === 'string' && r.action !== ''));
/** EVERY audit record (all months: the per-head cap and once-per-head asks are lifetime rules). `complete:false` when a
 *  file or line cannot be read: the caller then plans nothing. @returns {{records:object[], complete:boolean, issues:string[]}} */
export function readAuditHistory(dir) {
  const records = []; const issues = []; let complete = true; let names = []; let omitted = 0;
  const issue = text => { complete = false; if (issues.length < 20) issues.push(text); else omitted++; };
  try { names = readdirSync(dir).filter((n) => /^\d{4}-\d{2}\.jsonl$/.test(n)).sort(); }
  catch (e) { if (e?.code !== 'ENOENT') issue('audit directory: unreadable listing'); }
  for (const n of names) {
    let text = '';
    try { text = readFileSync(join(dir, n), 'utf8'); } catch { issue(`${n}: unreadable audit file`); continue; }
    for (const [index, line] of text.split('\n').entries()) {
      if (!line.trim()) continue;
      let r;
      try { r = JSON.parse(line); } catch { issue(`${n}:${index + 1}: invalid JSON`); continue; }
      try {
        if (wellFormed(r)) records.push(r); else issue(`${n}:${index + 1}: invalid audit record`);
      } catch { issue(`${n}:${index + 1}: invalid audit record`); }
    }
  }
  if (omitted) issues.push(`${omitted} additional corrupt rows; inspect full audit`);
  return { records, complete, issues };
}
export function appendAudit(dir, now, records) {
  if (!records.length) return;
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, `${monthOf(now)}.jsonl`), records.map((r) => JSON.stringify(r)).join('\n') + '\n');
}

/** Which automatic items to act on this pass, under the rate limits and the audit history. PURE. An item already done
 *  for this PR head (same state + action, or the same `onceKey`) is dropped silently. @returns {{act, held}} */
export function planStallActions(items, { history = [], now, limits }) {
  const done = spending(afterRestartResets(history));
  let hour = spending(history).filter((h) => Date.parse(h.ts) >= now - 3_600_000).length;
  const perHead = new Map();
  const livePerHead = new Map();
  const effectPerHead = new Map();
  const perAction = new Map();
  const bucket = it => `${it.prHead}|${it.action}`;
  for (const h of done) perAction.set(bucket(h), (perAction.get(bucket(h)) ?? 0) + 1);
  // Shadow restarts retain R452's separate allowance. Live restarts also obey the shared
  // ceiling, including historical shadow restarts and intent/did spend since the latest reset.
  for (const h of done) livePerHead.set(h.prHead, (livePerHead.get(h.prHead) ?? 0) + 1);
  // Settlement spends the shared durable-action allowance. Shadow observations must
  // not strand a head when its action is subsequently enabled.
  for (const h of done) if (h.phase !== 'would-do') effectPerHead.set(h.prHead, (effectPerHead.get(h.prHead) ?? 0) + 1);
  for (const h of done) if (h.action !== 'restart-red-team') perHead.set(h.prHead, (perHead.get(h.prHead) ?? 0) + 1);
  const seen = new Set(done.map((h) => `${h.key}|${h.action}`));
  const once = new Set(done.map((h) => h.onceKey).filter(Boolean));
  const act = []; const held = [];
  for (const it of items) {
    if (it.lane === 'operator') continue;
    if (seen.has(`${it.key}|${it.action}`) || (it.onceKey && once.has(it.onceKey))) continue;
    const restart = it.action === 'restart-red-team';
    const restartCap = limits.maxRedTeamRestartsPerHead;
    const restartFull = restart
      && (!CLASSIFY_VALID.maxRedTeamRestartsPerHead(restartCap) || (perAction.get(bucket(it)) ?? 0) >= restartCap);
    const liveRestart = restart && limits.actionModes?.['restart-red-team'] === 'on';
    const settle = it.action === 'settle-dead-red-team-run';
    const headFull = (!restart || liveRestart)
      && ((settle ? effectPerHead : liveRestart ? livePerHead : perHead).get(it.prHead) ?? 0) >= limits.maxActionsPerPrHead;
    const why = act.length >= limits.maxActionsPerSweep ? 'per-sweep cap' : hour >= limits.maxActionsPerHour ? 'per-hour cap'
      : restartFull ? 'red-team restart per-head cap; operator must inspect the pending head'
        : headFull ? 'per-PR-head cap' : null;
    if (why) { held.push({ ...it, held: why }); continue; }
    act.push(it); seen.add(`${it.key}|${it.action}`); if (it.onceKey) once.add(it.onceKey);
    perAction.set(bucket(it), (perAction.get(bucket(it)) ?? 0) + 1); hour += 1;
    livePerHead.set(it.prHead, (livePerHead.get(it.prHead) ?? 0) + 1);
    if (liveRestart || settle) effectPerHead.set(it.prHead, (effectPerHead.get(it.prHead) ?? 0) + 1);
    if (!restart) perHead.set(it.prHead, (perHead.get(it.prHead) ?? 0) + 1);
  }
  return { act, held };
}

/** The classifier's leaves of the resolved block (a group with no leaves, like an empty `stateLanes`, is left out). */
export const classifierSettings = (cfg) => Object.fromEntries(Object.keys(CLASSIFY_DEFAULTS).filter((k) => cfg[k] !== undefined).map((k) => [k, cfg[k]]));
/**
 * The `gh` seam the sweep hands the shared reader: it checks each RAW response before the reader normalises it (the
 * reader turns a malformed event into nothing and a missing body into ''), and throws on a malformed one, so the reader
 * records the PR as unreadable and the pass plans nothing.
 */
export const strictGh = (gh) => (bin, args, opts) => {
  const out = gh(bin, args, opts);
  const path = String(args.at(-1) ?? ''); const json = () => JSON.parse(String(out));
  const time = (v) => Number.isFinite(Date.parse(v));
  const ok = args[0] === 'api' && /\/events\?/.test(path) ? json().flat().every((e) => typeof e?.event === 'string' && time(e.created_at) && (e.event !== 'labeled' || typeof e.label?.name === 'string'))
    : args[0] === 'api' && /\/comments\?/.test(path) ? json().flat().every((c) => typeof c?.user?.login === 'string' && typeof c.body === 'string' && time(c.created_at))
      : args[0] === 'pr' && args[1] === 'view' && args.includes('commits') ? Array.isArray(json()?.commits) && json().commits.every((c) => typeof c?.oid === 'string' && time(c.committedDate))
        : args[0] === 'api' && /\/pulls\/\d+\/files\?/.test(path) ? filePageValid(json())
          : true;
  if (!ok) throw new Error(`malformed gh response: ${args.slice(0, 3).join(' ')}`);
  return out;
};
/** The drain-log seam: the reader drops a malformed skip row silently, so every row of the newest one is checked first. */
export const strictDrainText = (readText = tailOf) => (path) => {
  const text = readText(path);
  const line = String(text).split('\n').filter((l) => l.includes('merge-ai-prs · skip-reasons:')).pop();
  const rows = line ? JSON.parse(line.slice(line.indexOf('skip-reasons:') + 13)) : [];
  if (!Array.isArray(rows) || !rows.every((r) => Number.isSafeInteger(r?.num) && r.num > 0 && typeof r.kind === 'string')) throw new Error('malformed drain skip row');
  return text;
};
const FILE_LIST_CAP = 3000;
const filePageValid = (page) => Array.isArray(page) && page.length <= 100
  && page.every((f) => typeof f?.filename === 'string' && f.filename.length > 0);
const ghFiles = (gh) => (repo, n) => {
  const run = strictGh(gh);
  const opts = { encoding: 'utf8', timeout: 120_000, maxBuffer: 64 * 1024 * 1024 };
  const view = JSON.parse(run('gh', ['pr', 'view', String(n), '-R', repo, '--json', 'changedFiles'], opts));
  if (!Number.isSafeInteger(view?.changedFiles) || view.changedFiles < 0) throw new Error('unreadable changedFiles count');
  const list = [];
  const overCap = () => Object.assign(new Error('file-list-over-cap: operator must inspect the full PR diff'), {
    code: 'file-list-over-cap', fileList: { state: 'file-list-over-cap', cap: FILE_LIST_CAP, changedFiles: view.changedFiles, listedFiles: list.length },
  });
  // At GitHub's ceiling completeness cannot be proven, even if the count says exactly 3000.
  if (view.changedFiles >= FILE_LIST_CAP) throw overCap();
  for (let page = 1; page <= FILE_LIST_CAP / 100; page += 1) {
    const batch = JSON.parse(run('gh', ['api', `repos/${repo}/pulls/${n}/files?per_page=100&page=${page}`], opts));
    list.push(...batch.map((f) => f.filename));
    if (list.length >= FILE_LIST_CAP) throw overCap();
    if (batch.length < 100) break;
  }
  if (list.length !== view.changedFiles) throw new Error('unreadable or truncated file list');
  return list;
};

/**
 * One pass. Only the restart opt-in can mutate, via the shared manual-pass dispatcher.
 * `gh` remains a read-only seam; `dispatchRestart` is the sole execution seam.
 */
// Same bounded discovery/validated reader used by the never-reviewed proof. No index hint can prove absence.
function readDeadRunReviewRecords({ repo, pr, env }) {
  const runsDir = env.OPERATION_RUNS_DIR?.trim() || sharedRunsDir(env);
  const candidates = readNamedCandidates(runsDir, repo, pr);
  if (!candidates || candidates.ids.length > 400) throw Error('direct review scan capped or unreadable; operator must inspect');
  const versions = new Map();
  const identity = id => {
    const stat = statSync(join(runsDir, `${id}.json`));
    if (!stat.isFile() || stat.size > 4 * 1024 * 1024) throw Error('review record oversized; operator must inspect');
    return JSON.stringify([stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs]);
  };
  const runs = candidates.ids.map(id => {
    const before = identity(id);
    const run = readRun(id, runsDir); assertReviewRunEvidence(run);
    const named = NAME_RE.exec(id);
    if (run.id !== id || named && (run.op !== 'review-pr' || Number(run.input?.pr) !== Number(named[1]))) throw Error('review run filename and identity disagree; operator must inspect');
    if (identity(id) !== before) throw Error('review record changed during scan; operator must inspect');
    versions.set(id, before);
    return run;
  });
  const after = readNamedCandidates(runsDir, repo, pr);
  if (!after || after.snapshot !== candidates.snapshot || candidates.ids.some(id => identity(id) !== versions.get(id))) {
    throw Error('review scan changed; operator must inspect');
  }
  return runs;
}

export async function runStallSweep({ now = Date.now(), env = process.env, state = {}, settings, gh = (_f, a, o) => runGhSync(a, o),
  read, readFiles,
  readStatusSnapshot = defaultReadStatusSnapshot, readWitness = readRecoveryWitness,
  readReviewRuns = readDeadRunReviewRecords,
  readLiveJobs = () => execFileSync('ps', ['-axo', 'pid,etime,command'], { encoding: 'utf8', timeout: 5000, maxBuffer: 4 * 1024 * 1024 }),
  readPrFacts = ({ repo, pr }) => {
    const facts = JSON.parse(gh('gh', ['pr', 'view', String(pr), '--repo', repo, '--json', 'headRefOid,labels'],
      { encoding: 'utf8', timeout: 120_000, maxBuffer: 1024 * 1024 }));
    return { head: facts.headRefOid, labels: facts.labels?.map(l => typeof l === 'string' ? l : l?.name) };
  },
  settleDeadRun = settleDeadRedTeamRun,
  confirmedBreaks = readConfirmedBreaks, judgeSettings = resolveRoundJudgeMode,
  readPrHead = ({ repo, pr }) => JSON.parse(gh('gh', ['pr', 'view', String(pr), '-R', repo, '--json', 'headRefOid'],
    { encoding: 'utf8', timeout: 120_000, maxBuffer: 1024 * 1024 })).headRefOid,
  readRedTeamStatus = defaultReadRedTeamStatus,
  readStatusAt = ({ repo, pr, head, env }) => statSync(join(redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`)).mtimeMs,
  probe, judge = judgeRound, dir, log = console.error, force = false, dispatchRestart = dispatchManualPass,
  // Loaded lazily so importers of the sweep keep a light module closure.
  abandonStaleRun = async key => (await import('../lib/review-red-team-on-skip.mjs')).abandonStaleRedTeamRun(key),
  // The same read-only re-plan the job's queued admission makes after abandonment (same witness, probe and deadline).
  planRestartRecovery = async key => {
    const { planRedTeamRecovery, recoveryProbe, staleRunDeadlineMs } = await import('../lib/review-red-team-on-skip.mjs');
    return planRedTeamRecovery(readRecoveryWitness(key), { now: Date.now(), probe: recoveryProbe(), deadlineMs: staleRunDeadlineMs(key.env), env: key.env });
  } } = {}) {
  const s = settings ?? resolveStallSweepSettings({ env, log });
  const cfg = s.value;
  // Disabled/not-due passes still carry the metadata needed to release a disabled digest's feed suppression.
  // Under test only an explicitly passed dir can reach a writer.
  const outDir = dir ?? (isUnderTest(env) ? null : stallSweepDir(env));
  const base = { mode: cfg.mode, digest: cfg.digest, dir: outDir, settingsUnreadable: !!s.settingsUnreadable,
    sources: s.sources, errors: [...(s.errors ?? [])], state: state ?? {} };
  if (cfg.mode === 'off') return { ...base, skipped: 'off' };
  const last = Number(state?.lastRunAt);
  if (!force && Number.isFinite(last) && last <= now && now - last < cfg.intervalMinutes * 60_000) return { ...base, skipped: 'not-due' };
  if (!outDir) return { ...base, skipped: 'under-test' };

  const items = [];
  const failed = (e, context = 'audit log') => {
    // Preflight failures must not write outside the lock or retry an unwritable audit.
    base.errors.push(`${context}: ${msg(e)}`);
    return { ...base, errors: base.errors.slice(0, 5), errorsTotal: base.errors.length, state: { lastRunAt: now }, items, act: [], held: [], incomplete: true, records: [] };
  };
  let raw;
  try { raw = await (read ?? createPrSweepReader({ run: strictGh(gh), readText: strictDrainText() }))({}); }
  catch (e) { return failed(e, 'sweep'); }
  const shape = readSweepSnapshot(raw);
  if (shape.fatal) return failed(new Error(shape.fatal), 'sweep');
  base.errors.push(...shape.errors);
  let readFailed = shape.errors.length > 0;
  // Decide readFailed BEFORE filtering: an empty filtered list never proves completeness.
  raw = { ...shape.env, prs: shape.rows };
  const report = assessPrSweep(raw);
  const prs = new Map(raw.prs.map((p) => [`${p.repo}#${p.number}`, p]));
  const files = readFiles ?? ghFiles(gh);
  const breaks = confirmedBreaks({ env }); // {value, source}: the red-team break-class mapping the judge uses
  const judgeCfg = judgeSettings({ env, log: () => {} }); // `rounds.judge.maxGrants`, the judge's own ceiling
  const pending = [], deadRuns = [];
  let assessPs;
  async function deadRunProof(key, snapshot, labels) {
    try {
      const witness = await readWitness({ ...key, now });
      const runs = witness?.ok === false && witness.reason === 'review-unfinished' ? await readReviewRuns(key) : undefined;
      return deadRunOwed({ snapshot, witness, head: key.head, labels, runs });
    } catch (error) { return { owed: null, why: `review proof unreadable: ${msg(error)}; operator must inspect` }; }
  }
  async function pendingEvidence(row, head, preRead) {
    let status; let ownerAlive = null;
    try {
      status = preRead ? preRead.parsed : await readRedTeamStatus({ repo: row.repo, pr: row.number, head, env });
      if (status !== null) {
        const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
        if (!object(status) || status.unreadable
          || !['queued', 'running', 'finished', 'failed', 'skipped'].includes(status.status)
          || !(status.result == null || typeof status.result === 'string' || object(status.result))) {
          throw new Error('unreadable red-team status content');
        }
        if (status.repo !== row.repo || Number(status.pr) !== row.number || status.head !== head) throw new Error('red-team status identity mismatch');
        if (['queued', 'running'].includes(status.status)) {
          // Missing timing uses the pending-age deadline; malformed owner fields cannot be evidence.
          const text = value => typeof value === 'string' && value.trim().length > 0;
          if (['host', 'pidNamespace', 'pidStart', 'startedAt', 'createdAt'].some(field => status[field] != null && !text(status[field]))
            || (status.pid != null && (!Number.isSafeInteger(status.pid) || status.pid <= 0))
            || !['host', 'pidNamespace', 'pidStart', 'startedAt', 'createdAt'].some(field => text(status[field]))) {
            throw new Error('unreadable active red-team status shape');
          }
        }
      }
    } catch (e) { status = { unreadable: true }; readFailed = true; base.errors.push(`red-team ${row.repo}#${row.number}: ${msg(e)}`); }
    try {
      if (['queued', 'running'].includes(status?.status)) {
        const local = probe ?? { host: hostname(), namespace: pidNamespace(), isAlive: pendingOwnerPidAlive, readPidStart: pidStartTime };
        if (status.host === local.host && status.pidNamespace === local.namespace && Number.isSafeInteger(status.pid) && status.pid > 0) {
          const alive = await local.isAlive(status.pid);
          if (alive === false) ownerAlive = false;
          else if (alive === true) {
            const start = status.pidStart ? await local.readPidStart(status.pid) : null;
            // A missing birth time cannot prove PID reuse; retain the live-owner hold.
            ownerAlive = !start || !status.pidStart || start === status.pidStart;
          }
        } else if (Number.isSafeInteger(status.pid) && status.pid > 0) {
          const statusAt = preRead ? preRead.statusAt : await readStatusAt({ repo: row.repo, pr: row.number, head, env });
          // Only a probe that answers exactly false counts as dead (null = unknown holds), and the record must
          // have been silent past the sweep's own stale-run window, not only the 30 minute foreign-host floor.
          const sameTable = status.pidNamespace == null || status.pidNamespace === local.namespace;
          const alive = sameTable && Number.isFinite(statusAt) && now - statusAt > STALE_RUN_MS ? await local.isAlive(status.pid) : null;
          if (alive !== null && alive !== undefined
            && foreignStaleOwnerDead(status, { host: local.host, namespace: local.namespace, statusAt, now, env,
              isAlive: () => alive, readPidStart: local.readPidStart })) ownerAlive = false;
        }
      }
    // Probe failure leaves ownership unknown; preserve classification and shadow records.
    } catch (e) { ownerAlive = null; base.errors.push(`red-team owner ${row.repo}#${row.number}: ${msg(e)}`); }
    return { status, ownerAlive };
  }
  // A live job proves ownership, so its pending row is not stalled; restarting it risks a duplicate run.
  for (const row of report.prs.filter((r) => r.stalled)) {
    const pr = prs.get(`${row.repo}#${row.number}`);
    const head = String(pr?.headRefOid ?? '');
    const trigger = JUDGED_STATES[row.waitingOn];
    let verdict = null; let list = []; let fileListFailure = null; let triggerMismatch = null;
    if (trigger) {
      try {
        list = await files(row.repo, row.number);
        if (!Array.isArray(list) || !list.length || !list.every((x) => typeof x === 'string' && x)) throw new Error('unreadable or empty file list');
        const cap = detectRoundCap({ comments: pr.comments, pr: row.number, head, state: row.waitingOn === 'at-round-limit' ? 'at-round-limit' : null, repo: row.repo });
        // A PR in a judged state whose thread shows no cap record (e.g. a findings-less settled referral notice) still gets the judge, run for the state's own trigger with NO thread evidence (an unmatched thread may hold already-ruled findings); the judge fails closed on no evidence, never null (null = the classifier's "not an object" operator park).
        verdict = (cap?.trigger === trigger || !cap) ? judge({ pr: row.number, repo: row.repo, head, trigger, comments: cap ? pr.comments : [], files: list, setting: breaks.value, maxGrants: judgeCfg.maxGrants }) : null;
        if (cap && cap.trigger !== trigger) triggerMismatch = `${cap.trigger} vs ${trigger}`;
      } catch (e) {
        base.errors.push(`judge ${row.repo}#${row.number}: ${msg(e)}`); readFailed = true;
        if (e?.code === 'file-list-over-cap') fileListFailure = e.fileList;
        else verdict = null;
      }
    }
    const context = { row, head, verdict, triggerMismatch, files: list, card: null, settings: classifierSettings(cfg) };
    const metadata = { repo: row.repo, pr: row.number, head, prHead: `${row.repo}#${row.number}@${head.toLowerCase()}`, state: row.waitingOn, title: label(row.title ?? '', 120), verdict: verdict?.verdict ?? null };
    if (fileListFailure) {
      items.push({ ...metadata, lane: 'operator', action: 'ruling-needed', key: `${metadata.prHead}:file-list-over-cap`,
        reason: 'file-list-over-cap: complete file evidence unavailable; operator must inspect the full PR diff', fileList: fileListFailure });
      continue;
    }
    if (['red-team-pending', 'drain-skip:red-team-pending'].includes(row.waitingOn)) {
      const { status, ownerAlive } = await pendingEvidence(row, head);
      pending.push({ context, metadata, status, ownerAlive, statusSnapshot: JSON.stringify(status) });
      continue;
    }
    const c = classifyStall(context);
    // Settlement must pass the same evidence checks and state-lane policy as every other action.
    if (c?.reason?.startsWith('fail-closed: classifier error') || c?.action === 'unreadable-evidence' || verdict?.evidence?.failClosed) readFailed = true;
    const labels = pr.labels.map(l => typeof l === 'string' ? l : l.name);
    if (c && c.lane !== 'operator' && !verdict?.evidence?.failClosed && labels.includes('red-team:pending')) {
      const key = { repo: row.repo, pr: row.number, head, env };
      let snapshot;
      try { snapshot = await readStatusSnapshot(key); } catch (error) { snapshot = { unreadable: msg(error) }; }
        // A leftover pending label may have no status at the current head. Keep normal classification.
        if (snapshot === null) {
          items.push({ ...c, ...metadata });
          continue;
        }
      if (snapshot?.unreadable || !snapshot?.parsed || !/^[0-9a-f]{64}$/.test(snapshot.sha256 ?? '')) {
        readFailed = true;
        base.errors.push(`red-team ${row.repo}#${row.number}: status snapshot unreadable (${msg(snapshot?.unreadable ?? 'missing snapshot or digest')}); operator must inspect`);
      }
      const entry = snapshot?.parsed ? await pendingEvidence(row, head, snapshot) : { ownerAlive: null };
      if (assessPs === undefined) {
        try { assessPs = { text: await readLiveJobs() }; } catch (error) { assessPs = { unreadable: msg(error) }; }
      }
      const owed = await deadRunProof(key, snapshot, labels);
      const decision = planDeadRedTeamRun({ snapshot, ownerAlive: entry.ownerAlive, liveJobs: raw.liveJobs,
        psText: assessPs.text, labels, owed, nowMs: now });
      deadRuns.push({ context, metadata, snapshot, decision });
      if (decision.kind !== 'none' && decision.kind !== 'wait') continue;
    }
    if (c) items.push({ ...c, ...metadata });
  }

  // Read the budget, plan and durably record under ONE lock on the audit dir, so two overlapping passes can never both
  // spend the same remaining budget. A lock or write failure plans nothing.
  // withFileLock is synchronous, so the lock is held by hand across the awaited dispatcher. A pass killed while
  // holding it leaves the file behind: first let withFileLock's shared stale takeover reclaim an aged lock whose
  // holder is dead. It never waits and never steals a live or fresh holder's lock; the wx open below then refuses.
  const lock = join(outDir, '.lock');
  const reclaimStaleLock = path => { try { withFileLock(path, () => {}, { timeoutMs: 0 }); } catch { /* held: refused below */ } };
  let locked = false;
  try {
    mkdirSync(outDir, { recursive: true });
    reclaimStaleLock(lock);
    const fd = fs.openSync(lock, 'wx'); locked = true;
    try { writeSync(fd, `${process.pid}\n`); } finally { closeSync(fd); }
    return await commit();
  } catch (e) { return failed(e); }
  finally { if (locked) { try { unlinkSync(lock); } catch (e) { failed(e); } } }
  async function commit() {
  // Fail closed: an unreadable PR, file list or audit history means NO action this pass.
  const { records: history, complete: historyOk, issues } = readAuditHistory(outDir);
  const suppressed = [];
  if (historyOk) for (const { context, metadata, status, ownerAlive } of pending) {
    const restarts = spending(afterRestartResets(history)).filter(h => h.prHead === metadata.prHead && h.action === 'restart-red-team');
    const latest = restarts.length ? restarts.reduce((latest, h) => Math.max(latest, Date.parse(h.ts)), -Infinity) : null;
    const c = classifyStall({ ...context, redTeam: { now, ageMinutes: context.row.ageMinutes, status, ownerAlive,
      restarts: restarts.length, minutesSinceLastRestart: latest === null ? null : (now - latest) / 60_000 } });
    if (c?.reason?.startsWith('fail-closed: classifier error')) readFailed = true;
    if (c) items.push({ ...c, ...metadata });
  }
  if (historyOk) for (const dead of deadRuns) {
    const { metadata, snapshot, decision } = dead;
    const liveKey = `${metadata.prHead}:dead-red-team-run:${snapshot?.sha256?.slice(0, 16) ?? 'unreadable'}`;
    const attempts = history.filter(h => h.key === liveKey && h.action === 'settle-dead-red-team-run');
    const interrupted = attempts.some(h => h.phase === 'error')
      || attempts.some(h => h.phase === 'intent') && !attempts.some(h => h.phase === 'did');
    const action = interrupted && ['queued', 'running'].includes(snapshot?.parsed?.status) ? 'red-team-dead-run-interrupted'
      : decision.kind === 'settle' && cfg.systemActions?.['restart-red-team'] === false ? 'red-team-dead-run-settle-off'
        : decision.kind;
    if (action === 'settle') {
      const shadow = cfg.actionModes?.['restart-red-team'] !== 'on';
      items.push({ ...metadata, lane: 'system', action: 'settle-dead-red-team-run',
        key: liveKey + (shadow ? ':shadow' : ''), sha256: snapshot.sha256, reason: decision.reason });
    } else if (action.startsWith('red-team-dead-run-')) {
      items.push({ ...metadata, lane: 'operator', action, key: `${liveKey}:${action}`,
        reason: `${decision.reason}; ${action}; operator must inspect ${liveKey}` });
    }
  }
  if (!historyOk) {
    for (const pr of raw.prs) {
      const head = pr.headRefOid.toLowerCase(); const prHead = `${pr.repo}#${pr.number}@${head}`;
      const replaced = items.filter(i => i.lane === 'operator' && i.prHead === prHead);
      suppressed.push(...replaced);
      for (let i = items.length - 1; i >= 0; i--) if (items[i].lane === 'operator' && items[i].prHead === prHead) items.splice(i, 1);
      items.push({ repo: pr.repo, pr: pr.number, head, prHead, title: pr.title, lane: 'operator',
        action: 'repair-audit-history', state: 'audit-history-incomplete', key: `${prHead}:audit-history-incomplete`,
        reason: 'audit history incomplete; operator must repair, preserve counts, rerun', replaced: replaced.map(i => i.key),
        evidence: [...issues.slice(0, 3), ...replaced.map(i => `replaced ${i.key}: ${i.reason}`)] });
    }
    const safeDir = String(outDir).replace(/[\x00-\x1f\x7f-\x9f]/g, '');
    base.errors.push(`audit history incomplete: ${issues.join('; ')}; operator must inspect and repair the audit in ${safeDir}, preserving all lifetime action records, then rerun the sweep`);
  }
  let incomplete = raw.unreadable.length > 0 || readFailed || !historyOk;
  const plan = incomplete ? { act: [], held: [] } : planStallActions(items, { history, now, limits: cfg });
  // Exhaustion is classified as an operator item; retain the refused live action in the execution audit too.
  if (!incomplete && cfg.actionModes?.['restart-red-team'] === 'on') {
    for (const i of items.filter(i => i.action === 'red-team-restart-exhausted')) {
      plan.held.push({ ...i, action: 'restart-red-team', held: 'red-team restart per-head cap exhausted; operator must inspect' });
    }
  }
  for (const held of plan.held.filter(i => i.action === 'restart-red-team' && i.held === 'per-PR-head cap')) {
    const entry = pending.find(p => p.metadata.prHead === held.prHead);
    const restarts = [...spending(afterRestartResets(history)), ...plan.act]
      .filter(h => h.prHead === held.prHead && h.action === 'restart-red-team').length;
    items.push({ ...held, lane: 'operator', action: 'red-team-restart-exhausted',
      key: `${held.prHead}:red-team-restart-exhausted`, held: undefined,
      command: entry?.context.row.next?.command ?? null,
      reason: `red-team restart held by the per-head ceiling (per-PR-head cap); ${restarts} restarts so far; pending age ${entry?.context.row.ageMinutes} minutes; operator must inspect the pending head (needs-you)` });
  }
  const ts = new Date(now).toISOString();
  const logged = new Set(history.map((h) => `${h.phase}|${h.key}|${h.action}|${h.held ?? ''}`));
  const fresh = (r) => !logged.has(`${r.phase}|${r.key}|${r.action}|${r.held ?? ''}`);
  const live = i => i.action === 'restart-red-team' && cfg.actionModes?.['restart-red-team'] === 'on';
  const settleLive = item => item.action === 'settle-dead-red-team-run' && cfg.actionModes?.['restart-red-team'] === 'on';
  const note = cfg.mode === 'on' ? { modeNote: 'global on is not implemented; only the restart action opt-in executes' } : {};
  const records = [
    { ts, phase: 'pass', mode: cfg.mode, stalled: items.length, incomplete, historyOk, readFailed, settings: { value: cfg, sources: s.sources },
      // Policies owned by other features' readers, logged with value and source on every pass.
      inputs: { stalledAfterMinutes: { value: report.stalledAfterMinutes, source: raw.stalledAfterSource ?? stalledAfterSource(env) }, confirmedBreaks: breaks, judgeMaxGrants: { value: judgeCfg.maxGrants, line: judgeCfg.line } }, unreadable: raw.unreadable.slice(0, 5), errorsTotal: base.errors.length, errors: base.errors.slice(0, 5),
      lanes: Object.fromEntries(['system', 'policy', 'operator'].map((l) => [l, items.filter((i) => i.lane === l).length])) },
    ...plan.act.filter(i => !live(i) && !settleLive(i)).map((i) => ({ ts, phase: 'would-do', mode: cfg.mode, ...note, ...i })),
    ...deadRuns.filter(d => d.decision.kind === 'wait').map(d => ({ ...d.metadata, ts, phase: 'would-skip',
      action: 'settle-dead-red-team-run', key: `${d.metadata.prHead}:dead-red-team-run:wait`, held: d.decision.reason })).filter(fresh),
    ...plan.held.map((i) => ({ ts, phase: 'would-skip', mode: cfg.mode, ...i })).filter(fresh),
    ...[...items, ...suppressed].filter((i) => i.lane === 'operator' && (!incomplete || i.fileList?.state === 'file-list-over-cap' || i.action === 'repair-audit-history'))
      .map((i) => ({ ts, phase: 'operator', mode: cfg.mode, ...i })).filter(fresh),
  ];
  // An action that is not durably recorded would escape the rate limits next pass: an unwritten log plans nothing.
  try { appendAudit(outDir, now, records); } catch (e) { return failed(e); }
  const record = r => { appendAudit(outDir, now, [r]); records.push(r); };
  if (!incomplete && !base.errors.length) for (const i of plan.act.filter(live)) {
    try {
      // Re-read immediately before intent, still under the lock, including this pass's preceding spend.
      const current = readAuditHistory(outDir);
      if (!current.complete) throw new Error('execute-time audit history incomplete; operator must inspect');
      if (spending(current.records).filter(r => Date.parse(r.ts) === now).length >= cfg.maxActionsPerSweep) {
        record({ ...i, ts, phase: 'would-skip', held: 'per-sweep cap' });
        continue;
      }
      const check = planStallActions([i], { history: current.records, now, limits: cfg });
      if (!check.act.length) {
        record({ ...i, ts, phase: 'would-skip', held: check.held[0]?.held ?? 'already has durable intent/did' });
        continue;
      }
      const assessed = pending.find(p => p.metadata.prHead === i.prHead);
      const entry = assessed ? await pendingEvidence(assessed.context.row, i.head) : null;
      if (readFailed || base.errors.length) {
        incomplete = true;
        record({ ...i, ts, phase: 'would-skip', held: 'red-team status changed or liveness unreadable; operator must inspect' });
        record({ ...records[0], incomplete: true, readFailed: true, errorsTotal: base.errors.length, errors: base.errors.slice(0, 5) });
        break;
      }
      if (JSON.stringify(entry?.status) !== assessed?.statusSnapshot) {
        record({ ...i, ts, phase: 'would-skip', held: 'red-team status changed; operator must inspect' });
        continue;
      }
      if (entry?.ownerAlive !== false) {
        record({ ...i, ts, phase: 'would-skip', held: 'owner death not proven (R803); operator must inspect' });
        continue;
      }
      let head;
      try { head = await readPrHead({ repo: i.repo, pr: i.pr }); } catch (e) { head = null; base.errors.push(`head ${i.repo}#${i.pr}: ${msg(e)}`); }
      if (typeof head !== 'string' || !/^[0-9a-f]{40}$/i.test(head)) {
        // An unreadable head is execute-time evidence failure: stop the whole pass, like status and liveness.
        incomplete = true;
        if (!base.errors.length) base.errors.push(`head ${i.repo}#${i.pr}: unreadable`);
        record({ ...i, ts, phase: 'would-skip', held: 'PR head unreadable; operator must inspect' });
        record({ ...records[0], incomplete: true, readFailed: true, errorsTotal: base.errors.length, errors: base.errors.slice(0, 5) });
        break; // An unreadable head stops the pass.
      }
      if (head !== i.head) {
        record({ ...i, ts, phase: 'would-skip', held: 'PR head changed or unreadable; operator must inspect' });
        continue;
      }
      i.expectedHead = i.head;
      record({ ...i, ts, phase: 'intent', mode: cfg.mode });
      // The job's queued admission refuses a dead owner's still-running status unless it was abandoned first, the same
      // abandon-then-dispatch order the shared stale recovery uses. A refusal spends nothing more and stops the pass.
      // A throw (for example a busy status claim) is the same refusal: name it as an abandonment refusal, not a bare cause.
      try {
      const abandoned = await abandonStaleRun({ repo: i.repo, pr: i.pr, head: i.head, env });
      if (abandoned?.ok !== true) throw new Error('stale red-team abandonment refused; operator must inspect');
      } catch (e) {
        throw new Error(/abandonment refused/.test(msg(e)) ? msg(e) : `stale red-team abandonment refused (${msg(e)}); operator must inspect`);
      }
      // Admission then re-plans the abandoned run and refuses any mode but its own (a completed seat resumes), so the
      // restart dispatches the mode that plan names. A plan admission would refuse stops the pass before any spawn.
      let redTeamMode;
      try {
        const recovery = await planRestartRecovery({ repo: i.repo, pr: i.pr, head: i.head, env });
        if (recovery?.abandon !== false || !['fresh', 'resume'].includes(recovery?.mode)) {
          throw new Error(typeof recovery?.why === 'string' && recovery.why ? recovery.why : `mode ${String(recovery?.mode)}`);
        }
        redTeamMode = recovery.mode;
      } catch (e) {
        throw new Error(`stale red-team recovery not admissible after abandonment (${msg(e)}); operator must inspect`);
      }
      const result = await dispatchRestart({ daemon: 'red-team', repo: i.repo, pr: i.pr, reason: i.reason, expectedHead: i.expectedHead, redTeamMode });
      if (result?.error || result?.skipped || result?.ok === false) throw new Error(`restart refused: ${msg(result.error ?? result.skipped ?? 'unsuccessful dispatch')}`);
      if (result?.jobPid === null || result?.launched === false || !(result?.launched === true
        || (Number.isSafeInteger(result?.jobPid) && result.jobPid > 0))) {
        throw new Error('restart launch unproven; operator must inspect before retrying');
      }
      record({ ...i, ts, phase: 'did', mode: cfg.mode });
    } catch (e) {
      incomplete = true;
      base.errors.push(`restart: ${msg(e)}`);
      record({ ...i, ts, phase: 'error', error: msg(e) });
      break; // No retry or subsequent dispatch after any error.
    }
  }
  if (!incomplete && !base.errors.length) for (const item of plan.act.filter(settleLive)) {
    try {
      const latestAudit = readAuditHistory(outDir);
      if (!latestAudit.complete) throw Error('settle audit unreadable; operator must inspect');
      const skip = held => record({ ...item, ts, phase: 'would-skip', held });
      const evidenceFailure = held => {
        incomplete = true; readFailed = true;
        base.errors.push(`settle evidence: ${held}`);
        skip(held);
        record({ ...records[0], incomplete: true, readFailed: true, errorsTotal: base.errors.length, errors: base.errors.slice(0, 5) });
      };
      if (spending(latestAudit.records).filter(r => Date.parse(r.ts) === now).length >= cfg.maxActionsPerSweep) {
        skip('per-sweep cap'); continue;
      }
      const admission = planStallActions([item], { history: latestAudit.records, now, limits: cfg });
      if (!admission.act.length) { skip(admission.held[0]?.held ?? 'settle already has durable intent/did; operator must inspect'); continue; }
      const key = { repo: item.repo, pr: item.pr, head: item.head, env };
      let currentSnapshot;
      try { currentSnapshot = await readStatusSnapshot(key); }
      catch (error) { evidenceFailure(`status unreadable: ${msg(error)}; operator must inspect`); break; }
      if (currentSnapshot?.unreadable || !currentSnapshot?.parsed || !/^[0-9a-f]{64}$/.test(currentSnapshot.sha256 ?? '')) {
        evidenceFailure('status unreadable; operator must inspect'); break;
      }
      if (currentSnapshot.sha256 !== item.sha256) { skip('status bytes changed; operator must inspect'); continue; }
      const assessedDead = deadRuns.find(d => d.metadata.prHead === item.prHead);
      const owner = assessedDead ? await pendingEvidence(assessedDead.context.row, item.head, currentSnapshot) : null;
      if (readFailed || owner?.ownerAlive == null) {
        evidenceFailure('settle liveness unreadable; operator must inspect'); break;
      }
      if (owner?.ownerAlive !== false) { skip('settle owner death not proven; operator must inspect'); continue; }
      let psText, facts;
      try { psText = await readLiveJobs(); }
      catch (error) { evidenceFailure(`ps unreadable: ${msg(error)}; operator must inspect`); break; }
      try { facts = await readPrFacts(key); }
      catch (error) { evidenceFailure(`PR facts unreadable: ${msg(error)}; operator must inspect`); break; }
      if (!shaValid(facts?.head) || !Array.isArray(facts.labels) || !facts.labels.every(l => typeof l === 'string' && l.trim())) {
        evidenceFailure('PR head/labels unreadable; operator must inspect'); break;
      }
      if (facts.head !== item.head || facts.labels.includes('review:accepted') || facts.labels.includes('review:pending')) {
        skip('PR head/labels changed or unreadable; operator must inspect'); continue;
      }
      const owed = await deadRunProof(key, currentSnapshot, facts.labels);
      if (owed?.owed == null) { evidenceFailure(`settle review proof unreadable: ${owed?.why ?? 'missing proof'}`); break; }
      const decision = planDeadRedTeamRun({ snapshot: currentSnapshot, ownerAlive: false,
        liveJobs: [], psText, labels: facts.labels, owed, nowMs: now });
      if (decision.kind === 'wait') { evidenceFailure(`settle evidence refused: ${decision.reason}`); break; }
      if (decision.kind !== 'settle' || owed?.owed !== false) { skip(`settle recheck refused: ${decision.reason}`); continue; }
      record({ ...item, ts, phase: 'intent', mode: cfg.mode });
      const outcome = await settleDeadRun({ ...key, snapshot: currentSnapshot });
      if (typeof outcome?.published !== 'boolean') throw Error('settle publication result unreadable; operator must inspect');
      record({ ...item, ts, phase: 'did', mode: cfg.mode, published: outcome.published });
    } catch (error) {
      incomplete = true;
      base.errors.push(`settle: ${msg(error)}`);
      record({ ...item, ts, phase: 'error', error: msg(error) });
      break; // Stop settlement after the first error; operator must inspect, never retry.
    }
  }
  for (const r of records.filter((x) => x.phase === 'would-do')) log(`pr-stall-sweep (${cfg.mode}) would ${r.action} ${r.prHead} [${r.lane}]: ${r.reason}`);
  return { ...base, errorsTotal: base.errors.length, state: { lastRunAt: now }, items, act: plan.act, held: plan.held, incomplete, records };
  }
}
