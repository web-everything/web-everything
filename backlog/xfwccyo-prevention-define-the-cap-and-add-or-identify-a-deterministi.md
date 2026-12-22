---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/__tests__/ci-secrets.test.mjs"]
dateOpened: "2026-12-21"
tags: []
---

# Prevention — Define the cap and add or identify a deterministic CI size check, naming it explicitly in Accepta… (from web-everything/web-everything#7903 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `(no file cited)` — Define the cap and add or identify a deterministic CI size check, naming it explicitly in Acceptance.
2. `we:scripts/ci/__tests__/ci-secrets.test.mjs:10` — Add a test that FILES contains 'we:ci.yml', alongside the existing ALLOWED pin. For the class, add a check:standards lint that flags `it.each(<identifier>)` over a list variable when the file never asserts that the list is non-empty.
3. `(no file cited)` — Define the threshold in a deterministic diff-size gate and reference that named check in Acceptance.
4. `(cited file withheld: not a plain path)` — Add an Acceptance validation gate requiring each guarantee to identify a named test or process check and its pass criterion, including the size threshold.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7903@3109b96259310b6ac6fbd7264ff5a31775071735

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
