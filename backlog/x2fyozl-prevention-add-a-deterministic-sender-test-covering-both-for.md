---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tests/unit/protocols.test.ts"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic sender test covering both forwarding with line-by-line usage records and omission for… (from plateauapp/plateau-app#419 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tests/unit/protocols.test.ts:27` — Add a deterministic sender test covering both forwarding with line-by-line usage records and omission for other records, and run it in CI.
2. `we:tests/unit/protocols.test.ts:25` — Add a deterministic sender contract test covering both forwarding and omission of `stays`, and run it in the required test gate.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#419@baf09316f672300844e0ee6857dad7cdaeb8b0c2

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
