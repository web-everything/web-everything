---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/services/moves.ts", "we:src/plateau/types/alerts/sheets/details.ts", "we:src/plateau/types/sessions/views.ts", "we:src/plateau/types/services/details.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#403 (head 6e95bcdac)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#403 (reviewed head `6e95bcdac87e3699124a66d99b868e97e511e966`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/services/moves.ts:15` — (failing-input, degraded) Freshly read silent services are incorrectly discarded as stale.
   - Scenario: At 2027-03-10T12:00Z, freshly read an Indexer log containing successful ticks at 08:50, 08:55 and 09:00, with no intentional stop. The adapter returns health 'silent' and asOf 09:00 because asOf tracks the latest activity. serviceMoves rejects it as older than one hour and says 'Nothing here asks for you.' It should ask the reader to check the silent service; old activity does not mean the reading is old.
   - Class: live-reproduced (basis: A read-only Node probe ran the real services adapter against an in-memory log and evaluated serviceMoves with formatting/link helpers stubbed. It returned the no-action sentence; changing only asOf to the read time produced the expected silent-service request.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:src/plateau/types/alerts/sheets/details.ts:86` — (failing-input, degraded) Distinct alert kinds with the same display name open a combined list.
   - Scenario: Supply two alerts confirmed in the current hour: alpha-wake with count 2 and beta-wake with count 3. byKind creates separate panels, both named 'Messages from jobs', showing totals 2 and 3. Both links pass that display name, and the detail filter selects both kinds. Each panel therefore opens both alerts instead of only the alert behind its own total. The link must preserve the kind identity.
   - Class: correctness-in-normal-use (basis: The existing groupOfKind rule maps every kind ending in '-wake' to the same display name. An in-memory probe confirmed two separate panels with identical link selectors and a combined result.)
   - Claude's re-check: demonstrated break
3. `we:src/plateau/types/sessions/views.ts:291` — (edge-case, degraded) Big-turn session links can point to a different session with the same name.
   - Scenario: Supply session 'first' named 'Fix tests' with no measured turns, followed by session 'second' also named 'Fix tests' with one turn growing by 1,000 tokens. The chart contains only second's turn, but 'Sessions in the chart' links to first because records.find resolves the shared name to the first record. It should link to second and retain every distinct session represented in the chart.
   - Class: correctness-in-normal-use (basis: Session names are display text, including titles truncated by the adapter, and are not required to be unique. Evaluating the changed chart-selection block with this input selected session 'first'.)
   - Claude's re-check: demonstrated break
4. `we:src/plateau/types/services/details.ts:169` — (edge-case, degraded) Repeated-line details change identity when repetition counts reorder.
   - Scenario: Open a service's 'Waiting on disk' repeated line when it has count 40 and 'Connection refused' has count 30. Its address identifies repeat 0. After a normal refresh raises 'Connection refused' to 50, the same address resolves to 'Connection refused', silently replacing the open detail with another complaint. The open detail should continue identifying 'Waiting on disk' regardless of ranking changes.
   - Class: correctness-in-normal-use (basis: The new link stores the sorted array index, sameWords sorts by changing counts, and the detail panel reloads on updated data. An in-memory probe of the detail resolver confirmed that repeat 0 changes title after this deterministic refresh.)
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
