---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/fix-hold.mjs", "we:scripts/operations/__tests__/fix-hold.test.mjs"]
dateOpened: "2026-12-02"
tags: []
---

# Prevention — Persist the effective hold label in a settings file that the gate and the release both read, inst… (from web-everything/web-everything#7762 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/fix-hold.mjs:36` — Persist the effective hold label in a settings file that the gate and the release both read, instead of a per-process env var. Or have the release also remove any label matching ^hold:fix(-[a-z0-9-]+)?$ that it finds on the PR. File a card for this; no existing gate covers environment drift between processes.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7762@ecd8be58a140d41299e026f84b2e71331832b3e3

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
