---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/soak/policy-fixture.mjs", "we:scripts/conveyor/soak/__tests__/policy-fixture.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Resolve the path before the temp-root prefix check. Add fork to PROCESS_METHODS and route async f… (from web-everything/web-everything#7653 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/soak/policy-fixture.mjs:16` — Resolve the path before the temp-root prefix check. Add fork to PROCESS_METHODS and route async fs.readFile and fs.promises.readFile through the same guard. Add a we:policy-fixture.test.mjs case that asserts a `..`-escaping path and a fork call are both recorded in fixture.unexpected.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7653@c6e0bbf4cadc3bfa0574251a62f1ba2f47a44d44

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
