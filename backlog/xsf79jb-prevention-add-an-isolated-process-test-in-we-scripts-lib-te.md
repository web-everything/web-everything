---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/test-selection.mjs", "we:scripts/readiness/__tests__/test-selection.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add an isolated-process test in we:scripts/lib/__tests__/static-selection-edges.test.mjs named 'l… (from web-everything/web-everything#8410 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/test-selection.mjs:740` — Add an isolated-process test in we:scripts/lib/__tests__/static-selection-edges.test.mjs named 'loads the registry only during measurement', asserting that ordinary imports and unmeasured CLI execution do not load we:repo-scan-tests.mjs, while enabled measurement does.
2. `we:scripts/readiness/test-selection.mjs:741` — In the existing 'measure CLI report evidence' test, add one WHOLE_REPO_TESTS path to the mocked ls-files output and assert that it appears in the recorded shadow.staticTests.
3. `we:scripts/readiness/test-selection.mjs:739` — Add an import-graph test asserting that the static import closure of we:scripts/readiness/test-selection.mjs contains neither we:scripts/lib/repo-scan-tests.mjs nor the typescript package.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8410@57b2b92fdbec881e455556be74d907dee8a4ea18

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
