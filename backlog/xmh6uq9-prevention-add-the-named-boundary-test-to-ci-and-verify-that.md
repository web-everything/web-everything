---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/review-set-label.mjs", "we:scripts/__tests__/review-set-label.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add the named boundary test to CI and verify that reverting the patch-read buffer to its default… (from web-everything/web-everything#8057 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/review-set-label.mjs:284` — Add the named boundary test to CI and verify that reverting the patch-read buffer to its default makes it fail.
2. `we:scripts/review-set-label.mjs:280` — Add the named mismatched-head regression test to CI and verify that disabling the evidence-head check makes it fail.
3. `we:scripts/review-set-label.mjs:1683` — Add an arrivals row 'review:changes beside a new review:held-mechanical'. For the class, build the rows from the same exported list of self-sufficient hold labels that the filter uses, so a label without a case fails the test.
4. `we:scripts/review-set-label.mjs:284` — Add a test whose injected exec asserts the maxBuffer passed to the patch read, or one with a removed test file larger than the default buffer. Export one shared buffer constant from the gate so the two readers cannot drift apart.
5. `we:scripts/review-set-label.mjs:284` — Add the named test to the existing hold test file and CI, using a patch exceeding the default subprocess buffer and asserting complete bytes returned plus successful hold detection.
6. `we:scripts/review-set-label.mjs:281` — Add a deterministic regression test using a valid diff larger than the default subprocess buffer, with the decisive test removal at its tail; assert that the complete diff reaches the scan and the hold is detected.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8057@00865d9de4cc987478fcfb36eb3f599df35b2b8d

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
