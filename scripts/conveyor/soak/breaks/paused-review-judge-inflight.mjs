/** A running third review must leave the head's paused-alert receipt available. */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../', import.meta.url));

export function probe(checkout = root) {
  const dir = mkdtempSync(join(tmpdir(), 'paused-judge-'));
  try {
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { join } from 'node:path';
      import { pathToFileURL } from 'node:url';
      import { utimesSync } from 'node:fs';
      import { strictEqual, deepStrictEqual } from 'node:assert';
      const [checkout, dir] = process.argv.slice(1);
      const load = path => import(pathToFileURL(join(checkout, path)));
      const { reviewSignalRun } = await load('scripts/operations/__fixtures__/review-signal-run.mjs');
      const { createFileRunStore } = await load('scripts/operations/run-store.mjs');
      const { readReviewRuns, pausedReviewSignal, runMergeWatchSignals } = await load('scripts/conveyor/pass-daemons/pr-merge-watch-signals.mjs');
      const repo = 'example/widgets', pr = 7, head = 'a'.repeat(40), now = Date.now();
      const store = createFileRunStore(dir);
      const write = (id, stage) => {
        const run = reviewSignalRun({ id: 'review-pr-' + id, stage, repo, pr, head });
        store.write(run);
        utimesSync(join(dir, run.id + '.json'), now / 1000, now / 1000);
        return run;
      };
      write('r1', 'finished');
      write('r2', 'finished');
      const run = write('r3', 'judge');
      strictEqual(run.pending.kind, 'judge');
      strictEqual(run.verdict, null);
      const rows = readReviewRuns({ dir, now });
      strictEqual(rows.find(row => row.id === run.id).open, true, 'a persisted judge suspension is in flight');
      strictEqual(pausedReviewSignal(rows, { head, now, labels: [] }), null, 'two finished plus one running must not reach the cap');
      const receipt = {}, sent = [];
      let saved = 0;
      const tick = stamp => runMergeWatchSignals({ repo, pr: { number: pr, headRefOid: head, labels: [] }, receipt, now: stamp,
        config: {}, read: args => {
          if (args[1].includes('/timeline?')) return [];
          if (args[1].includes('/check-runs?')) return { check_runs: [] };
          if (args[1] === 'repos/' + repo + '/commits/' + head) return { sha: head, commit: { committer: { date: new Date(now).toISOString() } } };
          throw Error('unexpected GitHub read');
        }, send: async event => sent.push(event), save: () => saved++, failure: () => { throw Error('signal read failed'); },
        signalLogs: () => [], reviewRuns: () => readReviewRuns({ dir, now: stamp }) });
      await tick(now);
      deepStrictEqual(sent, []);
      deepStrictEqual(receipt, {});
      strictEqual(saved, 0);
      await tick(now + 91 * 60_000);
      await tick(now + 91 * 60_000);
      strictEqual(sent.length, 1, 'the eventual paused alert must still publish exactly once');
      strictEqual(sent[0].kind, 'review-paused-no-verdict');
      strictEqual(sent[0].detail.runs, 3);
      strictEqual(saved, 1);
    `, checkout, dir], { encoding: 'utf8', timeout: 15_000, maxBuffer: 1024 * 1024,
      env: { ...process.env, WE_UNDER_TEST: '1', WE_DAEMON_EVENTS: join(dir, 'events.jsonl') } });
    return { violations: child.status === 0 ? [] : [child.stderr.trim() || child.error?.message || 'judge-pending review counted toward paused cap'] };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

export default {
  id: 'paused-review-judge-inflight',
  title: 'a judge-pending third review preserves the paused-alert receipt',
  card: 'PR #7833 / premature paused-review signal #7823',
  fixedBy: { sha: 'HEAD', where: 'lane/paused-review-signal-inflight',
    paths: ['scripts/conveyor/pass-daemons/pr-merge-watch-signals.mjs'] },
  fixPresent: { marker: 'reviewRunIsOpen' },
  run: () => probe(),
  judge: report => report.violations,
};
