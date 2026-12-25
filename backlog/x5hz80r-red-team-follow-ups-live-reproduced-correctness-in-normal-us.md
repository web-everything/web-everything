---
kind: story
size: 2
status: open
scope: ["we:src/plateau/standards/platform/choice/v0.1.3/catalogue.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#312 (head 52b9c7464)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#312 (reviewed head `52b9c7464e7e84c57b12650d131006975bb7348d`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/standards/platform/choice/v0.1.3/catalogue.mjs:79` — (edge-case, degraded) Undeclared rulings bypass an organisation’s fixed setting
   - Scenario: Use a catalogue question for code.layout with levels organisation and team, without declaredBy. The organisation references a standing ruling valued 'one' with below:'fixed'; team shop references another standing ruling valued 'two' with decidedBy:'owner'. Both rulings start on 2027-01-01 and neither supersedes the other. At 2027-03-04, the Choices adapter returns x-outcome:'mixed' and both sources. The fixed organisation answer should prevent the team answer from counting, leaving 'one' applied.
   - Class: live-reproduced (basis: Reproduced through choices.read with an in-memory file library and a fixed clock. The undeclared-ruling branch checks lifetime and supersession but never resolves the layer’s below restriction.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:src/plateau/standards/platform/choice/v0.1.3/catalogue.mjs:96` — (failing-input, degraded) Distinct JSON values collapse into one catalogue answer
   - Scenario: For a catalogue question code.layout covering organisation and team, reference two active standing rulings: organisation value 1 and team value '1'. Leave declaredBy absent and below open. The Choices adapter returns x-outcome:'applied', x-chosen:'1', and both sources. These distinct JSON answers should produce x-outcome:'mixed' without a single chosen value. Boolean true versus string 'true' produces the same failure.
   - Class: live-reproduced (basis: Reproduced through choices.read with an in-memory file library. The comparison key stringifies every value before comparing, erasing JSON type differences. A control using 'one' and 'two' correctly returns mixed.)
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
