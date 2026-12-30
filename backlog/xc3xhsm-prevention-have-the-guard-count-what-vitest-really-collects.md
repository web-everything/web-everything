---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/live-owed-worst-shares.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Have the guard count what vitest really collects: load the real files and helper with a recording it, and… (from plateauapp/plateau-app#404 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/live-owed-worst-shares.test.mjs:43` — Have the guard count what vitest really collects: load the real files and helper with a recording `it`, and require 34 unskipped registrations. Also export the list of offsets from we:owed-worst-cases.mjs and assert that it holds 30 values from 0 to 29 000.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#404@4ec41fac17ab8a59c71a0bc936d2e8e45ec6bb7a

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
