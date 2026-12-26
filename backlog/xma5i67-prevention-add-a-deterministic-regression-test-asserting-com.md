---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/constellation-boundary.test.mjs", "we:scripts/lib/constellation-boundary.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic regression test asserting complete expected edges for representative inputs e… (from web-everything/web-everything#8101 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/constellation-boundary.test.mjs:695` — Add a deterministic regression test asserting complete expected edges for representative inputs exercising both changed paths, alongside the allocation assertions.
2. `we:scripts/lib/constellation-boundary.mjs:385` — Add a testCodeInUse case where only the text-pattern reader sees the import (for example import-like text inside a string), with at least two block comments and two line comments before the path, and assert that the test file counts as used. A mutation run over the changed lines of guard modules would catch the whole class.
3. `we:scripts/lib/constellation-boundary.mjs:341` — Add a collectEdges case with an own setTimeout, two imports before setTimeout('retry'), and an assertion that no code edge is given. A mutation run over the changed lines of guard modules would also catch it.
4. `we:scripts/lib/__tests__/constellation-boundary.test.mjs:695` — Add a deterministic regression test asserting expected collected findings alongside the enumeration bounds.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8101@510202e8d54d065852d241f0c82e2b43eac1c782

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
