---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/schedule/views.ts", "we:src/plateau/types/plan/views.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#338 (head bbe6ab3ef)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#338 (reviewed head `bbe6ab3ef697cb7b8d512ad8a3907a1d508f9d74`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/schedule/views.ts:50` — (failing-input, degraded) The renamed success tile excludes paused jobs whose last run succeeded
   - Scenario: Supply one job, backup, with paused=true, consecutiveFailures=0 and reportedLast={outcome:'succeeded',at:'2026-12-25T11:59:00Z'}. The tiles show 'Last run succeeded 0' and 'Paused, with a past run 1'. The renamed success figure still filters out paused jobs. Qualify its label as counting unpaused jobs, or count every successful last run.
   - Class: live-reproduced (basis: A read-only Node probe ran the real schedule adapter and attention view with presentation helpers stubbed, capturing the emitted label/value pairs.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:src/plateau/types/plan/views.ts:125` — (failing-input, degraded) Overlapping stage counts incorrectly imply missing open steps
   - Scenario: Supply a count with open=1, ready=1, target=1 and stages={designed:1,admitted:1,eligible:1,ready:1}, representing the same sole step in four stages. Plan says 'The stages overlap and don’t cover all open steps, so they don’t add up to 1.' Every open step is represented; overlap alone explains the larger sum. Describe non-additivity without asserting missing coverage, which cannot be inferred from these aggregate counts.
   - Class: live-reproduced (basis: A read-only Node probe passed this count through the real plan adapter and funnel draw function, with presentation helpers stubbed, and captured the incorrect message.)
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
