---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/plan/plan.css", "we:src/plateau/view-docs/render.test.ts", "we:src/plateau/types/schedule/schedule.css", "we:src/plateau/types/plan/plan.test.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a required browser test at 390, 600, and 959 px that checks every figure has a visible, unclipped ren… (from plateauapp/plateau-app#338 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/plan/plan.css:82` — Add a required browser test at 390, 600, and 959 px that checks every figure has a visible, unclipped rendered area.
2. `we:src/plateau/view-docs/render.test.ts:50` — Extend the required renderer test with explicit fixtures and assertions that each job appears in its promised result group.
3. `we:src/plateau/types/schedule/schedule.css:19` — Add a browser case to we:tests/e2e/phone.spec.ts that opens Schedule and the Forecast view at 390 px and 959 px and asserts every tile in `.sc-totals` and `.plan-figures` has a visible box larger than 1x1. A cheaper deterministic version is a unit test that requires each opt-out class to be both set by its view and present in its stylesheet with the `.pl-tile--extra` override.
4. `we:src/plateau/types/plan/plan.test.ts:180` — Add a deterministic browser test at the stated widths asserting that every forecast and Schedule total tile has visible, unclipped rendered bounds.
5. `we:src/plateau/types/plan/plan.css:83` — Add browser tests to the required test gate that assert every expected figure has visible, unclipped bounds at the relevant viewport widths.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#338@bbe6ab3ef697cb7b8d512ad8a3907a1d508f9d74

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
