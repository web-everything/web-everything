---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/file-field.fixture.ts"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8249 (head b0be50f62)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8249 (reviewed head `b0be50f6299971c25e6b9aba970abff39e5b13a8`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/file-field.fixture.ts:124` — (failing-input, degraded) The size matcher accepts the suffix of scientific notation as a different quantity.
   - Scenario: For size-is-rounded-down, with max-size 5999999 and wide.pdf of 7000000 bytes, error text 'wide.pdf: maximum 1e+5 MB' passes the new size checks. A Node probe reproduced holds('1e+5 MB', '5999999 B') returning true: the regex treats the exponent's trailing '5 MB' as a standalone size. The noText check for '6 MB' also passes. This incorrectly accepts a stated limit of 100000 MB; scientific notation must not be matched by its exponent suffix.
   - Class: coverage-or-style (basis: The reproduced defect weakens the test-only conformance oracle. No production driver using this helper was established.)
   - Claude's re-check: demonstrated break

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
