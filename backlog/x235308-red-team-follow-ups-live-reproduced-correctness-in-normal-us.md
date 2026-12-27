---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/brief/report-page.ts"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#367 (head 0d5a99328)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#367 (reviewed head `0d5a99328a6748f32a9faac649a8975f1616cfc1`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/brief/report-page.ts:44` — (edge-case, degraded) Short-form promotion labels an entry usable even when its displayed link is rejected.
   - Scenario: Read a report with at="2027-03-04T12:00:00Z", short=true, needs=[], usable=[], and still=[{kind:"usable",text:"Cards work",link:"https://example.com/cards",proof:{kind:"page",uri:"http://example.com/cards"}}]. linkProves promotes the entry using its HTTPS link, but linkOf selects the HTTP proof URL and returns "left-out". The page therefore labels it "Usable now" while showing no usable link. It should display the validated HTTPS link or retain "Said, without proof".
   - Class: live-reproduced (basis: Executed the current shownOf, linkOf, and clickable function bodies with readReports. With short=true, the observed part was "usable" and displayedLink was "left-out"; with short=false, the part remained "without-proof".)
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
