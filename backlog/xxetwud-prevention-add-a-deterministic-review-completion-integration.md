---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/reviews-owed.mjs", "we:scripts/operations/review-pr-io.mjs", "we:scripts/merge-ai-prs.mjs", "we:scripts/lib/secret-scrub.mjs", "we:scripts/check-standards.mjs", "we:scripts/lib/merge-gate-ci.mjs", "we:scripts/conveyor/__tests__/reviews-owed.test.mjs", "we:scripts/operations/__tests__/review-pr-io.test.mjs", "we:scripts/__tests__/merge-ai-prs.test.mjs", "we:scripts/lib/__tests__/secret-scrub.test.mjs", "we:scripts/__tests__/check-standards.test.mjs", "we:scripts/lib/__tests__/merge-gate-ci.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic review-completion integration test asserting label removal and exclusion from… (from web-everything/web-everything#8301 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/reviews-owed.mjs:5` — Add a deterministic review-completion integration test asserting label removal and exclusion from the owed-review report.
2. `we:scripts/operations/review-pr-io.mjs:2155` — Add a deterministic operation-runner test with a failing label provider, asserting no verdict publication followed by successful retry.
3. `we:scripts/merge-ai-prs.mjs:8078` — Extend the drain integration tests with failures on each half and assert zero merge or enqueue effects for both.
4. `we:scripts/lib/secret-scrub.mjs:458` — Compare the whole PEM block (header up to END, or a bounded range when END is missing), and add a table test that, for every name in CREDENTIAL_SHAPES, swaps the secret part while the base holds another value of the same shape and expects a hit.
5. `we:scripts/check-standards.mjs:1627` — Run `introducedCredentials` over the views of `decodePrivacyContent` for both head and base, and run one shared encoding fixture (UTF-8, UTF-16LE, UTF-16BE, gzip) through the gate test for both scans.
6. `we:scripts/lib/merge-gate-ci.mjs:241` — Make one helper for 'this run is the last before a merge', use it in both places, and test it over every strategy and event.
7. `we:scripts/lib/secret-scrub.mjs:124` — A standards rule that compares the pattern sources in SECRET_PATTERNS with those in secret_scrub.rs as text and fails when they differ.
8. `we:scripts/merge-ai-prs.mjs:8080` — Add a couple case to we:merge-ai-prs-owed-review.test.mjs: the carrier's label cannot be written, and neither half is queued.
9. `we:scripts/merge-ai-prs.mjs:6917` — Move the facts into one exported function in we:change-kind.mjs that takes the list reader, and test it with a reader that returns an error.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8301@5014d45868a81846b454cdfde67b877b59bd6dad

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
