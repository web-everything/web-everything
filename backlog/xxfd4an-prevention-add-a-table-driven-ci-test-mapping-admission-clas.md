---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/merge-gate-hold-class.test.mjs", "we:scripts/merge-gate-check.mjs", "we:scripts/__tests__/merge-gate-check.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a table-driven CI test mapping admission classifications to permitted dispatch kinds, explici… (from web-everything/web-everything#8266 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/merge-gate-hold-class.test.mjs:269` — Add a table-driven CI test mapping admission classifications to permitted dispatch kinds, explicitly forbidding both review and ci-heal for unreadable evidence; this guard remains to be filed.
2. `we:scripts/merge-gate-check.mjs:208` — Exempt a result from the author check only when the live policy sends at least one of its findings back (the existing recordsBreak rule), in the shared red-team-result-counts module. Add a table test over author x finding impact (none, cosmetic, degraded, broken, unconfirmed), asserting that every result that would pass comes from the red team app, in both the gate and the carry.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8266@64e2715707c943302bffc0eb7f0a5e0524ad5cb2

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
