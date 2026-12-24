---
kind: story
size: 2
status: open
scope: ["we:src/plateau/standards/platform/choice/v0.1.3/catalogue.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#312 (head 32a0a9493)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#312 (reviewed head `32a0a94935eb7dd46149d7ff624c39e0476837d2`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/standards/platform/choice/v0.1.3/catalogue.mjs:63` — (failing-input, degraded) A team ruling incorrectly removes the organisation's catalogue answer
   - Scenario: For catalogue key code.layout with levels organisation and team, let the organisation reference standing ruling A with value one. Let team Shop reference active ruling B with value several and supersedes [A.id], using the same key, scope and owner. Reproduced: readCatalogue returns only Shop's answer, and withCatalogue produces applied/several rather than mixed values from both levels. The supersession check omits the protection for replacements referenced by another layer. The equivalent declared-setting input correctly retains both organisation and team answers; undeclared rulings should pre
   - Class: live-reproduced (basis: Direct Node probes reproduced the missing organisation answer and compared identical rulings with and without a declaration; the declared path retained both answers.)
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
