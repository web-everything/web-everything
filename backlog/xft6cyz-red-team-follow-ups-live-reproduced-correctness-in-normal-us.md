---
kind: story
size: 2
status: open
scope: ["we:scripts/readiness/needs-git-route.mjs"]
dateOpened: "2026-12-05"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7792 (head 9f164090d)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7792 (reviewed head `9f164090dd1dff8caa8a7f60ce4a2842177c6d5e`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/readiness/needs-git-route.mjs:240` — (failing-input, degraded) Numeric array indexing incorrectly forces git-free tests to local execution
   - Scenario: Select we:pure.test.mjs containing: import assert from "node:assert/strict"; const values = [42]; assert.equal(values[0], 42);. selectionUnproven returns true because NumericLiteral is excluded from literal(), so values[0] triggers unproven-computed-loader. Tracked execution consequently refuses remote admission with bundle-local, despite there being no loader or Git dependency. Changing only values[0] to values["0"] returns false. Ordinary numeric indexing should preserve remote eligibility.
   - Class: live-reproduced (basis: Executed the source successfully in Node and probed the actual selectionUnproven function using TypeScript 5.9.3 through loadParser and an in-memory reader. Observed true for numeric indexing and false for the equivalent string index; the empty-module control also returned false.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break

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
