---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router-example/route-view.mjs", "we:src/_includes/block-descriptions/router-example/__tests__/route-view.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add two named cases to we:tests/interaction/router-example.spec.ts: the guard navigates to a page… (from web-everything/web-everything#8197 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/router-example/route-view.mjs:231` — Add two named cases to we:tests/interaction/router-example.spec.ts: the guard navigates to a page that is still loading, answers false, and a later download must start that page's visit again; and the guard downloads, moves the view, navigates by itself and answers true, with exactly one loader run for the new page. As a gate for the class, run a mutation check over the conditions changed in we:src/_includes/block-descriptions/router-example/route-view.mjs and fail on a surviving mutant.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8197@817094d8dc44fe428ef000ad266f51153252a6a7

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
