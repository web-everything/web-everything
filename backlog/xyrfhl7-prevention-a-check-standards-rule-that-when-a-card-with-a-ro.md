---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/8780-jsx-converter-sources-it-still-converts-wrongly-without-a-word.md"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — A check:standards rule that, when a card with a row-id table is set to done, compares the ids in… (from web-everything/web-everything#8375 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/8780-jsx-converter-sources-it-still-converts-wrongly-without-a-word.md:44` — A check:standards rule that, when a card with a row-id table is set to done, compares the ids in its tables with the test names in the files of its scope and fails on any id without a test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8375@5840a222f73a97b1fdb11bdd5790b10112d2e3a8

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
