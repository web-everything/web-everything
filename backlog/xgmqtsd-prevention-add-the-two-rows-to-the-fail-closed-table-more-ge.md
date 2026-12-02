---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/repo-scan-tests.test.mjs"]
dateOpened: "2026-12-01"
tags: []
---

# Prevention — Add the two rows to the fail-closed table. More generally, require that each throw new Error('REP… (from web-everything/web-everything#7754 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/repo-scan-tests.test.mjs:196` — Add the two rows to the fail-closed table. More generally, require that each `throw new Error('REPO-SCAN-LIST-1: …')` site has a named test; a small check that counts throw sites against the table is a cheap gate.
2. `we:scripts/__tests__/repo-scan-tests.test.mjs:214` — Add fixtures for an outside target and for a target under another link or node_modules. A branch-coverage threshold on trackedTests would catch an unexercised guard branch.
3. `we:scripts/__tests__/repo-scan-tests.test.mjs:206` — Extend the 'buffer options' style assertion to the cat-file call (`expect(options.timeout).toBe(5000)`).
4. `we:scripts/__tests__/repo-scan-tests.test.mjs:203` — Add a fixture test: link the indexed path to a gitignored directory, materialize an identical copy, and assert that the copy is still listed. More generally, add a review lens or mutation check: every early-return guard comment of the form 'X cannot account for…' needs a test that goes red when that clause is removed.
5. `we:scripts/__tests__/repo-scan-tests.test.mjs:202` — Add deterministic eligibility-boundary tests and verify that removing the canonical-target eligibility check makes those named tests fail.
6. `we:scripts/__tests__/repo-scan-tests.test.mjs` — Add a deterministic isolation test with conflicting ambient configuration and verify that weakening the environment isolation makes it fail.
7. `we:scripts/__tests__/repo-scan-tests.test.mjs` — Add a deterministic isolation regression test with hostile host configuration and hooks, asserting the fixture succeeds without invoking those hooks or adopting host identity.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7754@b7a881bd0ae6734c7b67f931926d2094b8ccfea4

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
