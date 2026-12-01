---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/clear-human-gates.test.mjs", "we:scripts/lib/clear-human-gates.mjs", "we:docs/agent/platform-decisions.md"]
dateOpened: "2026-12-01"
tags: []
---

# Prevention — Add one named test per route: drop only that route's label and assert the exact refusal. Durable… (from web-everything/web-everything#7748 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/clear-human-gates.test.mjs:18` — Add one named test per route: drop only that route's label and assert the exact refusal. Durable fix: a mutation-survival gate on admission modules (scripts/lib/*-gates.mjs) that fails the build when deleting a boolean conjunct in an admission predicate leaves the tests passing.
2. `we:scripts/lib/__tests__/clear-human-gates.test.mjs:395` — Add named cases: a non-string label refuses; a hold name in securityChecks refuses; a CheckRun carrying `state` (with a valid `conclusion`) refuses. The same mutation-survival gate on admission modules would flag all three.
3. `we:scripts/lib/clear-human-gates.mjs:107` — Add a lint or standards rule for gate modules under scripts/lib/*-gates.mjs that runs a small mutation sweep (delete each `names.includes(...)` / `!== true` conjunct) in CI. Cheaper: a review-lens checklist item asking for every AND-ed admission predicate to have a test where only that conjunct is false.
4. `we:scripts/lib/clear-human-gates.mjs:122` — Write a test where the 100-row rollup otherwise satisfies every gate (all required and security checks SUCCESS plus padding rows) and assert the refusal reason matches /possibly truncated/. Also add a check:standards rule that 'refuses' fixtures for a bound must assert that bound's own reason string, not a generic /CI/. Reword the doc so it scopes the truncation guarantee to the check rollup.
5. `we:scripts/lib/__tests__/clear-human-gates.test.mjs:418` — Add the two asymmetric union cases to the deterministic test suite.
6. `we:scripts/lib/clear-human-gates.mjs:14` — Add deterministic assertions using distinctive evidence text and long check names containing control characters.
7. `we:docs/agent/platform-decisions.md:4417` — Add deterministic tests that forbid I/O during invocation and change trust-related environment values after module initialization.
8. `we:scripts/lib/clear-human-gates.mjs:12` — Add a named regression test asserting failed hold-like rollup names with trailing line terminators refuse; use strict normalized string equality for hold names.
9. `we:scripts/lib/clear-human-gates.mjs:15` — Add deterministic assertions on refusal text for control characters, markup, and oversized check names, with mutation checks for both sanitization and truncation.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7748@eff74266c17b484ba3fd0ad43a438224915fce5f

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
