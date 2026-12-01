---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/xq6m2t9-map-testing-contract-guarantees-to-mutation-pins.md", "we:docs/agent/testing/red-team-dead-run-settle.md", "we:scripts/lib/red-team-dead-run-settle.mjs", "we:scripts/lib/__tests__/red-team-dead-run-settle.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Require named positive and negative validator tests whenever a backlog card introduces a standard… (from web-everything/web-everything#7724 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:backlog/xq6m2t9-map-testing-contract-guarantees-to-mutation-pins.md:16` — Require named positive and negative validator tests whenever a backlog card introduces a standards gate.
2. `we:docs/agent/testing/red-team-dead-run-settle.md:6` — Add a default-settings label-call assertion and an executable mutation pin that introduces a removal call and requires the named test to fail.
3. `we:scripts/lib/red-team-dead-run-settle.mjs:32` — Add independent metadata-change cases and mutation pins removing each comparison, and run those pins as a deterministic test gate.
4. `we:backlog/xq6m2t9-map-testing-contract-guarantees-to-mutation-pins.md:16` — Extend a deterministic acceptance-to-test mapping check to prevention cards, including explicitly planned validator tests.
5. `we:docs/agent/testing/red-team-dead-run-settle.md:36` — Extend the proposed contract-to-named-test gate to require a mutation pin for intent/did deduplication.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 1 → #5473, finding 6 → #5473, finding 2 → #6905, finding 7 → #5590, finding 10 → #5360.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7724@1fc0d6dc33532efb37fb0c2c2454da393b71b02b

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
