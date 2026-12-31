---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/rebase-verdict-carry.test.mjs", "we:scripts/lib/drain-queue-safety.mjs", "we:scripts/merge-gate-check.mjs", "we:scripts/lib/__tests__/drain-queue-safety.test.mjs", "we:scripts/__tests__/merge-gate-check.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a parameterized regression test covering human ruling and operator-card release followed by a… (from web-everything/web-everything#8266 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/rebase-verdict-carry.test.mjs:60` — Add a parameterized regression test covering human ruling and operator-card release followed by a clean result, asserting that carry remains refused, and run it in the existing test gate.
2. `we:scripts/lib/drain-queue-safety.mjs:88` — Add two named cases to we:drain-mq-retry-freeze-ejection.test.mjs: a companion with its own blocking row that is missing from the final held list, and a log with two final HOLD lines. For the whole class, run a changed-line mutation check on the queue-safety modules in CI.
3. `we:scripts/merge-gate-check.mjs:203` — File a card, to be done before the setting moves to `hold`: keep the ids of recorded breaks outside the thread (for example in the head-bound commit status or check run) and hold when a recorded id is missing or no longer parses. Pin it with a named gate test, 'a break edited so it names no result still holds'.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8266@4d0b339b6b34a1b27e00e43c7d6a4d97cfe8d13e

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
