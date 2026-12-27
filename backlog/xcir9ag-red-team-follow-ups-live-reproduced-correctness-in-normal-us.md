---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/brief/report-page.ts"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#367 (head 74c14cfda)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#367 (reviewed head `74c14cfda32b06f3f33c56f9275f4da8c9fb5c66`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/brief/report-page.ts:482` — (failing-input, degraded) Usable lines cannot be found by phrases spanning their lead and text
   - Scenario: Use an earlier report with at='2026-12-26T12:00:00Z', short=true, and usable=[{lead:'Gift cards',text:'can be used at the till',link:'https://example.com/cards'}]. Searching for 'gift cards can be used' removes the report from the results, although it displays that exact phrase. Index the combined lead and text, as already done for watch and coming lines.
   - Class: live-reproduced (basis: A read-only execution of readReports, shownOf, parts and wordsOf rendered 'Gift cards can be used at the till' but returned false for wordsOf(...).includes('gift cards can be used'). The earlier-reports filter uses this exact substring check.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:src/plateau/types/brief/report-page.ts:36` — (edge-case, degraded) Short-form activity can appear beside 'Nothing happened in this period'
   - Scenario: Read a short=true report with at='2026-12-26T12:00:00Z', needs=[], usable=[], period={from:'2026-12-25T12:00:00Z',to:'2026-12-26T12:00:00Z'}, sources=[{name:'Shop',readFrom:'2026-12-25T12:00:00Z',readUntil:'2026-12-26T12:00:00Z'}], leftOut={count:0}, watch=[{lead:'Checkout',text:'fails for island orders'}], fixed=['The opening time is nine, not eight.'], and figures=[{n:'3',label:'changes released'}]. The page displays all three sections plus 'Nothing happened in this period.' Suppress that empty-period claim when the supplemental short-form content contradicts it.
   - Class: live-reproduced (basis: A read-only execution of the actual conversion and rendering functions produced the watch, figures and corrections sections while reportNotes returned 'Nothing happened in this period.' The standard computes shown.nothing from the converted report without considering the supplemental short-form sections.)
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
