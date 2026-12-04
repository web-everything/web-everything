---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/main-ci-red-io.mjs", "we:scripts/conveyor/__tests__/main-ci-red-io.test.mjs"]
dateOpened: "2026-12-04"
tags: []
---

# Prevention — Add one test that calls probeAndOwnMainCi without a clock (with a stubbed performance.now advanci… (from web-everything/web-everything#7780 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/main-ci-red-io.mjs:106` — Add one test that calls probeAndOwnMainCi without a clock (with a stubbed performance.now advancing between reads) and asserts a measured, non-constant elapsedMs. More broadly, add a review lens or lint that flags injectable seams whose default no test exercises.
2. `we:scripts/conveyor/main-ci-red-io.mjs:329` — Use a test pattern that runs every writer under dryRun with a throwing clock (vi.fn that throws) and asserts it was never called. Same table for rerun, combine and owner.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7780@d964d03c6d209ec292ecbc32799ffd58c8d4e69b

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
