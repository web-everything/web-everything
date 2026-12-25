---
kind: story
size: 2
status: open
scope: ["we:src/plateau/standards/platform/choice/v0.1.3/catalogue.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#312 (head ca7554b7a)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#312 (reviewed head `ca7554b7ab3c2db1c2f6f022ac3f105dac5e9e9b`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/standards/platform/choice/v0.1.3/catalogue.mjs:120` — (edge-case, degraded) Truncation merges different catalogue answers into a single applied value
   - Scenario: Give code.layout active rulings at organisation and team levels with values 'x'.repeat(200) + '-one' and 'x'.repeat(200) + '-two', and include both levels in its catalogue entry. readCatalogue truncates both values to the same 200 characters before withCatalogue compares them. The resulting choice has x-outcome 'applied' and one x-chosen value attributed to both levels. It should retain the distinction and report 'mixed', displaying that the answer differs by level.
   - Class: live-reproduced (basis: Reproduced through readCatalogue and withCatalogue using complete ruling entries. Distinct long answers produce 'applied'; a control with distinct short answers correctly produces 'mixed'.)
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
