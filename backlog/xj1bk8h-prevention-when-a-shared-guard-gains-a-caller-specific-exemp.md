---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/drain-mq-failure-recovery-io.mjs", "we:scripts/lib/drain-queue-safety.mjs", "we:scripts/lib/__tests__/drain-mq-failure-recovery-io.test.mjs", "we:scripts/lib/__tests__/drain-queue-safety.test.mjs"]
dateOpened: "2026-12-02"
tags: []
---

# Prevention — When a shared guard gains a caller-specific exemption, add a paired negative test on the non-exem… (from web-everything/web-everything#7774 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/drain-mq-failure-recovery-io.mjs:144` — When a shared guard gains a caller-specific exemption, add a paired negative test on the non-exempt caller. As a review lens: every widened predicate needs a 'still refuses for X' test. This cannot be enforced by a script.
2. `we:scripts/lib/drain-queue-safety.mjs:385` — Add a mutation-testing gate (e.g. Stryker scoped to changed lines in scripts/lib) or a check:standards rule requiring every new `skip(...)`/fail-closed return to have a matching log-string assertion in a test.
3. `we:scripts/lib/drain-mq-failure-recovery-io.mjs:143` — Add a mergeState case (e.g. BLOCKED from readPr after claim) to the existing 'exit revalidates live PR eligibility' table. More generally, use a review lens that mutation-probes every fail-closed guard added in a diff.
4. `we:scripts/lib/drain-queue-safety.mjs:385` — Add a one-line test: refreshAfterDecline({ phase: 'bogus' }) makes no PUT and no claim. A lint or review rule could require every early return that logs 'operator inspection required' to have a named test.
5. `we:scripts/lib/drain-queue-safety.mjs:815` — Add a deterministic capacity-boundary test to the existing test file and run it in CI, asserting that refused submissions do not increase retained tracking state.
6. `we:scripts/lib/drain-queue-safety.mjs:1518` — Add a deterministic regression test that starts a rerun during evidence collection and during route-slot claiming, asserting no update-branch PUT; refresh rerun evidence before authorizing the write.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7774@6e36167aaaeb19920ff558be13e83962a6d2bb38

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
