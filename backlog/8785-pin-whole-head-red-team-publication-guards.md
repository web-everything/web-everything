---
bornAs: x8264rt
kind: story
size: 3
status: open
dateOpened: "2026-12-31"
scope: ["we:scripts/lib/review-red-team-policy.mjs", "we:scripts/lib/red-team-withheld-publish.mjs", "we:scripts/operations/review-extra-seats.mjs", "we:scripts/operations/__tests__/review-red-team-whole-form.test.mjs", "we:scripts/operations/__tests__/review-extra-seats.test.mjs"]
tags: [prevention, testing]
crossRef: { url: "https://github.com/web-everything/web-everything/pull/8264", label: "PR 8264 advisory prevention" }
---

# Pin whole-head red-team publication guards with mutation checks

The 2026-12-31 advisory on PR #8264 requested five prevention measures. The repair adds deterministic regression coverage and preserves release keys; this card tracks the remaining targeted mutation verification. It does not record a review verdict or discharge the required human review.

## Prevention coverage delivered in the repair

1. Reject unreadable older findings before normalization, including zero and absent miss counts. Parameterized publisher tests assert no comment and a persistent hold.
2. Persist only the released break keys on ruled rows. The history test with breaks A and B, a ruling on B, and a clean row retains A. Both ruled-rerun security checks include orphan miss rows, with admission and publication-lock tests.
3. Exercise differing stored impact across bare `ran`, withheld object, and error object results.
4. Assert that a lone stored break preserves the unused retry and returns the recovery guard's own refusal reason.
5. Inject an empty head-row reader into the already-posted empty-evidence test and require `skipped` alongside an unreadable seal.

## Acceptance

- [A1] Use the repository's authorized isolated mutation/revert-red workflow to verify that the named tests fail when the full-field publisher comparison is removed, when the fresh guard uses seat rows only, and when the empty-list seal exception is restored. Do not weaken guards in the delivery checkout.
- [A2] Record each mutant, discriminating test name and command result. An unavailable sandbox capability is an unrun check, never a pass.
- [A3] Run `npm run test:unit -- <files>` after restoration and require green. The files are `we:scripts/operations/__tests__/review-red-team-whole-form.test.mjs` and `we:scripts/operations/__tests__/review-extra-seats.test.mjs` (pass their repository-relative paths from the WE checkout).

## Non-goals

- [N1] No change to operator authority, human review labels, publishing permissions, or retry limits.

## Edge cases this change must handle

1. **Untrusted text** — malformed findings and release keys retain the hold; no shell interpolation of finding text.
2. **Truncated reads** — unreadable store evidence holds publication; tests inject deterministic reads.
3. **Shared state files** — use isolated test state; recheck newly arrived orphan misses inside the publication lock.
4. **Fail closed** — missing release provenance cannot erase earlier evidence.
5. **Identity scoping** — only the same repository, PR and head participate.
6. **State over time** — releases cover matching earlier breaks; later breaks remain held. Refusals preserve the retry.
7. **Who wrote it** — existing operator-release proof stays required; mutation verification grants no authority.
