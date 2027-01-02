---
kind: story
size: 2
status: open
scope: ["we:src/_data/__tests__/block-examples.test.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8366 (head f79f150bf)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8366 (reviewed head `f79f150bffbd3b6a665f7c170bdb2768331bfc7f`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_data/__tests__/block-examples.test.ts:17` — (failing-input, degraded) Valid part tags declared as strings are rejected by the example validator
   - Scenario: Change the existing menu/order-actions example's view.part from "menu" to its declared tag "we-menu". The validator reports "unknown part: we-menu" and rejects the example, although both names identify the same component. The tags helper handles array declarations but ignores string tagName declarations. It should accept both forms; we-meter and we-record-chart are also affected.
   - Class: live-reproduced (basis: Read-only execution of the committed tags and namesOf helpers, with TypeScript annotations removed, returned null for we-menu, we-meter and we-record-chart while resolving their block IDs. Their specs explicitly declare those string tags; faults converts the null result into an unknown-part failure.)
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
