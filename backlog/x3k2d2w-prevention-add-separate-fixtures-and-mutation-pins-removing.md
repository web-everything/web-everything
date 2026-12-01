---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:docs/agent/testing/red-team-dead-run-settle.md", "we:scripts/lib/red-team-dead-run-settle.mjs", "we:backlog/8737-map-testing-contract-guarantees-to-mutation-pins.md", "we:scripts/lib/__tests__/red-team-dead-run-settle.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Add separate fixtures and mutation pins removing each predicate independently, and require those… (from web-everything/web-everything#7724 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:docs/agent/testing/red-team-dead-run-settle.md:19` — Add separate fixtures and mutation pins removing each predicate independently, and require those named pins through the contract-mapping gate proposed in backlog/8737.
2. `we:scripts/lib/red-team-dead-run-settle.mjs:32` — Add independent metadata-change mutation pins and include them in the proposed contract-to-test mapping gate.
3. `we:backlog/8737-map-testing-contract-guarantees-to-mutation-pins.md:17` — Require named positive and negative fixtures for new standards rules, with a deterministic card check linking each enforcement guarantee to its planned test.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 3 → #5473, finding 4 → #5473, finding 8 → #5473, finding 6 → #5360, finding 9 → #5360, finding 7 → #5590.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7724@480d50e888d30b1c206fdea41d93384be28fb84a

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
