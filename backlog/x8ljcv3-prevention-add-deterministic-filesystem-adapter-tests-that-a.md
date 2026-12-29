---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/review-run-index.mjs", "we:scripts/lib/__tests__/review-run-index-limits.fs.test.mjs", "we:docs/agent/testing.md", "we:scripts/lib/drain-red-team-evidence.mjs", "we:scripts/lib/__tests__/review-run-index.test.mjs", "we:scripts/lib/__tests__/drain-red-team-evidence.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add deterministic filesystem-adapter tests that assert descriptor reuse and bounded read requests… (from web-everything/web-everything#8175 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/review-run-index.mjs:71` — Add deterministic filesystem-adapter tests that assert descriptor reuse and bounded read requests, including growth during reading.
2. `we:scripts/lib/__tests__/review-run-index-limits.fs.test.mjs:84` — Add a deterministic retry test asserting total read attempts never exceed the configured budget, including failed reads.
3. `we:docs/agent/testing.md:4600` — Add parameterized boundary tests for the documented storage limits and a separate default-path test that omits maxParses.
4. `we:scripts/lib/drain-red-team-evidence.mjs:644` — Add a case for both readers that changes a left-out record in each attempt and asserts the hold comes from the retry guard, for example by asserting that the fallback scan's result is not used. For the class: a mutation gate on changed fail-closed assignments (`hardHold = true`) that requires a named failing test.
5. `we:scripts/lib/review-run-index.mjs:79` — Add a pipe case whose writer supplies a valid index and assert refusal, and a case where the file grows after it is opened. For the class: a mutation gate over changed `throw` guards that requires each one to redden a named test.
6. `we:scripts/lib/review-run-index.mjs:69` — Add deterministic filesystem-call instrumentation tests asserting open count, descriptor identity, and maximum bytes requested/read, including growth during reading.
7. `we:scripts/lib/__tests__/review-run-index-limits.fs.test.mjs:81` — Add a deterministic retry test for both readers that counts read attempts, includes failed reads, and asserts the combined budget.
8. `we:docs/agent/testing.md:4600` — Map these contracts to existing named tests or add table-driven boundary tests, including omitted settings and observable read counts.
9. `we:scripts/lib/review-run-index.mjs:71` — Add deterministic filesystem-spy tests asserting one open per file and an explicit maximum read range, including concurrent growth.
10. `we:scripts/lib/__tests__/review-run-index-limits.fs.test.mjs:81` — Add deterministic tests counting all read attempts and injecting changes during both scans, asserting scan-capped or the appropriate hold.
11. `we:docs/agent/testing.md:4600` — Map each boundary to a named deterministic test, adding omitted-setting and exact-limit/limit-plus-one cases where absent, including digest mismatch rejection and overflow fallback.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8175@f929bc5815d0c40141371b2e9343c2c58dc21d1f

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
