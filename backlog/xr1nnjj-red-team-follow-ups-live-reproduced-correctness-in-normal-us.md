---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/brief/reports-views.ts", "we:src/plateau/types/brief/report-links.ts"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#328 (head 01865fbfe)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#328 (reviewed head `01865fbfe8d1f77897015c5fc7a5fe5f0b9b173e`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/brief/reports-views.ts:69` — (failing-input, degraded) Explicit links disappear when their URL prefixes another URL in the text
   - Scenario: Supply a usable line with text 'Compare https://example.com/run/1234 with the earlier run.' and link 'https://example.com/run/123'. The substring check suppresses the explicit link, leaving only a link to run 1234. Both distinct destinations should remain accessible.
   - Class: live-reproduced (basis: Executed the production parser, link renderer and report view in a Node VM with in-memory UI dependencies; the rendered anchors contained only https://example.com/run/1234.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:src/plateau/types/brief/report-links.ts:59` — (failing-input, degraded) URL detection removes closing parentheses belonging to the address
   - Scenario: Render 'See https://en.wikipedia.org/wiki/Function_(mathematics)'. The generated href is https://en.wikipedia.org/wiki/Function_(mathematics, with the closing parenthesis outside the anchor. The link should retain the balanced parenthesis and target the complete address.
   - Class: live-reproduced (basis: Executed the production linked function in a Node VM and observed the truncated href and separate closing-parenthesis text node.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
3. `we:src/plateau/types/brief/reports-views.ts:257` — (edge-case, degraded) Earlier reports marks the hidden latest report as seen
   - Scenario: Start with reports-seen set to 2027-03-03T12:00:00Z and reports dated March 4 and March 3. Open Earlier reports, then reload and open Latest report. Earlier reports excludes the March 4 report but persists its timestamp as seen, so Latest report shows no New badge despite never having displayed that report. Viewing earlier reports should preserve the unseen status of the excluded latest report.
   - Class: live-reproduced (basis: Executed the production views with in-memory storage and follower dependencies. Earlier reports omitted the newest title while saving its timestamp; after resetting module visit memory, Latest report rendered zero New badges.)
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
