---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/brief/report-page.ts", "we:scripts/fui-adherence.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#368 (head b9ec409e4)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#368 (reviewed head `b9ec409e401b150d2d2f19b65f3d9c2321a263c6`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/brief/report-page.ts:39` — (edge-case, degraded) A missing questions list still produces “Nothing happened in this period.”
   - Scenario: Read a short report with at='2027-03-04T12:00:00Z', usable=[], watch=[], coming=[], fixed=[], figures=[], period={from:'2027-03-04T00:00:00Z',to:'2027-03-04T11:00:00Z'}, sources=[{name:'the till',readUntil:'2027-03-04T11:00:00Z'}], leftOut={count:0}, and no needs member. Rendering produces both “Not known: a list of questions was not found.” and “Nothing happened in this period.” The empty-period claim should be suppressed when the questions list is unknown.
   - Class: live-reproduced (basis: Executed readReports, shownOf, parts and reportNotes through Node with a minimal DOM fixture. Observed both contradictory messages; shownOf leaves nothing=true despite short.asked=false.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:scripts/fui-adherence.mjs:168` — (failing-input, degraded) Hidden content inside Frontier UI slots is counted.
   - Scenario: Call countPage on a root containing &lt;article class="fui-card"&gt;&lt;div class="fui-card__body" hidden&gt;&lt;button&gt;Hidden&lt;/button&gt;&lt;/div&gt;&lt;/article&gt;. It reports one used card and one own button. The hidden button should contribute nothing. A hidden wrapper around the slot produces the same error because theirs traverses hidden ancestors and passes hidden slots directly to ours.
   - Class: live-reproduced (basis: Executed countPage against DOM-shaped fixtures for both hidden-slot arrangements. Both returned own button=1; an equivalent plain hidden wrapper correctly returned no button.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
3. `we:scripts/fui-adherence.mjs:156` — (failing-input, degraded) Radio groups in separate forms are merged by name.
   - Scenario: Call countPage on two sibling form elements, each containing two input elements with type='radio' and name='choice'. It reports one own radio-group. These are two independent HTML radio groups because they have different form owners, so the expected count is two.
   - Class: live-reproduced (basis: Executed countPage against a DOM-shaped fixture containing the two forms and four inputs. The page-wide radios Set suppresses the second form’s group solely because its name was already seen.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
4. `we:scripts/fui-adherence.mjs:194` — (failing-input, degraded) Visible pages without text are classified as undrawn.
   - Scenario: Supply measure with an entry whose draw returns a root containing only &lt;input type="text" aria-label="Search"&gt;. countPage recognizes one own input-family, but measure returns pages=[] and notDrawn with why='drew nothing' because textContent is empty. The visible input should be measured rather than excluded.
   - Class: live-reproduced (basis: Executed countPage and measure against the same DOM-shaped input fixture. countPage returned input-family=1 while measure rejected it as undrawn.)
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
