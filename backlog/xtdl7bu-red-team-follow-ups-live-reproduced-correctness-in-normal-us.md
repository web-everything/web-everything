---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/brief/report-format.mjs", "we:src/plateau/types/brief/reports-views.ts"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#331 (head f8f5d6eac)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#331 (reviewed head `f8f5d6eac101bc9b43a7275ed17aa01b00a1d59b`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/brief/report-format.mjs:115` — (failing-input, degraded) An unusable proof link still qualifies an entry as “Usable now”.
   - Scenario: Read [{"report":{"madeAt":"2027-03-04T00:00:00Z","entries":[{"kind":"usable","text":"Ready to use.","proof":{"kind":"release","uri":"http://example.com/release"}}]}}]. The entry appears in x-usable with linkLeftOut:true and no proof link; x-unproven is empty. Classification checks only for nonempty URI text before link validation rejects HTTP. The entry should appear under “Said, without proof” when its proof cannot be shown.
   - Class: live-reproduced (basis: A direct Node probe against readReports produced the described x-usable and x-unproven records.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:src/plateau/types/brief/reports-views.ts:243` — (edge-case, degraded) Wide-screen earlier reports omit the coverage period and AI attribution.
   - Scenario: Provide a newest report dated 2027-03-05 and an earlier sent report with madeAt 2027-03-04T12:05:00Z, period from 2027-03-03T12:00:00Z to 2027-03-04T12:00:00Z, and writtenByAI:true. Open Earlier reports at a viewport at least 960px wide. The selected report displays only its timestamp, omitting both coverage and “Written by an AI”. The narrow-screen report uses when(report) and preserves both. fillSide should use that same metadata renderer.
   - Class: correctness-in-normal-use (basis: The wide-screen path calls dateClock instead of when(report). An in-memory rendering probe using the actual view and page modules with DOM and service doubles confirmed both metadata fields disappear.)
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
