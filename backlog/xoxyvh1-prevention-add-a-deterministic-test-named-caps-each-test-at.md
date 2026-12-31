---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/test-network.test.mjs", "we:scripts/test-network.mjs", "we:scripts/test-network-child.mjs", "we:scripts/__tests__/test-network.test.mjs", "we:scripts/__tests__/test-network-child.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic test named 'caps each test at 600 connections' that requests a literal 605 connection… (from plateauapp/plateau-app#418 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/test-network.test.mjs:42` — Add a deterministic test named 'caps each test at 600 connections' that requests a literal 605 connections and asserts exactly 600 successes and five refusals; capture this guard as a future backlog item.
2. `we:scripts/test-network.mjs:45` — Add a named case to we:scripts/test-network.test.mjs: start an own server on port N, connect to reader.invalid:N, and expect takeRefused() to contain `reader.invalid:N`.
3. `we:scripts/test-network-child.mjs:6` — Apply the same limit in we:scripts/test-network-child.mjs, with a named test in we:scripts/test-network.test.mjs that starts a process asking for more than 600 connections and expects the rest to be refused; or word the rule as covering the test's own process only.
4. `we:scripts/test-network.test.mjs:43` — Add a named test asserting MOST_CONNECTIONS equals 600 and run it in the existing test gate.
5. `we:scripts/test-network.test.mjs:45` — Add a deterministic assertion that MOST_CONNECTIONS equals 600 to the named test; changing the constant must make that test fail.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#418@03a37b24a65f596d60cf034b4d3bf41a084ea1fa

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
