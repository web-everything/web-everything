---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/rebase-verdict-carry.mjs", "we:scripts/operations/review-job.mjs", "we:scripts/operations/__tests__/review-job-rebase-carry.test.mjs", "we:scripts/lib/__tests__/rebase-verdict-carry.test.mjs", "we:scripts/operations/__tests__/review-job.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Add a changed-lines mutation gate (e.g. a Stryker run scoped to the diff's guard expressions in s… (from web-everything/web-everything#7696 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/rebase-verdict-carry.mjs:106` — Add a changed-lines mutation gate (e.g. a Stryker run scoped to the diff's guard expressions in scripts/lib and scripts/operations) that fails when a guard conjunct named in prose survives deletion. Short of that, add F3 negative cases that pass a body breaking each conjunct on its own: a body carrying a later-verdict line, a body with the carried marker's fromSha changed, and a body with a finding-shaped advisory.
2. `we:scripts/lib/rebase-verdict-carry.mjs:90` — Have F2 assert the specific refusal `reason` string per case (e.g. 'source is not a completed zero-finding review' vs 'source result is not the original direct advisory') instead of `expect.any(String)`. Add a fixture with `completedReview: true` and `policyClear: true` so the policyClear conjunct is the only thing refusing it. A changed-lines mutation gate would catch this whole class.
3. `we:scripts/lib/rebase-verdict-carry.mjs:81` — Add an F2 negative: an untrusted `reviewed-sha` for another head after i0 must not refuse, and must not move the prefix. More generally, add a review-lens or check:standards rule: every `isTrustedMarkerAuthor` call in a carry decision needs a fixture with an untrusted author.
4. `we:scripts/operations/review-job.mjs:1345` — Add a J6 case 'source body edited' that changes changed[1].body to a different valid zero-finding advisory. Add a review lens: each item in a documented boundary re-check list needs its own J6 case.
5. `we:scripts/operations/__tests__/review-job-rebase-carry.test.mjs` — Add a regression test that revokes clearance after carrying and asserts the result remains publishable and does not dispatch another review.
6. `we:scripts/operations/__tests__/review-job-rebase-carry.test.mjs` — Add an exact posted-body assertion constructed from the carry marker, fixed explanatory line and source advisory with only its head marker replaced.
7. `we:scripts/operations/__tests__/review-job-rebase-carry.test.mjs` — Add the revocation regression test to the required test suite, checking result publishability and acceptance enforcement independently.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7696@bced4818c2f0142480deadc3912ca374d987e597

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
