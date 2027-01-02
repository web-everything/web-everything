---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/data/treemap.ts", "we:src/plateau/types/explorer/explorer.css", "we:src/plateau/types/explorer/features-view.ts", "we:src/plateau/data/data-screen.ts", "we:src/plateau/types/explorer/features-map.test.ts", "we:src/plateau/data/__tests__/treemap.test.mjs", "we:src/plateau/types/explorer/__tests__/features-view.test.mjs", "we:src/plateau/data/__tests__/data-screen.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a deterministic regression test containing both overflow boxes and real records with matching reserve… (from plateauapp/plateau-app#459 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/data/treemap.ts:41` — Add a deterministic regression test containing both overflow boxes and real records with matching reserved wording, asserting their visible and accessible names independently.
2. `we:src/plateau/types/explorer/explorer.css:159` — Add a browser regression test that emulates hover:none, activates a map box, and asserts that its repeated popover is not displayed.
3. `we:src/plateau/types/explorer/features-view.ts:335` — Add a mounted-view regression test asserting the explanation's text and position before the map after grouping changes and navigation.
4. `we:src/plateau/data/data-screen.ts:481` — Add cases to we:hosted-map.test.ts that open `/explorer` and `/explorer?view=list` on a hosted copy and assert that "By feature" is the current tab. For the class: a shared test over every data type with `sentViews` that asserts each view not listed falls back to the first.
5. `we:src/plateau/types/explorer/explorer.css:159` — Add a we:phone.spec.ts case with a touch context that taps a map box and asserts that no `we-record-treemap [popover]` is visible.
6. `we:src/plateau/types/explorer/features-map.test.ts:141` — Rename the test to what it asserts: changing the grouping goes back to the top level. A review lens that compares a test's title with its assertions whenever expected values change would catch the class; a script cannot decide it reliably.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#459@8e0b2384d06da4af63c600a17a83470e086256f5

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
