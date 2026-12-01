---
bornAs: xh7s9q2
kind: task
status: open
scope: ["we:scripts/conveyor/soak/", "we:scripts/lib/daemon-soak-scope.mjs", "we:.github/workflows/ci.yml"]
dateOpened: "2026-11-30"
tags: [testing, prevention]
---

# Run every added or modified soak test in its pull request

Prevention owed by PR #7724: a new discard replay used an inadmissible fixture
repo and stayed red while the PR's selected soak checks skipped it. This extends
the affected-import coverage requested in #8710 to directly changed soak tests.

## Acceptance

- Every added or modified `*.soak.test.mjs` runs in that PR, regardless of the
  selection from `we:scripts/lib/daemon-soak-scope.mjs`.
- Producer and workflow tests cover an otherwise empty selection, a changed
  wrapper outside normal scope, and an unreadable change list; incomplete
  selection cannot skip green.
- Soak fixtures that enter review dispatch resolve admissible repo slugs from
  `CONSTELLATION_REPOS`; pin the discard replay's admission and execution.

## Evidence

The PR's discard replay rejected `fixture/project` before reaching discard.
The repair switches that fixture to the constellation registry; the CI selection
rule remains the deliverable of this task.
