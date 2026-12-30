---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/agents/details.ts", "we:src/plateau/types/backlog/index.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#402 (head 54fb39f8c)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#402 (reviewed head `54fb39f8c13e3d2940738526e1e4bc7802166683`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/agents/details.ts:111` — (failing-input, degraded) The overflow launch row opens the wrong runs when a real kind is named Other.
   - Scenario: At 2027-03-04T15:00:00Z, provide launches started at 14:30Z with kind counts Other=9, Code=8, Design=7, Review=6, Test=5, Docs=4, Research=1, Plan=1. The overflow row displays Other 2, but clicking it selects the first row labelled Other and opens its 9 runs. It should open the 2 Research and Plan launches. The overflow group needs an identity distinct from real kind labels.
   - Class: live-reproduced (basis: A read-only Node probe executed launchGrid and the launchRow selector extracted from the checked-out source, removing TypeScript syntax. The overflow row counted 2 while its selector returned 9 runs, all of kind Other.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:src/plateau/types/backlog/index.ts:31` — (edge-case, degraded) Copying the Backlog Ready view removes its new heading link.
   - Scenario: Open Backlog Ready with at least one ready item, then choose More actions → Copy this view. The initially linked heading becomes plain text, so its count no longer opens the complete startable list. Copying invokes documentView's internal paintContent directly; startCounted restores the link only after mount or an external update. Restore the link after internal document redraws as well.
   - Class: correctness-in-normal-use (basis: The copy action calls keep, then paint and paintContent. That replaces the linked rendering with a fresh unlinked heading. paintContent emits pl-drawn, but startCounted does not listen for it; repository-wide inspection found no Backlog listener that restores the link.)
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
