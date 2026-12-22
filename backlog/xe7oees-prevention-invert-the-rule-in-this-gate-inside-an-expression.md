---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/__tests__/ci-secrets.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Invert the rule in this gate: inside an expression, treat any github not followed by a plain non-… (from web-everything/web-everything#7919 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/__tests__/ci-secrets.test.mjs:27` — Invert the rule in this gate: inside an expression, treat any `github` not followed by a plain non-token field (`.name` or `['name']`) as the token. Add `||`, `&&`, `!` and `==` operand rows to the 'flags a job naming the token as %s' table.
2. `we:scripts/ci/__tests__/ci-secrets.test.mjs:59` — Extend this gate so every job in every top-level workflow must use an allowed hosted label unless it is explicitly listed as exempt, or at least treat a read-only job that has a `uses:` step as a holder. Otherwise, state the read-only exclusion in the guard comment.
3. `we:scripts/ci/__tests__/ci-secrets.test.mjs` — Add a deterministic multi-job regression case with explicit permissions: {}, asserting all holder IDs and independently checking each job moved to self-hosted.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7919@f6c7a03e4624dfd30ee0ca2f26c853f26032d2b2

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
