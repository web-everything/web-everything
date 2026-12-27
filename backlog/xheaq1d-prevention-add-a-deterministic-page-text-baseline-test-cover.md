---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/fold-pages.test.ts", "we:src/plateau/data/chart-parts.test.ts", "we:src/plateau/data/ui.ts", "we:src/plateau/data/__tests__/ui.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add a deterministic page-text baseline test covering the claimed pages and widths, including opened discl… (from plateauapp/plateau-app#378 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/fold-pages.test.ts:36` — Add a deterministic page-text baseline test covering the claimed pages and widths, including opened disclosures.
2. `we:src/plateau/data/chart-parts.test.ts:27` — Capture the compared browser screenshots in a named visual regression gate with explicit tolerances for accepted differences.
3. `we:src/plateau/data/ui.ts:477` — A repository test that draws every registered view from its sample and lists table cells that are empty without data-missing, so each exception has to be named explicitly.
4. `we:src/plateau/fold-pages.test.ts:37` — Commit the page-words comparison as a script or test that runs when the Frontier UI commit in we:deploy.yml changes, and fails on any difference in words that is not listed.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#378@a9e48f0a5be36af3c00f0d07f5382af4030ab2ac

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
