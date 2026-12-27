---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/brief/report-format.mjs", "we:scripts/fui-adherence.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use, coverage-or-style] from plateauapp/plateau-app#371 (head a466c6e9c)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#371 (reviewed head `a466c6e9cb771ca99d9ce5194fb51140fb5be10f`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/brief/report-format.mjs:370` — (edge-case, degraded) Legacy conversion invents a recorded question list and falsely says “Nothing needs you”
   - Scenario: Read {at:"2027-03-04T12:00:00Z",short:true,still:[{kind:"needs",text:"Pick a courier",closed:{how:"Selected"}}],leftOut:{count:0},sources:[]} through an older reader whose short metadata uses entries keyed by ID and lacks asked/lost. readable infers asked=true from the closed entry in still. Rendering then says “Nothing needs you”. The current reader renders the same source as “Needs you — Not known: a list of questions was not found.” Legacy conversion should preserve that uncertainty because a needs-kind entry does not establish that the source contained a question list.
   - Class: live-reproduced (basis: A read-only Node probe executed readReports, readable, shownOf and parts with lightweight rendering helpers. The current record produced the unknown-list message; its legacy-shaped equivalent produced “Nothing needs you”.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:scripts/fui-adherence.mjs:157` — (failing-input, degraded) Named-form lookup incorrectly merges separate radio groups
   - Scenario: Count a div containing &lt;form&gt;&lt;input type="radio" name="choice"&gt;&lt;/form&gt;&lt;input type="radio" name="choice" form=""&gt;. The new lookup matches form="" to the unnamed form because its id property is also empty, returning one radio group. The second input actually has no form owner, so there are two groups. The lookup also excludes root itself: counting &lt;form id="a"&gt;&lt;input type="radio" name="choice"&gt;&lt;input type="radio" name="choice" form="a"&gt;&lt;/form&gt; with that form as root returns two groups instead of one. Resolve the actual form owner so both cases count correctly.
   - Class: correctness-in-normal-use (basis: Both counting results were reproduced by invoking countPage with minimal DOM fixtures. These are valid HTML inputs; the fixtures model absent IDs as empty strings and querySelectorAll as searching descendants, excluding root.)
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
