---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/land-prevention-card.mjs", "we:scripts/lib/card-queue-check.mjs", "we:scripts/operations/priority-sync.mjs", "we:scripts/operations/__tests__/land-prevention-card.test.mjs", "we:scripts/lib/__tests__/card-queue-check.test.mjs", "we:scripts/operations/__tests__/priority-sync.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a deterministic recovery test that compares the file bytes observed during admission with the… (from web-everything/web-everything#8392 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/land-prevention-card.mjs:424` — Add a deterministic recovery test that compares the file bytes observed during admission with the original validated bytes.
2. `we:scripts/operations/land-prevention-card.mjs:389` — A check:standards rule that refuses a template interpolation of a card path variable (rel, cardPath, entry.rel, card.rel) inside write(...) or PR text in we:scripts/operations/land-prevention-card.mjs unless it goes through shownPath.
3. `we:scripts/lib/card-queue-check.mjs:70` — Add a direct unit test of shownPath with a string that holds U+FFFD and no token, and with plain non-UTF-8 bytes and no token.
4. `we:scripts/operations/land-prevention-card.mjs:901` — The same check:standards rule: joined path lists inside write(...) in this file must be mapped through shownPath.
5. `we:scripts/operations/priority-sync.mjs:578` — Extend the same check:standards rule to scripts/operations/priority-sync*.mjs, so that a backlog file name in a message goes through shownPath.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8392@c160d70d3d7158cd86fa5280ee361815edb4d4ed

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
