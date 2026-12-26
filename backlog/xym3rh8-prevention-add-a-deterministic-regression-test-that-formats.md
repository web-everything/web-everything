---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/deploy-security.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic regression test that formats the returned result objects as assertion diagnos… (from web-everything/web-everything#8102 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/deploy-security.test.mjs:2289` — Add a deterministic regression test that formats the returned result objects as assertion diagnostics and verifies that injected sentinel contents are absent.
2. `we:scripts/__tests__/deploy-security.test.mjs:2635` — Include REGISTRY in a deterministic argument-validation matrix covering every stand-in that promises exact argument matching.
3. `we:scripts/__tests__/deploy-security.test.mjs:2231` — Add a named test in the publishing block that runs `runScript` with a small script printing and writing a made-up value, and `onPacked` with a step that adds an entry. Assert that the serialised result holds 'other text' or '?' and never the made-up value. This is a deterministic gate in the existing suite.
4. `we:scripts/__tests__/deploy-security.test.mjs:2633` — Add `REGISTRY` with `NEWEST_ASKED` to a stand-in test, with RUNNER_TEMP set, so that each stand-in is run with every argument changed in turn.
5. `we:scripts/__tests__/deploy-security.test.mjs:2632` — Include the registry in a shared, table-driven stand-in contract test that checks valid arguments and rejects argument mutations.
6. `we:scripts/__tests__/deploy-security.test.mjs:762` — Validate the count as a nonnegative integer token before conversion and add an empty-count case to the named malformed-record test, asserting the incomplete-call marker.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8102@448783605cdef7812e8eb1c4810a1476dde2a73c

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
