---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/holds/model.ts"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#426 (head 827ef64ae)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#426 (reviewed head `827ef64aef25bb265764eb735fe4ba799f2b6a50`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/holds/model.ts:115` — (failing-input, degraded) Distinct held pull requests collapse into one when their shared title ends in an issue reference
   - Scenario: Provide two label-sourced holds with source 'labels web-shop', distinct IDs 'web-shop#10' and 'web-shop#20', links 'https://github.com/org/web-shop/pull/10' and 'https://github.com/org/web-shop/pull/20', and the same change title 'Fix #42'. Both pass recordsOf, but thingOf returns 'Fix #42' for both because the title matches /#\d+$/. Consequently heldCounted reports '1 change' instead of '2 changes'. Label-sourced holds should retain identity from their repository and pull-request number even when their title ends in an issue reference.
   - Class: live-reproduced (basis: A read-only Node probe passed these inputs through recordsOf and evaluated the checked-out thingOf and heldCounted implementations with TypeScript annotations removed. The observed result was {words:'1 change',n:1} for two distinct pull requests.)
   - Also class: correctness-in-normal-use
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
