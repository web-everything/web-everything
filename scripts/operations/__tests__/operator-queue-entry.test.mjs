/**
 * @file operator-queue-entry.test.mjs — the CLI entry guard must hold for a symlinked / oddly-spelled argv[1].
 *
 * Regression: `node $TMPDIR/operator-queue.mjs` (macOS `$TMPDIR` ends in `//`) or a copy under `/tmp`
 * (a symlink to `/private/tmp`) printed nothing and exited 0, because the guard compared the resolved
 * `import.meta.url` with the UNRESOLVED argv path, so `main()` never ran.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { isCliEntry } from '../operator-queue.mjs';

const SOURCE = join(dirname(fileURLToPath(import.meta.url)), '..', 'operator-queue.mjs');
// The queue imports its advisory parser from `../lib/`, so a copy is only runnable with that leaf beside it in
// the same `operations/` + `lib/` layout — stage both, then run the copy under `<root>/operations/`.
const LEAF = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'lib', 'advisory-labels.mjs');
const stage = (root) => {
  mkdirSync(join(root, 'operations'), { recursive: true });
  mkdirSync(join(root, 'lib'), { recursive: true });
  copyFileSync(SOURCE, join(root, 'operations', 'operator-queue.mjs'));
  copyFileSync(LEAF, join(root, 'lib', 'advisory-labels.mjs'));
  copyFileSync(join(dirname(LEAF), 'constellation-repos.mjs'), join(root, 'lib', 'constellation-repos.mjs'));
  // R945 — constellation-repos imports the repo-name setting; an unstaged import fails the copy before `main()` runs.
  copyFileSync(join(dirname(LEAF), 'repo-names.mjs'), join(root, 'lib', 'repo-names.mjs'));
  mkdirSync(join(root, 'conveyor'));
  copyFileSync(join(dirname(LEAF), '../conveyor/unsupported-repo.mjs'), join(root, 'conveyor/unsupported-repo.mjs'));
  // The queue also reads its STOOD DOWN section off `../conveyor/stand-down.mjs` (we:backlog/x6cjgz5) — stage it
  // too, or the staged copy fails to import and `main()` never runs.
  copyFileSync(join(dirname(LEAF), '../conveyor/stand-down.mjs'), join(root, 'conveyor/stand-down.mjs'));
  // …and its STUCK — INSPECTED section off `../conveyor/stuck-pr-dispatch-marker.mjs` (epic #3383) — same
  // reason: an unstaged import fails the copy silently and `main()` never runs.
  copyFileSync(join(dirname(LEAF), '../conveyor/stuck-pr-dispatch-marker.mjs'), join(root, 'conveyor/stuck-pr-dispatch-marker.mjs'));
  // #x5n4zn3 — `stand-down.mjs` now imports `../lib/bounded-child.mjs` (the shared per-child timeout budget its
  // own `gh` call reuses) — stage it too, same reason as every other transitive dependency above.
  copyFileSync(join(dirname(LEAF), 'bounded-child.mjs'), join(root, 'lib/bounded-child.mjs'));
  symlinkSync(join(dirname(LEAF), 'gh-throttle.mjs'), join(root, 'lib/gh-throttle.mjs'));
  // #3383 — `stand-down.mjs` now also imports `../lib/marker-authorship.mjs` (the shared trusted-author gate
  // every marker counter runs a comment through) — stage it too, or the staged copy fails to import and
  // `main()` silently never runs (the exact failure mode this file's own header names).
  copyFileSync(join(dirname(LEAF), 'marker-authorship.mjs'), join(root, 'lib/marker-authorship.mjs'));
  // PR #4834 — `marker-authorship.mjs` / `stand-down.mjs` now import `../lib/github-app-identity.mjs` (the
  // automation-login list), which pulls in more leaves — stage the whole chain, same failure mode as above.
  for (const f of ['github-app-identity.mjs', 'our-account.mjs', 'settings-files.mjs', 'policy-cascade.mjs', 'settings-safe-direction.mjs', 'operator-override-reader.mjs', 'comment-accounts.mjs', 'under-test.mjs', 'under-test.cjs', 'github-app-installations.mjs']) {
    copyFileSync(join(dirname(LEAF), f), join(root, 'lib', f));
  }
  // card 89 S1 — daemon-last-good.mjs now imports the daemon-clone-layout leaf (logical clone identity).
  copyFileSync(join(dirname(LEAF), 'daemon-clone-layout.mjs'), join(root, 'lib/daemon-clone-layout.mjs'));
  // #4077 — the HEALTH section (`--with-health`) reads the health store via `../conveyor/health-watch-section.mjs`,
  // which renders through the pure core (+ its `../lib/secret-scrub.mjs` leaf) — stage all three, same reason as
  // above.
  // Stage the core's tick helpers and import-free maintenance defaults leaves.
  for (const f of ['health-watch-section.mjs', 'health-watch-core.mjs', 'health-pr-attempts.mjs', 'health-builder-ticks.mjs', 'health-loop-ticks.mjs', 'tmp-sweep-config.mjs', 'claude-jobs-archive-config.mjs']) {
    copyFileSync(join(dirname(LEAF), '../conveyor', f), join(root, 'conveyor', f));
  }
  copyFileSync(join(dirname(LEAF), 'secret-scrub.mjs'), join(root, 'lib/secret-scrub.mjs'));
  // PR #6622 — red-team-gate.mjs reads the sealed stored evidence through this leaf, which resolves the runs dir via
  // `../operations/coordination-root.mjs` — stage both, or the staged copy fails to import and `main()` never runs.
  copyFileSync(join(dirname(LEAF), 'red-team-sealed-status.mjs'), join(root, 'lib/red-team-sealed-status.mjs'));
  copyFileSync(join(dirname(LEAF), '../operations/coordination-root.mjs'), join(root, 'operations/coordination-root.mjs'));
  // #4077 continuation — `health-watch-core.mjs` now imports `./health-smells-notify-list.mjs` (the ONE
  // declared place for the notify-in-shadow list; a plain data file, no further leaf needs staging) — stage
  // it too, or the staged copy fails to import and `main()` silently never runs (same failure mode as every
  // other unstaged import above).
  copyFileSync(join(dirname(LEAF), '../conveyor/health-smells-notify-list.mjs'), join(root, 'conveyor/health-smells-notify-list.mjs'));
  // health-watch-section.mjs finds the pinned state root via `../lib/daemon-last-good.mjs#daemonConveyorStateRoot`
  // (the SAME shared #4052 helper `run-scorecard-store.mjs` uses — picked deliberately over the much heavier
  // `daemon-rebuild.mjs`, which would drag its whole build/smoke/child_process graph into this leaf; that file
  // is itself node-builtins-only — "import-light", see its own header — so no further leaf needs staging).
  copyFileSync(join(dirname(LEAF), 'daemon-last-good.mjs'), join(root, 'lib/daemon-last-good.mjs'));
  // item 68a — the health parsers strip the daemon-log timestamp via the import-free `../lib/log-timestamp.mjs`.
  copyFileSync(join(dirname(LEAF), 'log-timestamp.mjs'), join(root, 'lib/log-timestamp.mjs'));
  // The red-team disposition reader also imports carry-marker and human-clearance readers.
  // Link review-escalation like gh-throttle above so its larger graph resolves from the source tree;
  // the queue's optional readers remain absent from this partial copy.
  copyFileSync(join(dirname(LEAF), 'red-team-gate.mjs'), join(root, 'lib/red-team-gate.mjs'));
  // The gate asks the publisher's evidence check; link the policy so its larger graph resolves from the source tree.
  symlinkSync(join(dirname(LEAF), 'review-red-team-policy.mjs'), join(root, 'lib/review-red-team-policy.mjs'));
  symlinkSync(join(dirname(LEAF), 'red-team-shared.mjs'), join(root, 'lib/red-team-shared.mjs'));
  // The gate's finding-class policy reader is a required dependency (imports policy-cascade, staged above).
  copyFileSync(join(dirname(LEAF), 'finding-class-policy.mjs'), join(root, 'lib/finding-class-policy.mjs'));
  // The gate's ruling-precedence resolver is a required, import-free dependency.
  copyFileSync(join(dirname(LEAF), 'red-team-disposition.mjs'), join(root, 'lib/red-team-disposition.mjs'));
  // The disposition reader's operator identity helper imports marker-authorship and red-team-gate, both staged here.
  copyFileSync(join(dirname(LEAF), 'operator-identity.mjs'), join(root, 'lib/operator-identity.mjs'));
  copyFileSync(join(dirname(LEAF), 'review-verdict-carried-marker.mjs'), join(root, 'lib/review-verdict-carried-marker.mjs'));
  symlinkSync(join(dirname(LEAF), 'review-escalation.mjs'), join(root, 'lib/review-escalation.mjs'));
  // The disposition reader also reads the operator's round grants (a grant after a round-cap record reopens the
  // send-back step); its own imports (marker-authorship, constellation-repos) are already staged above.
  copyFileSync(join(dirname(LEAF), '../conveyor/round-extension-mark.mjs'), join(root, 'conveyor/round-extension-mark.mjs'));
};

let dir;
let env;
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'we-op-queue-entry-')));
  mkdirSync(join(dir, 'bin'));
  // Fake `gh` so the run never touches the network: every repo has zero open PRs.
  writeFileSync(join(dir, 'bin', 'gh'), '#!/bin/sh\necho "[]"\n');
  chmodSync(join(dir, 'bin', 'gh'), 0o755);
  env = { ...process.env, LANE_POOL_ROOT: join(dir, 'pool'), PATH: `${join(dir, 'bin')}:${process.env.PATH}` };
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const run = (scriptPath) => spawnSync(process.execPath, [scriptPath, '--repo=x/y'], { encoding: 'utf8', env });

describe('operator-queue CLI entry guard', () => {
  it('runs main() when invoked through a symlinked directory', () => {
    stage(join(dir, 'real'));
    symlinkSync(join(dir, 'real'), join(dir, 'link'));
    const result = run(join(dir, 'link', 'operations', 'operator-queue.mjs'));
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('NEEDS YOU');
  });

  it('runs main() when invoked through a symlink to the file and a doubled slash', () => {
    stage(join(dir, 'real'));
    symlinkSync(join(dir, 'real', 'operations', 'operator-queue.mjs'), join(dir, 'real', 'operations', 'alias.mjs'));
    const result = run(`${dir}/real//operations//alias.mjs`);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('NEEDS YOU');
  });

  it('isCliEntry is false when imported (argv[1] is another file) or when argv[1] is missing', () => {
    expect(isCliEntry(fileURLToPath(import.meta.url))).toBe(false);
    expect(isCliEntry(undefined)).toBe(false);
  });

  it('reports a missing send-back reader and withholds otherwise ready PRs in a partial copy', () => {
    stage(join(dir, 'real'));
    const head = 'b'.repeat(40);
    const prs = ['review:human', 'review:accepted'].map((label, index) => ({
      number: index + 1, title: `PR ${index + 1}`, headRefOid: head, mergeable: 'MERGEABLE',
      labels: [{ name: label }, { name: 'advisory:accepted' }],
      comments: [{ author: { login: 'web-everything', type: 'Bot', id: 332649731 },
        body: `**Verdict:** accept\n**Advisory outcome:** accept\nNet basis: \`${'a'.repeat(40)}..${head}\`` }],
      statusCheckRollup: label === 'review:human' ? []
        : [{ name: 'merge-gate', status: 'COMPLETED', conclusion: 'FAILURE' }],
    }));
    writeFileSync(join(dir, 'bin', 'gh'), `#!/usr/bin/env node\nprocess.stdout.write(${JSON.stringify(JSON.stringify(prs))});\n`);
    const result = spawnSync(process.execPath,
      [join(dir, 'real', 'operations', 'operator-queue.mjs'), '--repo=x/y', '--json'],
      { encoding: 'utf8', env: { ...env, WE_GH_THROTTLE_LOCK_ROOT: join(dir, 'throttle') } });
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.errors).toContainEqual(expect.stringMatching(/operator send-back check unavailable:.*operator-send-backs\.mjs/));
    expect(report.ready).toEqual([]);
    expect(report.notReady.map(row => row.number)).toEqual([1, 2]);
    for (const row of report.notReady) {
      expect(row.reasons).toContainEqual(expect.stringMatching(/^operator send-back check unavailable:/));
    }
  });

  it('isCliEntry falls back to the raw path when argv[1] does not exist', () => {
    expect(isCliEntry(join(dir, 'missing.mjs'), 'file:///nowhere.mjs')).toBe(false);
  });
});
