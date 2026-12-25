---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tests/e2e/phone.spec.ts", "we:src/plateau/types/capacity/views.ts", "we:src/plateau/phone-frame.test.ts", "we:src/plateau/data/sheet.ts", "we:src/plateau/data/find.ts", "we:src/plateau/shell.ts", "we:src/plateau/types/capacity/__tests__/views.test.mjs", "we:src/plateau/data/__tests__/sheet.test.mjs", "we:src/plateau/data/__tests__/find.test.mjs", "we:src/plateau/__tests__/shell.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add the three proposed browser tests to the required phone test gate, asserting element positions, render… (from plateauapp/plateau-app#330 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tests/e2e/phone.spec.ts:264` — Add the three proposed browser tests to the required phone test gate, asserting element positions, rendered text sizes, and table bounds.
2. `we:src/plateau/types/capacity/views.ts:206` — Gate the calculation with a deterministic fixture test containing competing intervals, including a previous-day interval and a no-hit case.
3. `we:src/plateau/phone-frame.test.ts:328` — Require an overflowing wide-screen case and a narrow-to-wide transition case; retain desktop screenshot comparisons as a named automated gate.
4. `we:src/plateau/data/sheet.ts:12` — Add a deterministic standalone helper test covering both uncancelled fallback and cancelled delegated closure.
5. `we:src/plateau/data/find.ts:180` — Add a real-pointer browser test with an observable control beneath the backdrop and require it in the phone test gate.
6. `we:src/plateau/shell.ts:578` — Add a case to 'a page’s views on a phone' in we:src/plateau/phone-frame.test.ts that opens the sheet, calls the screen context's redraw(), and asserts that history.state has no plMenu and nothing is inert. For the whole class, run a mutation check on changed lines of we:src/plateau/shell.ts in CI.
7. `we:tests/e2e/phone.spec.ts:329` — Add a deterministic stylesheet check, for example in we:src/plateau/data/styles.test.ts, that rejects any font size under 13px not written as var(--pl-small, …). In the e2e check(), also measure the computed size of visible text and flag tables wider than their panel, and add the spend page to the 320 px list.
8. `we:tests/e2e/phone.spec.ts:264` — Add the named browser checks to the required phone test gate, including 320 px and rendered SVG text sizes.
9. `we:src/plateau/types/capacity/views.ts:206` — Require a deterministic competing-candidate test for derived extrema, alongside accepted rendering fixtures.
10. `we:src/plateau/phone-frame.test.ts:328` — Gate tab placement with a parameterized narrow/wide × fitting/overflowing test matrix.
11. `we:src/plateau/data/sheet.ts:9` — Add deterministic standalone and focus tests plus a browser backdrop test with an underlying activation counter.
12. `we:src/plateau/types/capacity/views.ts:206` — Add a deterministic capacity-view regression test with competing durations, a longer non-at-limit interval, and an empty at-limit set; require it in CI.
13. `we:tests/e2e/phone.spec.ts:267` — Gate CI on browser assertions for rendered text size, table bounds at 320 pixels, and primary-content positions on each named page, including SVG scaling where applicable.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#330@f1bf90a1694d6f5d9da478683510c33aeec89d4a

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
