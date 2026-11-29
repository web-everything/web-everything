---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/fix-run.mjs", "we:scripts/conveyor/rearm-review.mjs", "we:docs/agent/delivery-loop.md", "we:scripts/operations/__tests__/fix-run.test.mjs", "we:scripts/conveyor/__tests__/rearm-review.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add deterministic launcher tests that independently supply an open send-back and failed evidence… (from web-everything/web-everything#7674 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/fix-run.mjs:1265` — Add deterministic launcher tests that independently supply an open send-back and failed evidence verification while every other prerequisite passes, asserting zero trailers; include them in the existing test gate.
2. `we:scripts/conveyor/rearm-review.mjs:302` — Add a deterministic REST and GraphQL review-history case containing a login-less changes request followed by a login-less approval, asserting refused authorization and zero CLI handoffs.
3. `we:docs/agent/delivery-loop.md:357` — Add the named regression to we:web-everything/scripts/operations/__tests__/fixer-nocode-audit.test.mjs, asserting authorization is denied and the CLI performs no label handoff.
4. `we:scripts/operations/fix-run.mjs:1265` — Add parameterized launcher regression tests with valid authorization and independently injected send-backs and evidence failure; require them in CI.
5. `we:docs/agent/delivery-loop.md:357` — Add the two-anonymous-review history to the existing table-driven review contract tests and require it in CI.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7674@dc6ad1e37887c7f0c056097c335e857d281ae336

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
