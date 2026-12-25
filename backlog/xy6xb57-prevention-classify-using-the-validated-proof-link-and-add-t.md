---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/brief/report-format.mjs", "we:src/plateau/types/brief/reports-views.ts", "we:src/plateau/types/brief/report-page.ts", "we:src/plateau/types/brief/reports.test.ts", "we:src/plateau/types/brief/__tests__/report-format.test.mjs", "we:src/plateau/types/brief/__tests__/reports-views.test.mjs", "we:src/plateau/types/brief/__tests__/report-page.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Classify using the validated proof link and add the named invalid-address regression test to the required… (from plateauapp/plateau-app#331 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/brief/report-format.mjs:115` — Classify using the validated proof link and add the named invalid-address regression test to the required reports suite.
2. `we:src/plateau/types/brief/reports-views.ts:243` — Use when(report) in fillSide and require a parameterized metadata-rendering test across latest, narrow archive, and wide archive views.
3. `we:src/plateau/types/brief/report-page.ts` — Persist counting-disclosure state with a stable report key and add the named snapshot-update regression test.
4. `we:src/plateau/types/brief/reports.test.ts` — Require table-driven regression cases that vary each comparability condition independently while holding the others valid.
5. `we:src/plateau/types/brief/reports.test.ts` — Add a required parameterized pairing test with explicit row-membership assertions for route, viewport, and theme differences.
6. `we:src/plateau/types/brief/reports.test.ts` — Require populated and absent-value cases for each promised metadata group in the reports rendering suite.
7. `we:src/plateau/types/brief/report-format.mjs:160` — Add a named test in we:src/plateau/types/brief/reports.test.ts with a sent copy that has a removal whose entry is still present, asserting that the reason is shown and the entry text is not. Drop entries that a removal names once the standard fixes the reference member.
8. `we:src/plateau/types/brief/report-page.ts:52` — Add a lint rule that every h('a', …) with target '_blank' carries rel 'noopener noreferrer', or export one shared external-link helper with one test.
9. `we:src/plateau/types/brief/report-page.ts:142` — Add a lint rule that refuses indexing a plain object literal typed Record<string, …> with a non-literal key, requiring a Map or Object.hasOwn. Add a test with the id 'constructor'.
10. `we:src/plateau/types/brief/report-format.mjs:96` — Refuse a picture address whose path contains %2f or %5c, and add both to the existing 'takes an address as allowed only under the listed one' test.
11. `we:src/plateau/types/brief/report-format.mjs:144` — Add parameterized regression cases independently varying sources, counting method, and duration, with explicit comparison-output assertions.
12. `we:src/plateau/types/brief/report-page.ts` — Add parameterized matching and mismatching metadata cases that assert picture membership within each .rep-pics row.
13. `we:src/plateau/types/brief/reports-views.ts` — Add a parameterized rendering test asserting supplied period and attribution in latest, narrow earlier, and wide earlier views.
14. `we:src/plateau/types/brief/report-format.mjs` — Use the validated proof link for classification and add table-driven tests asserting rejected proof addresses never produce usable entries.
15. `we:src/plateau/types/brief/reports.test.ts` — Add named parameterized cases for different sources and different durations, each asserting no comparison bars and an explicit not-compared message.
16. `we:src/plateau/types/brief/reports.test.ts` — Add named parameterized pairing tests that vary route, viewport, and theme independently and assert separate rows, alongside a matching pair asserted within one row.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#331@f8f5d6eac101bc9b43a7275ed17aa01b00a1d59b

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
