#!/usr/bin/env node
/**
 * @file scripts/ci/red-team-queue-count.mjs
 * @description READ ONLY. Reads the `merge-gate` job logs of the merge-queue runs and prints how many queue attempts
 *   in a row (newest first) the red-team row would have passed, and every "would hold", merged or not.
 *   It is the count asked for before `mergeGate.redTeamInQueue` moves to `hold`.
 *   GitHub is asked for queue runs one UTC day at a time, from 33 days before the oldest merge read through today: a
 *   run can be started again for 30 days.
 *
 * Usage: node scripts/ci/red-team-queue-count.mjs --repo=<owner/name> [--limit=<merged PRs, default 80>]
 */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ciJobLogApiArgs } from '../lib/gh-ci-log.mjs';
import { RED_TEAM_RULE_VERSION } from '../lib/merge-gate-verdict.mjs';

const LINE = new RegExp(`(?:^|Z )red-team \\((?:count|hold), v${RED_TEAM_RULE_VERSION}\\): would (pass|hold): (.*) \\(#([1-9][0-9]*) at [0-9a-z]+\\)\\s*$`);

/** The printed red-team lines of one job log, of this version of the rule only. Pure. */
export function redTeamLines(log) {
  return String(log).split(/\r?\n/).flatMap((line) => {
    const m = LINE.exec(line);
    return m ? [{ num: Number(m[3]), pass: m[1] === 'pass', reason: m[2] }] : [];
  });
}

/**
 * What one job log says, for every PR it judged: a PR with a verdict table but no count line is listed without one, and
 * so is `num`, the PR the run was started for. Pure.
 */
export function attemptsOf(log, num) {
  const lines = redTeamLines(log);
  const judged = new Set([num, ...[...String(log).matchAll(/^(?:\S+\s+)?#([1-9][0-9]*): (?:PASS|HOLD)\s*$/gm)].map((m) => Number(m[1]))]);
  return [...lines, ...[...judged].filter((n) => !lines.some((l) => l.num === n)).map((n) => ({ num: n, pass: null }))];
}

/**
 * `merged`: [{number, mergedAt}]; `seen`: one entry per PR per queue attempt, [{num, pass, reason, at}], thrown-out and
 * never-merged ones included. The streak is over attempts, newest first: any "would hold" or missing line ends it.
 * `pass: null` is an attempt without a line, or a run that could not be read. Pure.
 */
export function tally(merged, seen) {
  const merges = new Set(merged.map((p) => p.number));
  const attempts = [...seen].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const end = attempts.findIndex((s) => s.pass !== true);
  return {
    attempts: attempts.length,
    inARow: end === -1 ? attempts.length : end,
    endedAt: end === -1 ? null : { num: attempts[end].num, why: attempts[end].pass === false ? 'would hold' : 'no count line' },
    holds: attempts.filter((s) => s.pass === false).map((s) => ({ num: s.num, at: s.at, reason: s.reason, merged: merges.has(s.num) })),
  };
}

/** Read queue attempts, including reruns and PRs that never merged. A bounded partial read is explicitly incomplete. */
export function collectQueueAttempts({ repo, merged, gh, now = Date.now() }) {
  const oldest = Math.min(...merged.map((p) => Date.parse(p.mergedAt)));
  const seen = [];
  const done = new Set();
  let unread = 0;
  // GitHub lets a run be started again for 30 days, and that attempt still queues and runs before it ends. Attempts
  // count from one day before the oldest merge, so the days start 33 before it: 30 to start again, 1 for that day, 2
  // for queue and job time. One filtered list returns at most 1,000 runs, so they are asked one UTC day at a time.
  // utc-day-slice-ok: GitHub's created= filter counts UTC days
  const first = Date.parse(new Date(oldest - 33 * 86_400_000).toISOString().slice(0, 10));
  for (let start = first; start <= now; start += 86_400_000) {
    // utc-day-slice-ok: GitHub's created= filter counts UTC days
    const day = new Date(start).toISOString().slice(0, 10);
    let listed = 0;
    let expectedTotal;
    // The day's total only proves completeness if every row counted toward it is a different run.
    const ofDay = new Set();
    for (let page = 1; expectedTotal === undefined || listed < expectedTotal; page++) {
      let runs;
      let problem;
      // A failed or short page is often a passing fault: it is read up to 3 times.
      for (let attempt = 0; attempt < 3 && !runs; attempt++) {
        try {
          const response = JSON.parse(gh(['api', `repos/${repo}/actions/runs?event=merge_group&created=${day}&per_page=100&page=${page}`]));
          const rows = response.workflow_runs;
          if (!Array.isArray(rows) || !Number.isSafeInteger(response.total_count) || response.total_count < 0) throw new Error('run list missing');
          const total = expectedTotal ?? response.total_count;
          if (total >= 1000) {
            return { seen, unread, complete: false, incompleteReason: `queue runs created on ${day} number 1000 or more` };
          }
          const ids = rows.map((row) => row?.id);
          if (response.total_count !== total || rows.length !== Math.min(100, total - listed)
            || new Set(ids).size !== ids.length || ids.some((id) => !Number.isSafeInteger(id) || ofDay.has(id))) problem = 'incomplete';
          else {
            expectedTotal = total;
            runs = rows;
          }
        } catch {
          problem = 'unreadable';
        }
      }
      if (!runs) return { seen, unread, complete: false, incompleteReason: `queue run list ${problem} on ${day}, page ${page}` };
      listed += runs.length;
      for (const run of runs) ofDay.add(run.id);
      for (const run of runs) {
        const num = Number(/\/pr-([1-9][0-9]*)-/.exec(run.head_branch ?? '')?.[1]);
        // A rerun moves `updated_at`: a run not touched since then holds no attempt that would be counted.
        if (run.name !== 'Merge gate' || !num || Date.parse(run.updated_at) < oldest - 86_400_000 || done.has(run.id)) continue;
        done.add(run.id);
        try {
          // filter=all: a rerun is its own attempt.
          const { jobs, total_count: total } = JSON.parse(gh(['api', `repos/${repo}/actions/runs/${run.id}/jobs?filter=all&per_page=100`]));
          if (!(jobs.length >= total)) throw new Error('not every job was listed');
          const gateJobs = jobs.filter((j) => j.name === 'merge-gate');
          if (!gateJobs.length) throw new Error('merge-gate job not listed');
          let runUnread = false;
          for (const job of gateJobs) {
            const at = job.completed_at ?? run.updated_at ?? run.created_at;
            // Creation order says nothing about rerun completion. Filter attempts, never whole runs or pages.
            if (Date.parse(at) < oldest - 86_400_000) continue;
            try {
              if (job.status !== 'completed') throw new Error('merge-gate job not completed');
              // Cancelled jobs may already have printed a verdict; missing logs still end the streak.
              const log = gh(ciJobLogApiArgs(`repos/${repo}/actions/jobs/${job.id}/logs`));
              seen.push(...attemptsOf(log, num).map((l) => ({ ...l, at })));
            } catch {
              runUnread = true;
              seen.push({ num, pass: null, at });
            }
          }
          if (runUnread) unread += 1;
        } catch {
          unread += 1;
          seen.push({ num, pass: null, at: run.updated_at ?? run.created_at });
        }
      }
    }
  }
  return { seen, unread, complete: true };
}

export function main(argv, {
  gh = (args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }),
  write = (s) => process.stdout.write(s),
  now = Date.now(),
} = {}) {
  const flag = (name) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const repo = flag('repo');
  const limit = Number(flag('limit') ?? 80);
  if (!repo || !Number.isSafeInteger(limit) || limit < 1) {
    process.stderr.write('usage: --repo=<owner/name> [--limit=<n>]\n');
    return 3;
  }
  const merged = JSON.parse(gh(['pr', 'list', '--repo', repo, '--state', 'merged', '--base', 'main', '--limit', String(limit), '--json', 'number,mergedAt']));
  if (!merged.length) { write('no merged PRs read\n'); return 1; }
  const { seen, unread, complete, incompleteReason } = collectQueueAttempts({ repo, merged, gh, now });
  write(`merged PRs read: ${merged.length}; queue runs unread: ${unread}\n`);
  if (!complete) {
    write(`queue count incomplete: ${incompleteReason}; no complete count or passing streak reported\n`);
    return 1;
  }
  const result = tally(merged, seen);
  write(`queue attempts counted: ${result.attempts}\n`);
  write(`would pass, in a row: ${result.inARow}${result.endedAt ? ` (ends at #${result.endedAt.num}: ${result.endedAt.why})` : ''}\n`);
  // The list of merged PRs is cut at the limit and ordered by creation, so a PR it lacks is asked for by itself.
  const states = new Map();
  const state = (h) => {
    if (h.merged) return 'merged';
    if (!states.has(h.num)) {
      try { states.set(h.num, JSON.parse(gh(['pr', 'view', String(h.num), '--repo', repo, '--json', 'state'])).state === 'MERGED' ? 'merged' : 'not merged'); }
      catch { states.set(h.num, 'merge state unread'); }
    }
    return states.get(h.num);
  };
  for (const h of result.holds) write(`would hold on #${h.num} (${state(h)}, ${h.at}): ${h.reason}\n`);
  if (!result.holds.length) write('would hold: none\n');
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv.slice(2));
}
