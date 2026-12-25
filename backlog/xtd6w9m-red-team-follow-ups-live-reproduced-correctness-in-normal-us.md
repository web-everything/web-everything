---
kind: story
size: 2
status: open
scope: ["we:src/plateau/view-docs/totals.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#344 (head 5e1cca57e)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#344 (reviewed head `5e1cca57e840c0019bb076dda2a3f4a350b9a9a5`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/view-docs/totals.ts:80` — (edge-case, degraded) Partial percentages return NaN for valid finite numbers.
   - Scenario: Use standard vector UI-VIEW-NEW-V034 unchanged except replace records.bills with [{total:100/3,a:1,b:1e-320,c:2}]. Its context hides /c; /total is the percentage of /a over parts /a, /b, /c. expand returns {value:NaN,partial:true,parts:{shown:2,of:3}} instead of a partial percentage rounding to 100. Decimal alignment creates enormous BigInt operands; converting both to Number before division produces Infinity/Infinity.
   - Class: live-reproduced (basis: Reproduced through the public expand function using the shipped standard fixture. The original fixture produced its expected percentage, totalsProblems returned no problems, and replacing only the finite numeric record values produced NaN.)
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
