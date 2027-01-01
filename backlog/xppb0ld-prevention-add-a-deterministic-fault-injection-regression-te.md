---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/review-red-team-on-skip.mjs", "we:scripts/lib/__tests__/review-red-team-on-skip.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic fault-injection regression test at the check/comment boundary, using the prod… (from web-everything/web-everything#8324 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/review-red-team-on-skip.mjs:1711` — Add a deterministic fault-injection regression test at the check/comment boundary, using the production hold implementation and asserting successful recovery.
2. `we:scripts/lib/review-red-team-on-skip.mjs:1469` — Export the default hold as a function that takes a gh runner. Add one test that runs it with the real policy-clear publisher and clearLivePublicationHold over a fake status list. As a general gate: a standards check that lists IO defaults that are null under isUnderTest and requires a named test of the production function.
3. `we:scripts/lib/review-red-team-on-skip.mjs:170` — Refuse when a non-null witness has no headRows array, and add a test case with { ok:false, reason:'review-unfinished' } as the witness. A review lens for guards of the form Boolean(x) && refuse(x) would catch the class.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8324@4334e05af7cdfbe99a14c0e2a24a0fa7e599f90f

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
