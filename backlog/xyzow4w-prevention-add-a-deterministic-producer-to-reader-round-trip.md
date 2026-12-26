---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/usage-totals.mjs", "we:scripts/live-usage.test.mjs", "we:tools/live-adapters/usage-days.mjs", "we:tools/live-adapters/explorer-read.mjs", "we:tools/live-adapters/signs.mjs", "we:tools/live-adapters/adapters/usage.mjs", "we:tools/live-adapters/__tests__/usage-totals.test.mjs", "we:tools/live-adapters/__tests__/usage-days.test.mjs", "we:tools/live-adapters/__tests__/explorer-read.test.mjs", "we:tools/live-adapters/__tests__/signs.test.mjs", "we:tools/live-adapters/adapters/__tests__/usage.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic producer-to-reader round-trip test at MOST_NAMES and MOST_NAMES + 1, and fold excess… (from plateauapp/plateau-app#356 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/usage-totals.mjs:123` — Add a deterministic producer-to-reader round-trip test at MOST_NAMES and MOST_NAMES + 1, and fold excess groups before writing.
2. `we:tools/live-adapters/usage-totals.mjs:198` — Add an end-to-end mixed-model log fixture with independently specified per-model token totals; retain the necessary attribution during parsing or explicitly represent unavailable attribution.
3. `we:scripts/live-usage.test.mjs` — Add a deterministic adapter test with configured session sources and instrumented read methods that fail on any session-log access.
4. `we:tools/live-adapters/usage-days.mjs:115` — On each nightly run, take the lines of written days away again where the session is now in x-noLine (dropping the whole day's lines keeps the rule of five). Add a two-night test in we:scripts/live-usage.test.mjs where a session gets a security title on the second day.
5. `we:tools/live-adapters/explorer-read.mjs:304` — When the mark is present but the value does not match, set row.many (or an 'unreadable' flag) so whyNoLine returns UNTOLD. Add a test case with a branch and a folder over 200 characters to the 'writes down no candidate where' table.
6. `we:tools/live-adapters/usage-totals.mjs:122` — Give the `sessions` count of a group the never-few check in we:figures.mjs too (or drop groups whose sums are all zero), so both the sender and the site refuse a small count wherever it stands. Add this case to the 'a few' test.
7. `we:tools/live-adapters/signs.mjs:51` — Add cases to the 'writes down no candidate where' table for each reason whyNoLine exports: no readable task, 13 branches, and a known step id inside a title and inside a folder. A test that asserts every exported reason is reached would catch the whole class.
8. `we:tools/live-adapters/usage-totals.mjs:163` — Add a unit case to the candidates (linesOf) tests with a helper part of an unlisted kind, one of a security kind and one in a security project, each expecting no line.
9. `we:tools/live-adapters/adapters/usage.mjs:70` — Extend the kept-day test with options.lines and a cleared step: after the file changes the day's sums, the first sums stay and no line is given.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#356@561bd06104ee5b481484fb3e2847f9dfa47d6fd5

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
