---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/review-red-team-on-skip.test.mjs"]
dateOpened: "2026-12-02"
tags: []
---

# Prevention — Build status fixtures with the real writer (writeRedTeamStatus) or a shared helper that always in… (from web-everything/web-everything#7760 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/review-red-team-on-skip.test.mjs:129` — Build status fixtures with the real writer (writeRedTeamStatus) or a shared helper that always includes the saved `loopPayload`. Add a positive test with an unflagged `loopPayload` present, e.g. 'unflagged loopPayload present still dispatches'. Optionally, add a check:standards lint that flags hand-built red-team status fixtures missing `loopPayload`.
2. `we:scripts/lib/__tests__/review-red-team-on-skip.test.mjs:221` — Add a parameterized regression covering both absent and explicitly null flags, with assertions that the qualifying stale witness dispatches.
3. `we:scripts/lib/__tests__/review-red-team-on-skip.test.mjs:219` — Add a parameterized positive regression test for absent and explicit-null flags, asserting predicate acceptance and planner dispatch, to the automated test suite.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7760@8f912bdf9a6e3bcb0556514f4694f4c7a46586c8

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
