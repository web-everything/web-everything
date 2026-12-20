---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/prototype-load.test.mjs", "we:scripts/operations/prototype-load.mjs"]
dateOpened: "2026-12-20"
tags: []
---

# Prevention — In set-union tests, give each source a member the other lacks; a mutation check on changed lines… (from web-everything/web-everything#7880 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/prototype-load.test.mjs:3340` — In set-union tests, give each source a member the other lacks; a mutation check on changed lines in resolver code would catch this class. File as a backlog item.
2. `we:scripts/operations/prototype-load.mjs:244` — Add a resolver case with a nested-array or number alias value expecting `unknown`; a changed-line mutation check would flag such unpinned guards. File as a backlog item.
3. `we:scripts/operations/prototype-load.mjs:243` — Change the fixture to an array that omits the label-matched key, for example ['drain','control'] for verify-daemon, expecting control, drain and verify. For the class, add a scoped mutation gate on changed lines of resolveDaemonKey that fails when a mutant survives.
4. `we:scripts/operations/prototype-load.mjs:244` — Add one it.each case for non-string alias values, such as [\['drain']\], a number and an object, expecting unknown. The same scoped mutation gate on changed resolver lines would catch the class.
5. `we:scripts/operations/prototype-load.mjs:242` — Add a deterministic parameterized resolver test using non-string entries whose coerced values match daemon keys, asserting that they contribute no candidates.
6. `we:scripts/operations/__tests__/prototype-load.test.mjs:3353` — Review lens: a test title that names an observable effect ('records', 'writes', 'refuses before IO') must have an assertion on that effect, here `expect(g.records.at(-1)).toMatchObject({ requestedDaemon: 'code', daemon: 'drain' })`. This is not script-decidable, so a review lens rather than a gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7880@2e4bb9676bef551e834fe5e559115112f5fb2f0f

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
