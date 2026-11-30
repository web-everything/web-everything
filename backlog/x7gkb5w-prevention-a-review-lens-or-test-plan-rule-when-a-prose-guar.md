---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/drain-queue-safety.mjs", "we:docs/agent/merge-queue-switch.md", "we:scripts/lib/__tests__/drain-queue-safety.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — A review lens or test-plan rule: when a prose guarantee is written as an N-term conjunction, each… (from web-everything/web-everything#7706 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/drain-queue-safety.mjs:1204` — A review lens or test-plan rule: when a prose guarantee is written as an N-term conjunction, each term needs a fixture where only that term flips. A mutation-testing gate (for example Stryker scoped to the changed lines in we:scripts/lib/drain-queue-safety.mjs) would catch this deterministically.
2. `we:scripts/lib/drain-queue-safety.mjs:1019` — Add a review step or test-plan rule: each veto named in docs prose gets a named mutation-backed test, or a comment saying it is unreachable by construction. Cheapest durable guard: a mutation-coverage check over the drain-queue-safety guard predicates.
3. `we:docs/agent/merge-queue-switch.md:234` — Add the missing negative case and maintain a guarantee-to-named-test mapping checked by a deterministic gate; use mutation testing to verify that removing each veto fails its mapped test.
4. `we:scripts/lib/drain-queue-safety.mjs:1019` — Add the named negative test to the automated suite and verify that removing !overlongLine from the initial infrastructure classification makes it fail.
5. `we:docs/agent/merge-queue-switch.md:237` — Map each documented constraint to a named automated negative case, reusing existing tests where available and parameterizing them with an overlong log.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7706@edfc78234196e5f431dcd987de5695eec8513677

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
