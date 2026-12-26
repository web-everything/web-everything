---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/adapters/schedule.mjs", "we:tools/live-adapters/clear-titles.mjs", "we:tools/live-adapters/title-list.mjs", "we:tools/live-adapters/adapters/plan.mjs", "we:tools/live-adapters/send.mjs", "we:tools/live-adapters/adapters/__tests__/schedule.test.mjs", "we:tools/live-adapters/__tests__/clear-titles.test.mjs", "we:tools/live-adapters/__tests__/title-list.test.mjs", "we:tools/live-adapters/adapters/__tests__/plan.test.mjs", "we:tools/live-adapters/__tests__/send.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Extend the named parameterized test with code zero and assert that an explicitly failed code produces rep… (from plateauapp/plateau-app#354 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/adapters/schedule.mjs:115` — Extend the named parameterized test with code zero and assert that an explicitly failed code produces reportedLast.outcome === 'failed', both with and without foundCodes.
2. `we:tools/live-adapters/clear-titles.mjs:22` — Add a named test with at least 51 eligible off-page steps, asserting exactly 50 generated question lines and a returned count of 50.
3. `we:tools/live-adapters/title-list.mjs:30` — Add a table test in we:scripts/live-titles.test.mjs: a `titleMaxDays` that is set but not a positive number clears nothing (or is refused and logged). More generally, a config check that rejects a present but unusable limit instead of using its default.
4. `we:tools/live-adapters/adapters/plan.mjs:596` — Add two cases to the 'flags nothing when' table in we:scripts/live-titles.test.mjs, each with a clearance that matches the shortened title: a heading with an address in a trailing bracket, and one with a known `owner/repo`.
5. `we:tools/live-adapters/send.mjs:467` — Add a test in we:scripts/live-titles-send.test.mjs that collects the log and expects a line when the number of titles goes up, goes down and reaches zero, and that no line holds a title.
6. `we:tools/live-adapters/clear-titles.mjs:24` — Resolve the folder with `realpathSync` before walking up, and add a linked-folder case to the git-tree test in we:scripts/live-titles.test.mjs. One shared 'where does this path really lie' helper for all write guards would cover the class.
7. `we:tools/live-adapters/adapters/schedule.mjs:116` — Extend the parameterized regression test with exit code 0, both with and without a matching found setting, and assert a failed outcome.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#354@0376b9e6f348e6cfc2c83d1cedf9504ee2db49b9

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
