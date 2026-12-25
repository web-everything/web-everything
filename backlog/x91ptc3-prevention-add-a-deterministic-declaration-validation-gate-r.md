---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/detail-panel.vectors.ts", "we:conformance-vectors/__tests__/detail-panel.fixture.ts", "we:conformance-vectors/__tests__/detail-panel.vectors.test.ts", "we:conformance-vectors/detail-panel-harness-contract.md", "we:conformance-vectors/__tests__/detail-panel.vectors.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic declaration-validation gate requiring finite thresholds with pane drawer 1, b… (from web-everything/web-everything#8008 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/detail-panel.vectors.ts:514` — Add a deterministic declaration-validation gate requiring finite thresholds with pane > drawer > 1, backed by named tests for invalid declarations.
2. `we:conformance-vectors/__tests__/detail-panel.fixture.ts:760` — Add a deterministic test in we:conformance-vectors/__tests__/detail-panel.vectors.test.ts: for each `noElementFromText` case, every expected tag must be the only missing entry under at least one sample. That means splitting `markupBeside` into one sample each for trail, state and content.
3. `we:conformance-vectors/__tests__/detail-panel.vectors.test.ts:140` — Add a test that every key of `earlierSamples` appears either as a line of the first table or in the 'instead' column of 'Where a right part may differ'.
4. `we:conformance-vectors/detail-panel-harness-contract.md:70` — Add deterministic validation of declared default-width constraints and a named boundary test covering drawer thresholds at and below one CSS pixel.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8008@8efff0bdff0d455874fe4f30c1dce6b80ebd9333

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
