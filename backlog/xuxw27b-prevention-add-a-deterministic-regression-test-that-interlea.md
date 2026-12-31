---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/adapters/usage.mjs", "we:tools/live-adapters/usage-file.mjs", "we:tools/live-adapters/adapters/__tests__/usage.test.mjs", "we:tools/live-adapters/__tests__/usage-file.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a deterministic regression test that interleaves two readers with separate stores, overlapping dates,… (from plateauapp/plateau-app#399 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/adapters/usage.mjs:149` — Add a deterministic regression test that interleaves two readers with separate stores, overlapping dates, and different totals without resetting module state; scope cached days by store identity while keeping their counting format path-independent.
2. `we:tools/live-adapters/usage-file.mjs:196` — Add a named case to we:scripts/live-usage-given.test.mjs: a role of five with `on.helpers`, given first, then five steps cleared, expecting only the role. For the class: a mutation check in CI over the conditions in `unsingled` and `addRoles` that fails when a removed condition reddens nothing.
3. `we:tools/live-adapters/adapters/usage.mjs:109` — Add a named case to we:scripts/live-usage-given.test.mjs: lose the list while `now` is before the newest kept day, set the clock right, and expect no line of that day. The same mutation check in CI over `linesKept` would catch the class.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#399@8734cde09c291b50b421e3e537f1b796ae8d5fe5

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
