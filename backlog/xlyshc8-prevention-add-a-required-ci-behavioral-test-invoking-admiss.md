---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/alpha-workflows.test.mjs", "we:.github/workflows/deploy-alpha.yml"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a required CI behavioral test invoking admission with an unrelated label and asserting refusal, and r… (from plateauapp/plateau-app#332 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/alpha-workflows.test.mjs:34` — Add a required CI behavioral test invoking admission with an unrelated label and asserting refusal, and reference it alongside this guarantee.
2. `we:.github/workflows/deploy-alpha.yml:46` — Add a deterministic regression named 'admission independently rejects unrelated labels' that invokes admission without the workflow gate and asserts refusal; confirm that removing the script's label guard makes it fail.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#332@9a53ce545fb395da5ef5c29bfd79cac14c896b02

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
