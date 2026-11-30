---
bornAs: xs7m4q2
kind: task
status: open
dateOpened: "2026-11-29"
tags: [conveyor, testing]
---

# Select soak wrappers for every changed scenario module

Prevention owed by PR #7601's 2026-11-29 review: a changed interrupted-trust replay failed before spawning because its fixture had an empty scope, while the soak-shard job was skipped. The fixture repair alone does not prevent another unexecuted scenario from merging.

Also tracks prevention owed by PR #7693's 2026-11-30 review: its newly added stale-rerun-credential-refusal-spends-budget soak test failed with `session-slug: unknown repo fixture/credential-replay`, but PR-event CI skipped the full soak shards. This is the same execution gap; selecting a wrapper for a shard that never runs on pull_request is insufficient.

Update the daemon-soak selection path in we:.github/workflows/ci.yml and we:scripts/conveyor/soak/soak-scope.mjs so every changed we:scripts/conveyor/soak/breaks/<name>.mjs selects its corresponding soak wrapper (for example, we:scripts/conveyor/soak/breaks/orphan-guard-bounded-per-pr.soak.test.mjs). Retain conservative selection on unreadable evidence and account for renamed modules. This differs from #4266, which checks whether a break artifact qualifies as replay evidence, rather than ensuring its execution.

Add a deterministic PR-time gate (for example in we:.github/workflows/soak-replay-gate.yml) that actually runs every added or changed we:scripts/conveyor/soak/breaks/*.soak.test.mjs file against the PR head with we:vitest.soak.config.ts. Include wrappers selected by scenario-only changes. Keep the full soak shards deferred to the merge queue; the targeted gate must run independently of the full-shard pull_request skip.

## Acceptance

- A scenario-only PR selects the matching wrapper even when its wrapper is unchanged.
- Multiple changed scenarios select every matching wrapper; unrelated wrappers need not be selected.
- A missing wrapper or unreadable diff produces an explicit failure or conservative full selection, never silent success.
- A selection regression test uses the PR #7601 orphan-guard-bounded-per-pr scenario path and demonstrates the wrapper reaches the shard runner.
- A PR adding or changing one or several soak test wrappers executes all of them before merge-queue admission, even when full soak shards are skipped. A renamed wrapper selects its destination; deleted wrappers are not executed.
- A wiring regression test uses PR #7693's we:scripts/conveyor/soak/breaks/stale-rerun-credential-refusal-spends-budget.soak.test.mjs path: an injected failing runner makes the PR-time gate fail; a passing runner makes it pass. Assert the real gate passes every selected path and the soak configuration to the runner, rather than only testing path selection.
- Unreadable or truncated diff evidence, a missing selected file, or runner failure cannot report success. File paths are passed as argv data, with a bounded runner timeout and an actionable failure identifying the selected tests.
