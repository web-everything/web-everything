---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/removed-tests.json", "we:backlog/3523-coverage-deleted-by-the-we-is-contract-only-migration-was-ne.md"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic migration check that verifies the six destination suites and their case inven… (from web-everything/web-everything#8041 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/removed-tests.json:2` — Add a deterministic migration check that verifies the six destination suites and their case inventory are included in required CI, and checks that participating repositories resolve no imports to the deleted modules.
2. `we:backlog/3523-coverage-deleted-by-the-we-is-contract-only-migration-was-ne.md:5` — Make check:standards fail when a resolved card's graduatedTo is a repo path that does not exist. Open card #3502 already asks for this gate. Also refuse to resolve a card whose Executable Done-when item is still a TODO.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8041@4ef27bb234c6e4cf6815cd06b1d56d16533340fa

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
