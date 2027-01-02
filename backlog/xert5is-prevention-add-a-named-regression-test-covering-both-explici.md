---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/behaviours.vectors.test.ts", "we:conformance-vectors/behaviours-harness-contract.md", "we:src/_includes/plug-descriptions/customattribute.njk"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a named regression test covering both explicit and omitted matchers for distinct equal object… (from web-everything/web-everything#8359 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/behaviours.vectors.test.ts:22` — Add a named regression test covering both explicit and omitted matchers for distinct equal objects, and run it in CI.
2. `we:conformance-vectors/behaviours-harness-contract.md:76` — Add or identify a CI regression test that delivers the change only during put-back and asserts the complete net result.
3. `we:src/_includes/plug-descriptions/customattribute.njk:36` — Run executable tests against the displayed example classes in CI, asserting cleanup after attribute removal and correct behavior after reconnection.
4. `we:src/_includes/plug-descriptions/customattribute.njk:174` — Add a test that extracts the script blocks of the plug description pages and runs them against a small CustomAttribute stub: connect, change, remove the attribute (ownerElement then null), and assert that nothing throws and that the listener and title are gone.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8359@1d74d8f54d8824f12a47a1424d1486de5235f8d8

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
