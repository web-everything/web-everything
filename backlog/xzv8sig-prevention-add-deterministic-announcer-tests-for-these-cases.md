---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_data/intents/live-region-status.json"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add deterministic announcer tests for these cases to the implementation's required test gate, ass… (from web-everything/web-everything#8032 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_data/intents/live-region-status.json:30` — Add deterministic announcer tests for these cases to the implementation's required test gate, asserting emitted message order and absence of cancelled messages, and map each documented guarantee to its named test.
2. `we:src/_data/intents/live-region-status.json:30` — Add a conformance case for each rule (replace by tag, take back with an empty message, take back with nothing waiting, commit said after an error, undone commit not said, two sources with different tags), and a `check:standards` rule that a MUST or 'never' added to an intent or block text names a test or an open card.
3. `we:src/_data/intents/live-region-status.json:30` — Add a deterministic documentation gate requiring new behavioral guarantees to reference a repository-qualified test file, named case, and observable assertion; independently verify those assertions cover the contract.
4. `we:src/_data/intents/live-region-status.json:30` — Add named behavioral tests for each new announcement guarantee and a deterministic documentation gate requiring protocol guarantees to reference existing test cases.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8032@de2e008f498dbe0e14f12d712ede4379c4e61226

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
