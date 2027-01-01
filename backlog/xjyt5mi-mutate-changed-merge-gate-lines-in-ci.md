---
bornAs: xjyt5mi
kind: story
size: 5
status: open
scope: ["we:.github/workflows/", "we:scripts/ci/", "we:scripts/lib/__tests__/merge-gate-ci.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Mutate changed merge-gate lines in CI

PR #8266's advisory review found that restoring a blanket hold on edited service notes left all gate tests green. The repair adds a named regression; this card owns the requested changed-line mutation check for merge-gate modules in CI.

## Acceptance

- [A1] **Must** — select changed executable lines in the merge-gate modules against the PR's actual base, run bounded mutations in disposable test copies, and publish surviving mutants with source lines and the tests selected for them. Never mutate the checked-out implementation or protected shared state.
- [A2] **Executable** — a CI harness fixture introduces a blanket edited-note hold and proves that `an edited park or review note of ours does not hold a settled head` in `we:scripts/lib/__tests__/merge-gate-ci.test.mjs` kills it. A second fixture removes the durable-history hold and proves the edited/deleted-break regressions kill it. Wire these fixtures into a named unit test under `we:scripts/ci/` and the CI job.
- [A3] **Must** — timeout, missing base, empty or incomplete test selection, and mutation infrastructure failure report incomplete verification rather than a passing score. Set explicit time, process and mutation-count budgets and provide an operator-visible manual-review fallback.

## Non-goals

- [N1] No full-repository mutation campaign, changed merge authorization, network access from mutants, or automatic waiver of surviving mutants.

## Edge cases this change must handle

- Untrusted text: changed paths and report text remain argv/data, never shell commands.
- Truncated read: incomplete diffs or test discovery cannot produce a green result.
- Shared state: each worker owns a disposable directory; interruption cleans only that worker's files.
- Rollback: an interrupted or failed mutation leaves the original checkout byte-identical.
- Normalization: compare full base/head identities and handle renamed modules.
- Resource bounds: cap worker count, mutations, output and execution time; report skipped work.
- Trust boundary: CI runs trusted harness code; PR source and mutant output are untrusted test data.
