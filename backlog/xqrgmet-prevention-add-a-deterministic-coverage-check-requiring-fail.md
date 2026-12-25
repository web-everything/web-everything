---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/detail-panel.vectors.ts", "we:conformance-vectors/__tests__/detail-panel.vectors.test.ts", "we:conformance-vectors/detail-panel-harness-contract.md", "we:conformance-vectors/__tests__/detail-panel.vectors.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic coverage check requiring failure-layout vectors to assert the failed state an… (from web-everything/web-everything#7999 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/detail-panel.vectors.ts:526` — Add a deterministic coverage check requiring failure-layout vectors to assert the failed state and include a stuck-loading faulty sample.
2. `we:conformance-vectors/detail-panel.vectors.ts:498` — Have the driver declare the part's own default widths, and add omitted-property cases that read `form` on both sides of them. For the class, the obligation-to-case inventory gate planned in card #8758 should list omitted, invalid and valid as separate obligations. That gate is not built yet.
3. `we:conformance-vectors/__tests__/detail-panel.vectors.test.ts:123` — Add a `Keys it breaks` column to the first table and run it through the same two checks as the later tables: each line breaks its keys, and every key of every case is broken by some line. This is a deterministic test in the same file.
4. `we:conformance-vectors/detail-panel-harness-contract.md:197` — Add a `noTouch` kind to the fixture and a row in the test's `kinds` table that expects exactly the three swipe cases to be not run. For the class, a test could require that each declaration in the contract that makes a case not run has a kind in that table.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7999@4b4d03b3be9029680899bae5ffedb4ca10559bc7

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
