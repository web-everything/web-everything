---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/coroner-extract-supervision.test.mjs", "we:scripts/operations/coroner-extract.mjs", "we:scripts/operations/__tests__/coroner-extract.test.mjs"]
dateOpened: "2026-12-15"
tags: []
---

# Prevention — Record the accessed paths in an array and assert on that array after runCoroner returns. As a cla… (from web-everything/web-everything#7866 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/coroner-extract-supervision.test.mjs:194` — Record the accessed paths in an array and assert on that array after runCoroner returns. As a class guard, add a check:standards lint that flags expect() inside mocked or injected io callbacks in tests, and require recorded red results for each mutant the prep lists.
2. `we:scripts/operations/__tests__/coroner-extract-supervision.test.mjs:218` — Call runCoroner(['--supervision','--weekly','--no-save']) directly with no --since. As a class guard, run a per-clause mutation check on compound argument-validation conditions.
3. `we:scripts/operations/coroner-extract.mjs:919` — Add a test that records every io.openSync path in supervision and weekly mode and asserts the set equals the two handoff files. As a class guard, have the prep review require each Spec invariant to map to a named test and mutant.
4. `we:scripts/operations/coroner-extract.mjs` — Add a deterministic regression test asserting zero rework for both source orders of a matching same-minute PID START and dispatch, then reconcile their attempt identities.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7866@9b0c6081792d21f534864c572a07f935f6aa0975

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
