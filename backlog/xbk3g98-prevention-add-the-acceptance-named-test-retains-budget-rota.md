---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs", "we:skills-src/conveyor/__tests__/reconcile-fix-dispatch-daemon.test.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Prevention — Add the Acceptance-named test retains budget rotation and PR cursors across blocked and recovered… (from web-everything/web-everything#7649 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs:1288` — Add the Acceptance-named test `retains budget rotation and PR cursors across blocked and recovered ticks` and capture `const watchedRepos = repos` before the filter for `known`. More generally, add a prep-to-diff gate that fails `open-pr` when a test name quoted in the prep's Acceptance section is absent from the diff's test files.
2. `we:skills-src/conveyor/__tests__/reconcile-fix-dispatch-daemon.test.mjs:178` — Add a deterministic `check:standards` or `open-pr` rule: every backticked test name in a prep's Acceptance section must appear as an `it(`/`it.each(` title in the PR's changed test files.
3. `we:skills-src/conveyor/__tests__/reconcile-fix-dispatch-daemon.test.mjs:160` — Review lens: when a fix pass inverts a prep ruling, list the tests named for that ruling and rename or delete them in the same commit.
4. `we:skills-src/conveyor/__tests__/reconcile-fix-dispatch-daemon.test.mjs:1` — Add a deterministic gate in the build or open-PR step that extracts every backticked test name from the prep's Acceptance section and fails if the name does not appear in the listed test files.
5. `we:skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs:1288` — Keep the original list (for example `const watchedRepos = repos` before filtering, used as budgetRepos' `known` default), or bind the healthy set to a new name instead of reassigning the parameter. Add a unit test: head parked on repo B, B blocked by supersede for one tick, assert `budgetRotation[phase]` still equals B. A lint rule (`no-param-reassign` limited to this function) would catch the whole class.
6. `we:skills-src/conveyor/__tests__/reconcile-fix-dispatch-daemon.test.mjs:160` — Rename the test to what it actually checks (the daemon does not pass a `repos` option to the reclaim pass), or delete it in favour of the filtering test. A review lens of 'a test whose name asserts behaviour while it stubs the function under test' would catch this class; a check-standards rule is hard to make reliable here.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7649@0e1e6dc74c3722ab9973a089303491360b9aeb6f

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
