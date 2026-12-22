---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/archive-retention.mjs", "we:scripts/lib/__tests__/archive-retention.test.mjs", "we:docs/agent/testing.md"]
dateOpened: "2026-12-21"
tags: []
---

# Prevention — Parametrise T3 over env and platform like T1, and add a mutation gate on changed lines of redacti… (from web-everything/web-everything#7898 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/archive-retention.mjs:125` — Parametrise T3 over env and platform like T1, and add a mutation gate on changed lines of redaction code that fails when deleting an addSecret call leaves the suite green.
2. `we:scripts/lib/__tests__/archive-retention.test.mjs:169` — Require a positive assertion that the warning text is present before asserting the path is absent; a test lint could flag cases whose only assertions are negative.
3. `we:scripts/lib/archive-retention.mjs:57` — Add a T8 case with `runs: { keepDays: 7, foo: '/x' }` in the platform file asserting the error is `invalid archive policy: platform.runs.foo`; the same changed-line mutation gate would catch this class.
4. `we:scripts/lib/archive-retention.mjs:118` — Report preference parse failures without the engine's source snippet (path plus a fixed 'invalid JSON' message), with a T15 case whose malformed file contains an unquoted driveRoot and asserts that no fragment of it appears.
5. `we:scripts/lib/archive-retention.mjs:125` — Parametrize T3 and T9 over ['env','platform'] as T1 already does. For the class, add a prep/check:standards rule that each source feeding a redaction secret set has a matching named mutant and failure-path test.
6. `we:scripts/lib/archive-retention.mjs:404` — Report JSON parse failures of preference files without the content snippet (path plus a fixed 'invalid JSON' text), and add a T15 variant with an unquoted platform driveRoot. A lint rule against forwarding raw JSON.parse messages from operator-owned files would cover the class.
7. `we:docs/agent/testing.md:3774` — Add a deterministic regression test using distinct non-default policy values and multiple source layers, asserting complete result and event policy equality except for the redacted driveRoot.
8. `we:scripts/lib/__tests__/archive-retention.test.mjs:53` — Add a deterministic regression test asserting deep equality of all non-destination policy values and source mappings using distinct non-default inputs.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7898@d675a39e9e8ea855fae34699e667c6a75f5f7539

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
