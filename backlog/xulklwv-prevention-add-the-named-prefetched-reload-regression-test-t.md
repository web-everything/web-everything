---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/detail-panel.fixture.ts", "we:conformance-vectors/detail-panel.coverage.json", "we:conformance-vectors/__tests__/detail-panel.vectors.test.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add the named prefetched-reload regression test to the existing parameterized suite and assert th… (from web-everything/web-everything#8039 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/detail-panel.fixture.ts:308` — Add the named prefetched-reload regression test to the existing parameterized suite and assert that the read-ahead exemption applies only to the contract's designated lifecycle case.
2. `we:conformance-vectors/detail-panel.coverage.json:1` — Require each uncovered behavioral entry to reference a tracked coverage task and a named automated or manual case; enforce those references in the coverage-map validation.
3. `we:conformance-vectors/__tests__/detail-panel.vectors.test.ts:368` — Extend the test 'has each case under every DP rule that the case names' to match RV-n and PP-n against `map.shared`, with an explicit exception for RV-1, and add the five missing cases to the RV-8 entry.
4. `we:conformance-vectors/detail-panel.coverage.json` — Track each untested promise with a named planned test and observable assertion, and add a deterministic gate preventing new untested entries without that mapping; retain explicit device and reader validation requirements.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8039@7d53529aea118f82b62d032305d6173f203a186d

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
