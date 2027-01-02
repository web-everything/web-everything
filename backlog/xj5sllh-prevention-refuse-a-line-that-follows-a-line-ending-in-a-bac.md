---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/__tests__/shard-assign.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Refuse a # line that follows a line ending in a backslash, or compare the whole run block of each… (from web-everything/web-everything#8386 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/__tests__/shard-assign.test.mjs:416` — Refuse a `#` line that follows a line ending in a backslash, or compare the whole run block of each array suite with a pinned text. Add this case to the existing it.each list of array changes.
2. `we:scripts/ci/__tests__/shard-assign.test.mjs:82` — Add a small test that calls classifyTests without `include` on a temporary folder with its own we:vitest.config.ts and checks the split.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8386@fe8c4fee8ab420ddee2007557bff57ed8dff5cb4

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
