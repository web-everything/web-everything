---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/spec-tests.mjs", "we:.github/workflows/ci.yml", "we:scripts/ci/__tests__/spec-tests.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a test that goes through REPO_SCAN_TESTS and fails when an entry whose matches() accepts a pa… (from web-everything/web-everything#8215 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/spec-tests.mjs:31` — Add a test that goes through REPO_SCAN_TESTS and fails when an entry whose matches() accepts a path allowed by isStandardsPath is neither in STANDARDS_OWN_SCRIPT_TESTS nor in a short exemption list with a reason. Add we:could-let-somebody-in.test.mjs to the kept list.
2. `we:.github/workflows/ci.yml:159` — In the detect step, capture the classifier's output and fail when it holds tier=standards while STANDARDS_TIER_ARG is not 1 (the same for spec). Add a case to 'standards tier detect interlock' in we:ci-spec-light-tier.test.mjs where the stubbed node prints tier=standards with the flag at 0 and the step must refuse.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8215@1de21467bdb210fc048a5ed74241d95c25723d69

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
