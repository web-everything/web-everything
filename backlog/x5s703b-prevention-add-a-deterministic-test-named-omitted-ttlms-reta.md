---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/planner-fact-cache.mjs", "we:scripts/conveyor/__tests__/planner-fact-cache-ttl.test.mjs", "we:scripts/conveyor/__tests__/planner-fact-cache.test.mjs"]
dateOpened: "2026-12-18"
tags: []
---

# Prevention — Add a deterministic test named 'omitted ttlMs retains the 600-second default' in we:scripts/conve… (from web-everything/web-everything#7874 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/planner-fact-cache.mjs:7` — Add a deterministic test named 'omitted ttlMs retains the 600-second default' in we:scripts/conveyor/__tests__/planner-fact-cache-ttl.test.mjs, asserting a hit at 599999 ms and a miss at 600000 ms without supplying ttlMs.
2. `we:scripts/conveyor/__tests__/planner-fact-cache-ttl.test.mjs:86` — Add a deterministic boundary test constructing the cache without ttlMs, alongside the explicit-invalid-value cases.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7874@488f0ce9ca07d002a57d0283720f1f610053c5e1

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
