---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/review-red-team-policy.mjs", "we:scripts/lib/red-team-gate.mjs", "we:scripts/lib/review-red-team-on-skip.mjs", "we:scripts/lib/__tests__/review-red-team-policy.test.mjs", "we:scripts/lib/__tests__/red-team-gate.test.mjs", "we:scripts/lib/__tests__/review-red-team-on-skip.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a deterministic parameterized regression test combining one unfinished result with each actua… (from web-everything/web-everything#8208 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/review-red-team-policy.mjs:105` — Add a deterministic parameterized regression test combining one unfinished result with each actual provider-failure status and asserting that the permitted retry launches; this guard remains to be filed.
2. `we:scripts/lib/red-team-gate.mjs:84` — Add a lint rule (for example a safe-regex check in check:standards) that refuses two overlapping unbounded runs in a regex applied to comment bodies. The local fix is `[^\S\n]*[^\s][^\n]*\n`, or a length limit on the body before matching.
3. `we:scripts/lib/review-red-team-policy.mjs:91` — Add table cases to we:review-red-team-whole-form.test.mjs that drop confirmedMissCount and foldedVerdict from an empty row, one at a time, and expect priorRedTeamRow to be null and nothing to be posted. For the class: a mutation gate on changed predicates in the red-team policy files.
4. `we:scripts/lib/review-red-team-on-skip.mjs:557` — Add one clearedUnfinishedWitness case with an unfinished row, and one clean-comment case with a `re-check` part added to the head line. For the class: the same mutation gate on changed predicates in the red-team files.
5. `we:scripts/lib/review-red-team-policy.mjs` — Add a deterministic parameterized test for quota, timeout, and error records preceding an unfinished pass, asserting that another provider call remains permitted.
6. `we:scripts/lib/review-red-team-policy.mjs` — Add a parameterized regression test for quota, timeout, and error records, asserting that they do not exhaust the allowance, and mutation-check the status predicate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8208@49e203d549dcebc8a29b8be24243c84eaf821eef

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
