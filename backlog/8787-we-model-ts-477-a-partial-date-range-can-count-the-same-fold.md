---
bornAs: xe13xw6
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/explorer/model.ts"]
dateOpened: "2027-01-01"
tags: []
---

# we:model.ts:477 A partial date range can count the same folded run multiple times. (plateau-app#428)

1. `we:src/plateau/types/explorer/model.ts:477` — A partial date range can count the same folded run multiple times.

Operator card follow-up for plateauapp/plateau-app#428 (head d2f34ac5e165ad7004d7e5303a0b55bc66d5365a).

Not worse than main (R903): Main has no map of all runs; only a delivered map has sums, and none is delivered: the switch is off. On the computer every run counts as one, as before.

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
