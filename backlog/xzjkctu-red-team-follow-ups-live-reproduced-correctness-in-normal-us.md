---
kind: story
size: 2
status: open
scope: ["we:tools/live-adapters/adapters/open-count.mjs", "we:src/plateau/open-count.ts"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#376 (head 3dc5cb3b0)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#376 (reviewed head `3dc5cb3b00e4a689ec652c649e5cca6aff7ee370`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:tools/live-adapters/adapters/open-count.mjs:31` — (failing-input, degraded) Job redaction merges distinct decision IDs and undercounts open decisions
   - Scenario: [withheld: failed the secret scrub]
   - Class: live-reproduced (basis: A read-only probe through the real lib.readJsonJudged sanitization and open-count adapter produced 2 locally and 1 in job mode for the same list.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:src/plateau/open-count.ts:49` — (edge-case, degraded) Another kind's heartbeat makes an expired decision count appear current
   - Scenario: Deliver open-count with open=3 and waits=1, plus an empty capacity reading, under sentence n=1 and delivery number 1. Advance 25 hours, then send /still with numbers={capacity:1} and pending=[open-count]. The site accepts this without confirming open-count, but its global sentAt advances. openCountLine uses that global timestamp and displays the old count with a fresh Last read time. It should say the decision count is not known after 24 hours without confirmation of that kind.
   - Class: live-reproduced (basis: Reproduced with the real PlateauLive memory harness and actual openCountLine, using stubbed DOM and live plumbing. The site's costs endpoint reported open-count last confirmed 90000 seconds ago while the UI still displayed its numbers as current.)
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
