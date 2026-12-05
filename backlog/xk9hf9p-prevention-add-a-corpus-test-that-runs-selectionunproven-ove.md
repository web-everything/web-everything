---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/needs-git-route.mjs", "we:scripts/readiness/__tests__/needs-git-route.test.mjs"]
dateOpened: "2026-12-05"
tags: []
---

# Prevention — Add a corpus test that runs selectionUnproven over a sample of real repo test files that do not u… (from web-everything/web-everything#7792 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/needs-git-route.mjs:235` — Add a corpus test that runs selectionUnproven over a sample of real repo test files that do not use git, and asserts most of them are proven. This is a deterministic false-positive-rate gate.
2. `we:scripts/readiness/__tests__/needs-git-route.test.mjs:572` — Give every fail-closed (`toBe(true)`) fixture test a contained or pure control that returns false. That way a fixture that fails for an unrelated reason, such as a missing file, cannot pass. Enforce it as a review lens for 'fails closed' tests, or as a check:standards heuristic that flags `fails closed` tests with no paired false-control assertion.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7792@9f164090dd1dff8caa8a7f60ce4a2842177c6d5e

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
