---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci-secrets.test.mjs"]
dateOpened: "2026-12-10"
tags: []
---

# Prevention — Either rename the test to describe the flag it checks, or add a fixture test that runs the strip and uplo… (from plateauapp/plateau-app#250 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci-secrets.test.mjs:169` — Either rename the test to describe the flag it checks, or add a fixture test that runs the strip and upload layout on a tree with a tracked dotfile plus .git, and asserts the dotfile is kept and .git is gone.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#250@5543096d00aa1cf65c8c2a857686715c6da972b2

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
