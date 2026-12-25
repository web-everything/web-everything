---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/workflow-contract.mjs", "we:scripts/ci/check-layout-shards.mjs", "we:scripts/ci/__tests__/workflow-contract.test.mjs", "we:scripts/ci/__tests__/check-layout-shards.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — In workflowProblems, pin the exact permissions of the workflow and of every job in we:ci.yml, reject unkn… (from frontier-ui/frontierui#210 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/workflow-contract.mjs:95` — In `workflowProblems`, pin the exact permissions of the workflow and of every job in we:ci.yml, reject unknown job names, and require every web-everything checkout to use the pinned commit. Add a test that a new write job is refused.
2. `we:scripts/ci/check-layout-shards.mjs:58` — Put the entry-point check in one shared helper that uses realpath, and add a check:standards rule that rejects a direct comparison of `process.argv[1]` anywhere else under scripts/.
3. `we:scripts/ci/workflow-contract.mjs:182` — Have each 'refuses' case assert the expected message, and give the second job in this case the same valid steps as the first.

Idempotency key (do not edit): approval-prevention-key:frontier-ui/frontierui#210@70fe395f47d3d5834ce007b863e78b0ded873cb3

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
