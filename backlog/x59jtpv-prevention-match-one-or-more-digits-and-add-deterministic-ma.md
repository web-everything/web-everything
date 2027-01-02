---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_data/__tests__/block-summary-text.test.ts", "we:custom-elements.json", "we:src/_data/blocks/rich-text-editor.json", "we:src/_data/blocks/lifecycle.json"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Match one or more digits and add deterministic matcher cases covering single-digit and multi-digi… (from web-everything/web-everything#8361 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_data/__tests__/block-summary-text.test.ts:36` — Match one or more digits and add deterministic matcher cases covering single-digit and multi-digit card references.
2. `we:custom-elements.json:1445` — Add a table-driven metadata contract test covering the seven types and twelve defaults, including numeric serialization, and map omitted-attribute defaults to named runtime assertions.
3. `we:src/_data/blocks/rich-text-editor.json:6` — A check:standards rule that flags absolute words (everything, always, never, every way) next to a safety word (cleaned, sanitized, trusted) in a block summary unless the block names the test or rule that holds it. For the older gap: a frontierui conformance test that drops HTML and sends HTML through format() and expects it cleaned.
4. `we:custom-elements.json:12696` — A check:standards gate that builds the manifest in memory from src/_data/blocks and fails when it differs from the committed we:custom-elements.json.
5. `we:src/_data/blocks/lifecycle.json:6` — A structured field on a block for safety limits (for example securityNotes), copied into the manifest by gen-cem, with a check:standards rule that a block exporting a provider that delegates authorization must fill it.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8361@7a4c0b2d2c58f23e72d9d4833559793534d817f7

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
