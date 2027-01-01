---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/claude-otel-collector.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add the named parameterized HTTP regression test to the automated suite, covering an unrelated pa… (from web-everything/web-everything#8286 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/claude-otel-collector.test.mjs:187` — Add the named parameterized HTTP regression test to the automated suite, covering an unrelated path and asserting both rejection and unchanged storage.
2. `we:scripts/operations/__tests__/claude-otel-collector.test.mjs:187` — Add one assertion to the existing it.each case: a GET to an unknown path with the browser header answers 403, not 404. That single case reddens for both e3 and e4. For the whole class, a mutation check on changed guard conditions in scripts/operations would flag a narrowed guard that no test notices.
3. `we:scripts/operations/__tests__/claude-otel-collector.test.mjs:187` — Add the named parameterized HTTP regression test to the existing automated test suite.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8286@2c44681f269bd61cdeb733f10f96a885124a31d5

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
