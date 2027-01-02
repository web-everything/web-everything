---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/direct-merge-red-team.mjs", "we:scripts/conveyor/standing-ruling-io.mjs", "we:scripts/lib/__tests__/direct-merge-red-team.test.mjs", "we:scripts/conveyor/__tests__/standing-ruling-io.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add ask({ readStanding: fail(text) }) to the existing leak table, so every injected reader of the… (from web-everything/web-everything#8357 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/direct-merge-red-team.mjs:95` — Add `ask({ readStanding: fail(text) })` to the existing leak table, so every injected reader of the hold is tried with a failing text. As a lasting gate: a check:standards rule that merge-path modules may pass only an error code, never an error's message or stderr, to a log.
2. `we:scripts/conveyor/standing-ruling-io.mjs:25` — Use one shared scrubber for every log line, with a test table of token shapes that includes the dotted form, and a check:standards rule against private token patterns in other files.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8357@2828035a54c19a577839be562f69826d85aa816c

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
