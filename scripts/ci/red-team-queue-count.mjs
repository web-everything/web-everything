#!/usr/bin/env node
/**
 * @file scripts/ci/red-team-queue-count.mjs
 * @description READ ONLY. Reads the `merge-gate` job logs of the merge-queue runs and prints how many queue attempts
 *   in a row (newest first) the red-team row would have passed, and every "would hold", merged or not.
 *   It is the count asked for before `mergeGate.redTeamInQueue` moves to `hold`.
 *
 * Usage: node scripts/ci/red-team-queue-count.mjs --repo=<owner/name> [--limit=<merged PRs, default 80>]
 */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ciJobLogApiArgs } from '../lib/gh-ci-log.mjs';

const LINE = /(?:^|Z )red-team \((?:count|hold)\): would (pass|hold): (.*) \(#([1-9][0-9]*) at [0-9a-z]+\)\s*$/;

/** The printed red-team lines of one job log. Pure. */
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
export function collectQueueAttempts({ repo, merged, gh }) {
  const oldest = Math.min(...merged.map((p) => Date.parse(p.mergedAt)));
  const seen = [];
  let unread = 0;
  let listed = 0;
  let expectedTotal;
  for (let page = 1; page <= 20; page++) {
    let runs;
    try {
      const response = JSON.parse(gh(['api', `repos/${repo}/actions/runs?event=merge_group&per_page=100&page=${page}`]));
      runs = response.workflow_runs;
      if (!Array.isArray(runs) || !Number.isSafeInteger(response.total_count) || response.total_count < 0) throw new Error('run list missing');
      expectedTotal ??= response.total_count;
      if (response.total_count !== expectedTotal || runs.length !== Math.min(100, expectedTotal - listed)) {
        return { seen, unread, complete: false, incompleteReason: `queue run list incomplete on page ${page}` };
      }
      listed += runs.length;
    } catch {
      return { seen, unread, complete: false, incompleteReason: `queue run list unreadable on page ${page}` };
    }
    for (const run of runs) {
      const num = Number(/\/pr-([1-9][0-9]*)-/.exec(run.head_branch ?? '')?.[1]);
      if (run.name !== 'Merge gate' || !num) continue;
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
    if (runs.length < 100) return { seen, unread, complete: true };
  }
  return { seen, unread, complete: false, incompleteReason: 'queue history still has runs after 20 full pages' };
}

export function main(argv, {
  gh = (args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }),
  write = (s) => process.stdout.write(s),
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
  const { seen, unread, complete, incompleteReason } = collectQueueAttempts({ repo, merged, gh });
  write(`merged PRs read: ${merged.length}; queue runs unread: ${unread}\n`);
  if (!complete) {
    write(`queue count incomplete: ${incompleteReason}; no complete count or passing streak reported\n`);
    return 1;
  }
  const result = tally(merged, seen);
  write(`queue attempts counted: ${result.attempts}\n`);
  write(`would pass, in a row: ${result.inARow}${result.endedAt ? ` (ends at #${result.endedAt.num}: ${result.endedAt.why})` : ''}\n`);
  for (const h of result.holds) write(`would hold on #${h.num} (${h.merged ? 'merged' : 'not merged'}, ${h.at}): ${h.reason}\n`);
  if (!result.holds.length) write('would hold: none\n');
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv.slice(2));
}
