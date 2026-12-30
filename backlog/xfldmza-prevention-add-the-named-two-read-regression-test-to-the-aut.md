---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/review-loop-cli.mjs", "we:scripts/lib/card-dedupe.mjs", "we:scripts/operations/__tests__/review-loop-cli.test.mjs", "we:scripts/lib/__tests__/card-dedupe.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add the named two-read regression test to the automated suite, with different mocked acceptance s… (from web-everything/web-everything#8202 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/review-loop-cli.mjs:985` — Add the named two-read regression test to the automated suite, with different mocked acceptance states and assertions on both returned values and query count.
2. `we:scripts/operations/review-loop-cli.mjs:655` — Require live.headRefOid to equal the record's head for the label branch too (or prove a carry-forward), and add table cases to we:follow-up-outbox.test.mjs with the accepted label on and a different live head, OPEN and MERGED.
3. `we:scripts/operations/review-loop-cli.mjs:1218` — Add a loop test that leaves readAcceptancePr at its default, injects readResumePr as a spy, and asserts that the recovery calls it with { acceptState: true, refreshHead: true } and files the owed card.
4. `we:scripts/operations/review-loop-cli.mjs:1973` — Move the store construction into a small exported function that takes argv and env, and test that --pr and --repo reach withReadSink so that a matching run is sunk.
5. `we:scripts/lib/card-dedupe.mjs:295` — Add a deterministic test retaining two findings in reversed order and asserting both the opening IDs and finding lines follow that order.
6. `we:scripts/operations/review-loop-cli.mjs:986` — Add a deterministic test making two acceptance reads for the same request with changed mocked labels, asserting two live queries and the updated result.
7. `we:scripts/operations/review-loop-cli.mjs:982` — Add the repeated-read regression test to the normal test gate.
8. `we:scripts/lib/card-dedupe.mjs:295` — Add the reordered-items regression test to the normal test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8202@115c3abef1a478e291b97a1f31590d85e4bf9e8d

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
