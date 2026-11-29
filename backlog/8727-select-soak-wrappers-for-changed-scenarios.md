---
bornAs: xs7m4q2
kind: task
status: open
dateOpened: "2026-11-29"
tags: [conveyor, testing]
---

# Select soak wrappers for every changed scenario module

Prevention owed by PR #7601's 2026-11-29 review: a changed interrupted-trust replay failed before spawning because its fixture had an empty scope, while the soak-shard job was skipped. The fixture repair alone does not prevent another unexecuted scenario from merging.

Update the daemon-soak selection path in we:.github/workflows/ci.yml and we:scripts/conveyor/soak/soak-scope.mjs so every changed we:scripts/conveyor/soak/breaks/<name>.mjs selects its corresponding soak wrapper (for example, we:scripts/conveyor/soak/breaks/orphan-guard-bounded-per-pr.soak.test.mjs). Retain conservative selection on unreadable evidence and account for renamed modules. This differs from #4266, which checks whether a break artifact qualifies as replay evidence, rather than ensuring its execution.

## Acceptance

- A scenario-only PR selects the matching wrapper even when its wrapper is unchanged.
- Multiple changed scenarios select every matching wrapper; unrelated wrappers need not be selected.
- A missing wrapper or unreadable diff produces an explicit failure or conservative full selection, never silent success.
- A selection regression test uses the PR #7601 orphan-guard-bounded-per-pr scenario path and demonstrates the wrapper reaches the shard runner.
