---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/sessions/views.ts", "we:src/plateau/types/alerts/moves.test.ts", "we:src/plateau/types/services/moves.test.ts", "we:src/plateau/types/alerts/sheets/details.ts", "we:src/plateau/types/sessions/__tests__/views.test.mjs", "we:src/plateau/types/alerts/sheets/__tests__/details.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a parameterized CI test covering empty and pool-only snapshots with partial and stale readings, asser… (from plateauapp/plateau-app#403 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/sessions/views.ts:80` — Add a parameterized CI test covering empty and pool-only snapshots with partial and stale readings, asserting the visible qualifications.
2. `we:src/plateau/types/alerts/moves.test.ts:144` — Gate the drill-down mapping with a named regression test using at least seven kinds and alerts inside and outside the 24-hour window.
3. `we:src/plateau/types/services/moves.test.ts:14` — Parameterize a CI regression test over exact and lower-bound failure counts and assert both said and ask text.
4. `we:src/plateau/types/alerts/sheets/details.ts:86` — Move the 'followed' helper of we:opens.test.ts into one shared test that mounts every view of the four pages, follows each list link and compares its number with the length of the list, with a fixture of two kinds in one group and a pool without listed workspaces.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#403@a324237a561f6535624341c07a6de79d22020fb2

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
