---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:docs/agent/testing.md"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — File a backlog item for a check:standards rule: when a doc mentions an operator capacity-leaf key… (from web-everything/web-everything#7663 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:docs/agent/testing.md:1085` — File a backlog item for a check:standards rule: when a doc mentions an operator capacity-leaf key whose resolver also reads an environment variable, the same paragraph must name that variable or link to the resolver's precedence comment.
2. `we:docs/agent/testing.md:1086` — Add named tests for override bounds, refresh between calls, and removal restoring the default on the next call; require behavioral documentation guarantees to reference test cases through a checked coverage manifest.
3. `we:docs/agent/testing.md:1085` — Add a deterministic documentation check requiring operational guarantees to reference repository-qualified named tests, with a coverage matrix identifying the observable assertion for each promise.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7663@a219e8e3cc0069468511d012f5b8b34c0dcaa31b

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
