---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/detail-panel.vectors.test.ts", "we:conformance-vectors/picture-pair-harness-contract.md", "we:conformance-vectors/detail-panel-harness-contract.md", "we:conformance-vectors/detail-panel.vectors.ts", "we:conformance-vectors/__tests__/detail-panel.vectors.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a required parameterized regression test using -1 and 0.5 with otherwise valid evidence and o… (from web-everything/web-everything#8085 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/detail-panel.vectors.test.ts:229` — Add a required parameterized regression test using -1 and 0.5 with otherwise valid evidence and observations, asserting readsBehind is wrong, passed is false, and notGraded is false.
2. `we:conformance-vectors/picture-pair-harness-contract.md:85` — Add a required browser regression case with an unavailable closed root, asserting an explicit inspection-unavailable result and a nonpassing case.
3. `we:conformance-vectors/detail-panel-harness-contract.md:73` — Add a named test whose proof steps choose an earlier row while a later one is shown, and assert that `behindSeen` is null. Or pass the chosen rows to `judgeDetailPanel` and let it refuse such a proof with `readsBehind` in `wrong`.
4. `we:conformance-vectors/detail-panel.vectors.ts:78` — Add rows for -1 and 0.5, the latter with a proof of distance 1, to the test 'a number that was not seen fails the three far cases'. A mutation run over the judge function would catch the whole class.
5. `we:conformance-vectors/picture-pair-harness-contract.md:85` — Add a reference last-look helper that returns 'cannot see into' when `attachShadow` was called with mode closed and no root was kept, with a named test that this result is not a pass.
6. `we:conformance-vectors/picture-pair-harness-contract.md:85` — Add a deterministic negative-path regression test that withholds the retained root and asserts an explicit incomplete-observation result and passed=false.
7. `we:conformance-vectors/picture-pair-harness-contract.md:85` — Add the named negative-path test to the automated interaction suite, with assertions on both the diagnostic and grading outcome.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8085@12c77554c000bf41d5d560bdbe500c85f2aeb0ea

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
