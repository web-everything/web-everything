---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/codex-model-routing.mjs", "we:scripts/lib/agent-launch.mjs", "we:scripts/__tests__/codex-start-guard-variables.test.mjs", "we:scripts/__tests__/agent-launch.test.mjs", "we:scripts/lib/__tests__/codex-model-routing.test.mjs", "we:scripts/lib/__tests__/agent-launch.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic parameterized test covering 149, 150, and 180 minutes, asserting rejection be… (from web-everything/web-everything#8182 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/codex-model-routing.mjs:69` — Add a deterministic parameterized test covering 149, 150, and 180 minutes, asserting rejection below the threshold and exact child values at and above it.
2. `we:scripts/lib/agent-launch.mjs:123` — Add a table-driven test in we:scripts/__tests__/agent-launch.test.mjs that sets every CHECK_ENV_NAMES entry to a handed-on value in the caller only, and asserts the exact set of names that reach the child. Then make the comment or the loop match that set.
3. `we:scripts/__tests__/codex-start-guard-variables.test.mjs` — Add a deterministic fixture asserting detection of a non-prefixed variable in an ENV-named constant, so other regex branches cannot accidentally satisfy the assertion.
4. `we:scripts/__tests__/agent-launch.test.mjs:445` — Add a parameterized test supplying every newly added strict guard variable exclusively through the caller, with the launcher variable absent, and assert the launcher-only provenance contract.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8182@81220e028e1336c58a31e562151a2eb91bde0b00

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
