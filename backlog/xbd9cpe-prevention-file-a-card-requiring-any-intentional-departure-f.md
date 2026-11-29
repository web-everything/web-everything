---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/scan-public-git-identities.mjs", "we:scripts/__tests__/scan-public-git-identities.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — File a card requiring any intentional departure from a prep contract sentence to amend that sente… (from web-everything/web-everything#7639 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/scan-public-git-identities.mjs:119` — File a card requiring any intentional departure from a prep contract sentence to amend that sentence in the same change, with a review check that maps each contract sentence to a test asserting it in the same direction.
2. `we:scripts/scan-public-git-identities.mjs:96` — File a card for a changed-lines mutation check on new scripts that flags refusal branches no test reddens; meanwhile add a continued-author fixture and assert `options.timeout <= 5000`.
3. `we:scripts/__tests__/scan-public-git-identities.test.mjs:223` — File a card for a lint or shared test helper that sets a generous floor on fixture subprocess timeouts, keeping tight limits only where elapsed time is the thing under test.
4. `we:scripts/scan-public-git-identities.mjs:96` — File an item for a review lens: each duplicated guard needs a test that bypasses the outer layer, or the unreachable copy is removed.
5. `we:scripts/scan-public-git-identities.mjs` — File an item: add a case with status 0, valid stdout and an error set, expecting operational-error.
6. `we:scripts/scan-public-git-identities.mjs:196` — File an item: require --repo to equal the resolved top level or git directory (or pass an explicit --git-dir), with a test that a subdirectory is refused.
7. `we:scripts/scan-public-git-identities.mjs:269` — File an item: any consumer must check that matches is empty, backed by a consumer test; or give complete-with-matches a distinct exit code.
8. `we:scripts/scan-public-git-identities.mjs:82` — File an item: trim trailing horizontal whitespace on trailer values and include the commit OID in invalid-commit refusals, with a test for both.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7639@cd801dcc7d1a9ccf2c31d909c75b31f2479de2f5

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
