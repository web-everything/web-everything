---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/codex-direct-task.test.mjs"]
dateOpened: "2026-12-10"
tags: []
---

# Prevention — Add the isolated missing-ceiling fixture and a targeted mutation gate requiring removal of each c… (from web-everything/web-everything#7809 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/codex-direct-task.test.mjs:1075` — Add the isolated missing-ceiling fixture and a targeted mutation gate requiring removal of each capability predicate to fail the named rejection test.
2. `we:scripts/__tests__/codex-direct-task.test.mjs:1031` — Add a deterministic fake-clock regression test that exercises remote timeout, cancellation, and local fallback, asserting the total elapsed bound; require it in the test gate.
3. `we:scripts/__tests__/codex-direct-task.test.mjs:1075` — For an all-of capability check, generate the fail-closed rows from the list of required strings: one row per string that contains every other string. A lint or test helper (for example `eachMissingOne(REQUIRED)`) makes each clause guarded by construction.
4. `we:scripts/__tests__/codex-direct-task.test.mjs:1030` — Add a heavy-admission test that calls `main` with `--run-ceiling-ms=N` and a fake `remoteExec` that never settles, then asserts the abort fires at N and the cancel wait honours `WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS`. Add a review lens or lint that flags `fn.toString()).toContain(` used as proof of a behavioural guarantee.
5. `we:scripts/__tests__/codex-direct-task.test.mjs:1026` — When a budget constant's meaning changes, retire or rename tests whose names state the old invariant. A review-lens item is enough; no gate is worth adding for this.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7809@2058c34ac75b7c4d81a05506ca31c415442a6bbd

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
