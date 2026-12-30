---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/copy-button.fixture.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8228 (head 0d0dbe74c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8228 (reviewed head `0d0dbe74ce6fcd11309dea38414b6f3445378465`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/copy-button.fixture.ts:106` — (failing-input, degraded) Deep-equal observations fail when object keys arrive in a different order.
   - Scenario: For copy-button/part/the-field-goes-when-the-value-attribute-changes, return every expected observation but construct readings[0] as {focused: "field", fields: 1}. The reporter returns passed: false with wrong: ["readings"]. The expected object contains identical properties in the opposite insertion order. Since readings is marked deep-equal, this observation should pass.
   - Class: live-reproduced (basis: Executed the actual vector and reporting function in memory after removing TypeScript annotations. The unchanged observation passed; reversing only the nested object's key order failed. Node's deepStrictEqual confirmed structural equality. This reproduces a reporting-model defect, not a browser implementation failure.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break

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
