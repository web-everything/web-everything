---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/__tests__/ci-secrets.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Replace the formatting-dependent assertion and add a named regression test accepting hosted-runne… (from web-everything/web-everything#7919 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/__tests__/ci-secrets.test.mjs:102` — Replace the formatting-dependent assertion and add a named regression test accepting hosted-runner workflows with quoted job IDs and alternative indentation.
2. `we:scripts/ci/__tests__/ci-secrets.test.mjs:311` — Add parameterized positive tests for both documented YAML representations to the existing runner-guard suite.
3. `we:scripts/ci/__tests__/ci-secrets.test.mjs:27` — Either delete the key branch and the words 'or key', or add one row with a workflow-level key named `secrets`. For the whole class: a mutation check over the guard helpers in scripts/ci/__tests__ that fails when a branch can be removed with no test going red.
4. `we:scripts/ci/__tests__/ci-secrets.test.mjs` — Add a parameterized test for both accepted scalar forms asserting an empty violations array; this deterministic coverage guard remains a future item.
5. `we:scripts/ci/__tests__/ci-secrets.test.mjs:308` — Add a parameterized regression test asserting zero violations for both promised scalar representations, and run it in the existing CI test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7919@0c27fe97a0d8e6b106ef6374384081f18be50609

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
