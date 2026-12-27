---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/brief/views.ts"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#372 (head d99343c80)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#372 (reviewed head `d99343c8006d1d05d96b57dc27d38b7bc4947555`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/brief/views.ts:105` — (edge-case, degraded) Sharing brief-derived decisions removes their freshness warning
   - Scenario: Configure brief.list with a three-day-old list containing an open decision, without a separate decisions source. needsList includes the brief's decision, but produces no asOf because it derives freshness only from from.decisions. Once watch publishes this shared list, decisionListAge suppresses the available x-decisionsAsOf timestamp. The decision remains displayed without any list-age warning. Preserve freshness information when the shared list contains brief-derived decisions.
   - Class: live-reproduced (basis: A read-only probe executed the actual needsYou.draw and publishNeeds functions with presentation dependencies stubbed. Publishing the same decision without asOf removed the previously displayed three-day warning. Source tracing confirms needsList can produce this state from brief records.)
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
