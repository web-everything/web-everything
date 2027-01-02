---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/red-team-carry-io.mjs", "we:scripts/operations/review-job.mjs", "we:scripts/lib/__tests__/drain-red-team-evidence.test.mjs", "we:scripts/lib/__tests__/red-team-carry-io.test.mjs", "we:scripts/operations/__tests__/review-job.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add the named regression test and a targeted mutation check that removes the rejection filter fro… (from web-everything/web-everything#8404 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/red-team-carry-io.mjs:24` — Add the named regression test and a targeted mutation check that removes the rejection filter from numberingStep and requires the test to fail.
2. `we:scripts/operations/review-job.mjs:582` — Add a case to the production carry adapter test where the reviews endpoint returns a CHANGES_REQUESTED row and assert that the carry is refused with no label, comment or check written. As a class guard: a check that each injected guard reader wired in we:scripts/operations/review-job.mjs has a refusing case through createReviewJobIo.
3. `we:scripts/lib/red-team-carry-io.mjs:71` — Add the row 'a comment review between the acceptance and a plain re-stamp of the head' to the formal-review it.each. As a class guard: a mutation run over changed guard lines that reports survivors.
4. `we:scripts/lib/red-team-carry-io.mjs:63` — Add a thread whose chain is valid in itself but starts at a head other than `from`, which only this line refuses. The same mutation run over changed guard lines would report it.
5. `we:scripts/lib/red-team-carry-io.mjs:71` — Time the hold from the newest comment naming `from` that is not a re-stamp, or count every formal review when the anchor is a plain re-stamp. Add a test with a plain re-stamp as anchor and an earlier COMMENTED review.
6. `we:scripts/lib/__tests__/drain-red-team-evidence.test.mjs:205` — Let a tool run the changed tests against the merge base and write the list of red tests into the PR text, instead of a hand-written sentence.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8404@eebc7d9d2c22ac521372cf1c04f877aeb07ecf01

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
