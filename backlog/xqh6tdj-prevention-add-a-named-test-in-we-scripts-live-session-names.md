---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/usage-file.mjs", "we:src/plateau/types/feed/details.ts", "we:tools/live-adapters/__tests__/usage-file.test.mjs", "we:src/plateau/types/feed/__tests__/details.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a named test in we:scripts/live-session-names.test.mjs with a day whose model group is smaller than t… (from plateauapp/plateau-app#385 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/usage-file.mjs:139` — Add a named test in we:scripts/live-session-names.test.mjs with a day whose model group is smaller than the day (40 sessions, 20 in the model, 15 lines, roles of 1 and 4) and expect 10 lines. For the class: a planted-error check on the conditions of `unsingled` and `shownRoles` that fails when removing one reddens no test.
2. `we:src/plateau/types/feed/details.ts:30` — Put the check in one place, where `factList` and the entry rows in we:src/plateau/data/detail.ts turn `href` into a link: allow only http, https and addresses within the app, with one test that a `javascript:` address gives plain text. A lint rule can then refuse address patterns of a page's own under src/plateau/types.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#385@ae7498396e6edf0da801b55fb852a1652baf1eee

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
