---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/detail-panel.vectors.ts", "we:conformance-vectors/detail-panel-harness-contract.md", "we:conformance-vectors/__tests__/detail-panel.vectors.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add a non-default initial focus target and a focus-clearing faulty sample to the contract's requi… (from web-everything/web-everything#7986 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/detail-panel.vectors.ts:306` — Add a non-default initial focus target and a focus-clearing faulty sample to the contract's required sample checks, so resetting focus deterministically fails the named case.
2. `we:conformance-vectors/detail-panel.vectors.ts:341` — The obligation-to-case inventory and check:standards rule planned in backlog card 8758, with 'only http or https' as its own RV-6 clause that needs a deny-list faulty sample. The card is filed but not implemented.
3. `we:conformance-vectors/detail-panel.vectors.ts:351` — The clause inventory of backlog card 8758, with 'no user name' and 'no password' as separate RV-6 entries, each with its own faulty sample. The card is filed but not implemented.
4. `we:conformance-vectors/detail-panel.vectors.ts:333` — The clause inventory of backlog card 8758, with the RV-6 no-fetch clause mapped to both a drawn and a refused address. The card is filed but not implemented.
5. `we:conformance-vectors/detail-panel-harness-contract.md:199` — Add a faulty sample that shifts the noted line while keeping it visible, and require the named widen/narrow position cases to reject it using an assertion on the line’s position within the scrolling viewport.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7986@b831718c80c1b7d94490f773be4b10df5b7de65d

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
