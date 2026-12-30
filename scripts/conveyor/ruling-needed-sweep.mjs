#!/usr/bin/env node
/**
 * @file scripts/conveyor/ruling-needed-sweep.mjs
 * @description THE `advisory:ruling-needed` LABEL — a derived view, never a source of truth. A PR carries it
 *   exactly while its CURRENT head has an attempted mandatory-referral record with confirmed findings that still
 *   await a block/card/not-real ruling (`we:scripts/lib/ruling-ledger.mjs#rulingNeeded`). It goes on when the
 *   review parks and comes off on a ruling or a new head. This legacy thread-based command now reports only;
 *   pr-label-mirror --apply alone writes the label from the verdict ledger (G2).
 *
 * WHY: live 2026-10-04, PR #3794 sat parked about 8 hours ("review paused: N referrals need a ruling") with
 * nothing on the PR that said so; the label is the at-a-glance half of the fix (the NEEDS-YOU row, push and
 * health alert are the rest).
 *
 * Deliberately NOT in `ADVISORY_LABELS`: that pair is dropped by the staleness sweep whenever no advisory note
 * covers the head, and a parked review posts no fresh note, so a member of that pair would flap off every tick.
 * It never touches `review:*` or `advisory:accepted|changes`.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSyncThrottled } from '../lib/gh-throttle.mjs';
import { readSharedOpenPrs } from '../lib/pr-snapshot.mjs';
import { parsedGh, readableRows, withListedCommentAccountsPerPr } from '../lib/comment-accounts.mjs';
import { createGhProvider } from '../lib/review-label-provider.mjs';
import { labelNames } from '../lib/advisory-labels.mjs';
import { RULING_NEEDED_LABEL, rulingNeeded } from '../lib/ruling-ledger.mjs';
import { loadFixerLadder } from './fixer-ladder.mjs';
import { referralCardReadable } from '../lib/referral-card-readable.mjs';
import { writeAllSync, writeLineSync } from '../lib/write-all-sync.mjs';
import { resolveChildTimeoutMs } from '../lib/bounded-child.mjs';
import { defaultReadPr } from './advisory-label-sweep.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** The gate's own card rule, so the label never clears while the gate still holds a `card` ruling on a missing card. */
const gateCardReadable = (ref) => referralCardReadable(ref, REPO_ROOT);

/** PURE: what to do about the label on one PR. */
export function planRulingNeededLabel(pr, opts = {}) {
  const has = labelNames(pr?.labels).includes(RULING_NEEDED_LABEL);
  const need = rulingNeeded(pr, opts);
  if (need && !has) return { action: 'add', need };
  if (!need && has) return { action: 'remove', need: null };
  return { action: 'none', need };
}

/** A listed thread names authors by login only, so their accounts are read with it; unreadable holds that PR. */
export function defaultListPrs({ exec = execFileSyncThrottled, repo = null } = {}) {
  const numbered = (rows) => readableRows(withListedCommentAccountsPerPr(rows, { gh: parsedGh(exec) }), { pass: 'ruling-needed-sweep' });
  if (exec === execFileSyncThrottled) { const shared = readSharedOpenPrs({ repo, fields: 'number,labels,headRefOid,comments' }); if (shared) return numbered(shared); }
  const argv = ['pr', 'list', '--state', 'open', '--limit', '200', '--json', 'number,labels,headRefOid,comments'];
  if (repo) argv.push('--repo', repo);
  const out = exec('gh', argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, timeout: resolveChildTimeoutMs(), killSignal: 'SIGKILL' });
  const parsed = JSON.parse(String(out || '[]'));
  return Array.isArray(parsed) ? numbered(parsed) : [];
}

/**
 * Report legacy thread-derived drift only. Never writes labels, even without dryRun.
 * @returns {Array<{num:number, action:'add'|'remove'|'skipped', error?:string}>}
 */
export function sweepRulingNeededLabels({ repo = null, listPrs = defaultListPrs, provider = createGhProvider(), readPr = defaultReadPr, dryRun = false } = {}) {
  const prs = listPrs({ repo });
  const results = [];
  let resolvedRepo = repo;
  // Where the effective fixer-escalation ladder hands a twice-ignored finding to the operator.
  let humanAt;
  try { humanAt = loadFixerLadder().humanAt; } catch { /* the platform default stands */ }
  for (const pr of Array.isArray(prs) ? prs : []) {
    // Missing markers in a partial snapshot cannot exclude a PR from this pass.
    let live;
    try {
      if (resolvedRepo == null) resolvedRepo = provider.currentRepo();
      if (typeof resolvedRepo !== 'string' || !resolvedRepo.trim()) throw new Error('missing repository');
      live = readPr({ repo: resolvedRepo, number: pr.number });
      if (live?.state !== 'OPEN') throw new Error('PR is not open');
      if (!Array.isArray(live.labels) || live.labels.some((label) =>
        typeof (label?.name ?? label) !== 'string' || !(label?.name ?? label).trim())) throw new Error('unusable labels');
      if (typeof live.headRefOid !== 'string' || !live.headRefOid.trim()) throw new Error('missing head');
      if (!Array.isArray(live.comments)) throw new Error('comments read returned no array');
      if (live.number != null && live.number !== pr.number) throw new Error('PR number mismatch');
    } catch (e) {
      results.push({ num: pr.number, action: 'skipped', error: `live re-read failed: ${String(e?.message ?? e).split('\n')[0]}` });
      continue;
    }
    const plan = planRulingNeededLabel(live, { cardReadable: gateCardReadable, ...(humanAt === undefined ? {} : { humanAt }) });
    if (plan.action === 'none') continue;
    const entry = { num: pr.number, action: plan.action };
    // Compatibility report only: pr-label-mirror --apply is the sole writer (G2).
    results.push(entry);
  }
  return results;
}

const IS_CLI = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (IS_CLI) {
  const argv = process.argv.slice(2);
  const flag = (name) => (argv.find((a) => a.startsWith(`--${name}=`)) || '').slice(name.length + 3) || undefined;
  try {
    const dryRun = argv.includes('--dry-run');
    const results = sweepRulingNeededLabels({ repo: flag('repo') || null, dryRun });
    for (const r of results) writeLineSync(2, `  PR #${r.num}: ${r.error ? 'FAILED to plan ' : 'would '}${r.action} ${RULING_NEEDED_LABEL}${r.error ? ` (${r.error})` : ''}`);
    writeAllSync(1, `${JSON.stringify({ checked: true, changed: results.length, results })}\n`);
  } catch (e) { writeLineSync(2, `error: ${String(e?.message ?? e)}`); process.exitCode = 1; }
}
