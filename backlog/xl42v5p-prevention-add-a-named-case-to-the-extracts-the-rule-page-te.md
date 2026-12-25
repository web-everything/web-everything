---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/detail-panel.vectors.test.ts", "we:conformance-vectors/detail-panel.coverage.json"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a named case to the 'extracts the rule page text' group that passes a script, an onerror hand… (from web-everything/web-everything#8039 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/detail-panel.vectors.test.ts:308` — Add a named case to the 'extracts the rule page text' group that passes a script, an onerror handler and a registered custom element through `plain()` and asserts that none of them runs. Otherwise reduce the comment to 'the extracted text is only used in comparisons'.
2. `we:conformance-vectors/detail-panel.coverage.json:403` — Extend the test 'has each case under every DP rule that the case names' to match RV-n and PP-n against `map.shared`, with an explicit exception for RV-1, and add the five missing cases to the RV-8 entry.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8039@ba9a29c7cc19e3eeec2d99333072fef85d39b85f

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
