---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/main-staleness.mjs", "we:scripts/conveyor/run-scorecard-store.mjs", "we:scripts/lib/__tests__/main-staleness.test.mjs", "we:scripts/conveyor/__tests__/run-scorecard-store.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add the production-default integration test to the automated suite; changing the default from tra… (from web-everything/web-everything#7622 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/main-staleness.mjs:273` — Add the production-default integration test to the automated suite; changing the default from trackedDirty to codeDirty must make that named test fail.
2. `we:scripts/conveyor/run-scorecard-store.mjs:45` — A deterministic closure-shrink audit test: compute reviewSandboxClosure on the checked-out tree, diff it against a committed snapshot, and fail when a file leaves the review path while it is still in the static closure of the review entry files, unless it appears in a reviewed allowlist with a one-line reason.
3. `we:scripts/lib/__tests__/main-staleness.test.mjs` — Add a production-default regression test with a real tracked modification and assert dispatch refusal across checker classifications; include it in the existing test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7622@e14ef344856dba1eb36c339981d9c450fa83acd9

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
