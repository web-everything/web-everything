---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/8774-the-boundary-check-knows-timers-taken-over-later-and-says-wh.md", "we:scripts/lib/constellation-boundary.mjs", "we:scripts/lib/__tests__/constellation-boundary.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a gate test that runs a table of code-in-text forms in a blocked home. It should require eith… (from web-everything/web-everything#8093 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:scripts/lib/constellation-boundary.mjs:231` — Add a gate test that runs a table of code-in-text forms in a blocked home. It should require either a finding or an entry in a named 'not seen' list. As a simpler fallback, report any fixed text in a blocked home in which the pattern reader finds a path into the other home.
2. `we:backlog/8774-the-boundary-check-knows-timers-taken-over-later-and-says-wh.md:21` — Require a named test mapping for every enumerated acceptance form, with assertions on the promised observable outcome.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 1 → #5360, finding 3 → #4884, finding 4 → #5473, finding 7 → #5473, finding 5 → #6964.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8093@619c302773349052a662bdd3ffbda9eb2a348e04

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
