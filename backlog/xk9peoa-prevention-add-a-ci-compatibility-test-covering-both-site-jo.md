---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/title-rules.mjs", "we:tools/live-adapters/private.mjs", "we:tools/live-adapters/__tests__/title-rules.test.mjs", "we:tools/live-adapters/__tests__/private.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a CI compatibility test covering both site/job upgrade orders, asserting successful delivery and reco… (from plateauapp/plateau-app#406 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/title-rules.mjs:94` — Add a CI compatibility test covering both site/job upgrade orders, asserting successful delivery and recovery after both components are updated.
2. `we:tools/live-adapters/private.mjs:14` — Add a generated test that takes every maker's start and writes each sign of the key plain, `%`-encoded and double-encoded, and each label behind every written-out line break. It should assert that no part of the value stays in the output of `hideSecrets`.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#406@9dde7d917fa1f733a229a064ffff3f1c162e6213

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
