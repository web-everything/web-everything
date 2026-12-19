---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/codex-direct-task.mjs", "we:scripts/__tests__/codex-direct-task-sibling-queue.test.mjs", "we:scripts/codex-shims/_guard.sh", "we:scripts/__tests__/codex-direct-task.test.mjs"]
dateOpened: "2026-12-19"
tags: []
---

# Prevention — Add a runCodexDirectExec test with a fake spawn and an existsFn/fixture dir that lacks we:scripts… (from web-everything/web-everything#7875 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/codex-direct-task.mjs:1148` — Add a runCodexDirectExec test with a fake spawn and an existsFn/fixture dir that lacks we:scripts/readiness/heavy-admission.mjs. Assert that the prompt written to stdin contains the absolute tool CLI and matches the argv WE_HEAVY_ADMISSION_CLI value (one source, both outputs). More generally, a review lens: when a new option has a default equal to the old behaviour, require a test at the real call site, not only at the builder.
2. `we:scripts/__tests__/codex-direct-task-sibling-queue.test.mjs` — A PR-body gate that requires the Acceptance and Test plan sections to be inlined (or the prep file to be tracked in the repo) before review is requested.
3. `we:scripts/codex-shims/_guard.sh:25` — Add a deterministic regression test passing an environment CLI value ending in a newline directly, and assert that shell parsing preserves the complete argument exactly.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7875@588ce42d7fb3048de3717123ae1f90faed8d1da9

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
