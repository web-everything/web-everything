---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/explorer/budget.ts", "we:src/plateau/types/explorer/budget.test.ts", "we:tools/live-adapters/adapters/explorer.mjs", "we:tools/live-adapters/projects.mjs", "we:src/plateau/types/explorer/__tests__/budget.test.mjs", "we:tools/live-adapters/adapters/__tests__/explorer.test.mjs", "we:tools/live-adapters/__tests__/projects.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add deterministic boundary tests for completeSince, including active incomplete days and a partially cove… (from plateauapp/plateau-app#351 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/explorer/budget.ts:120` — Add deterministic boundary tests for completeSince, including active incomplete days and a partially covered historical week, to the Vitest gate.
2. `we:src/plateau/types/explorer/budget.test.ts` — Gate the view with an exact ordered-ID regression test whose fixture distinguishes period new tokens from lifetime usage and cache reads.
3. `we:tools/live-adapters/adapters/explorer.mjs:79` — Add a persisted-state migration regression test to the adapter's Vitest gate, asserting corrected totals rather than merely successful restoration.
4. `we:tools/live-adapters/adapters/explorer.mjs:355` — Check the resulting name in we:tools/live-adapters/projects.mjs (refuse the home folder in nameOf, and never add the account name to `names`), with named cases in we:scripts/live-projects.test.mjs for a home-folder worktree, a repository named like the account, and a gone folder under home.
5. `we:tools/live-adapters/projects.mjs:76` — A named case in we:scripts/live-projects.test.mjs that passes an in-memory `lib` with /Users/sample/.git/config and expects 'Other folders' for /Users/sample/plain. For the class: a mutation check over changed guard conditions in tools/live-adapters.
6. `we:tools/live-adapters/adapters/explorer.mjs:80` — A named case in we:scripts/live-adapter-explorer.test.mjs that restores a kept Codex row with `total` and no `totalKind` and expects the log to be read again. For the class: a gate that asks for a ROWS change or a restore test when we:explorer-read.mjs changes what a row holds.
7. `we:src/plateau/types/explorer/budget.test.ts` — Add a deterministic test named 'suppresses forecasts until all three preceding days are read', with sufficient activity and completeness boundaries on either side of the cutoff.
8. `we:src/plateau/types/explorer/budget.test.ts` — Add a deterministic test named 'shows the five largest sessions by new tokens within the selected period', asserting ordered session IDs from fixtures whose lifetime, cache, and period rankings differ.
9. `we:tools/live-adapters/adapters/explorer.mjs:80` — Add a deterministic adapter test named 'rereads restored Codex totals without totalKind', restoring an inflated legacy row and asserting the corrected emitted token totals.
10. `we:tools/live-adapters/projects.mjs:100` — Add a deterministic regression test pairing an existing non-repository name collision with a genuinely deleted repository path, and gate path-based inference on the intended existence distinction.
11. `we:src/plateau/types/explorer/budget.test.ts` — Gate with named boundary tests for incomplete readings despite three active days, completeSince at and after the cutoff, and exactly one versus two active days.
12. `we:src/plateau/types/explorer/budget.test.ts` — Add a named deterministic test with at least six sessions whose lifetime, cached-token, and selected-period new-token rankings differ; assert the exact five displayed IDs and amounts for both periods.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#351@2897f548bdaa5436fc7dbf7dada22b66ba797d7a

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
