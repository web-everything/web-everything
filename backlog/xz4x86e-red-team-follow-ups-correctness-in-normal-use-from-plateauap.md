---
kind: story
size: 2
status: open
scope: ["we:.github/workflows/ci.yml"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from plateauapp/plateau-app#321 (head 489674d19)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#321 (reviewed head `489674d190308629e705c3ccb650f9574035f046`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:.github/workflows/ci.yml:120` — (edge-case, degraded) The one-day source artifact breaks failed-job reruns after expiration
   - Scenario: Let fui-source succeed and a test-part fail transiently. After fui-ci-src expires, select Re-run failed jobs. The successful fui-source job is not rerun, so the retried test-part fails at Download the Frontier UI code before executing tests, leaving the required test check red. Retrying a supported workflow run should still provide its source dependency; currently this requires rerunning all jobs.
   - Class: correctness-in-normal-use (basis: The workflow unconditionally downloads an artifact retained for only one day. GitHub supports reruns for 30 days and reruns selected jobs and their dependents, leaving successful prerequisites untouched: [rerun semantics] (https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs). Artifacts are downloadable before expiration: [artifact expiration] (https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts). This follows from workflow configuration and documented platform behavior; it was not reproduced on GitHub.)
   - Claude's re-check: demonstrated break

## Acceptance

- [A1] **Executable** — TODO: a command that fails before this item lands and passes after.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] TODO: what this item deliberately does not do — or `n/a: <why>` when nothing is excluded.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — TODO: the handling, or n/a: <why>.
2. **Truncated reads** — TODO: the handling, or n/a: <why>.
3. **Shared state files** — TODO: the handling, or n/a: <why>.
4. **Fail closed** — TODO: the handling, or n/a: <why>.
5. **Identity scoping** — TODO: the handling, or n/a: <why>.
6. **State over time** — TODO: the handling, or n/a: <why>.
7. **Who wrote it** — TODO: the handling, or n/a: <why>.
