---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/record-trend.fixture.ts", "we:conformance-vectors/__tests__/record-treemap.fixture.ts"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8150 (head ec60e8406)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8150 (reviewed head `ec60e84061ba7139bc66973fb617776891a5865d`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/record-trend.fixture.ts:210` — (failing-input, degraded) Localized small numbers round to zero while the models report that they do not.
   - Scenario: Add lang: 'de' to last/a-small-number-is-not-zero, keeping values [1, 0.0004]. The model formats the last reading as '0' through toLocaleString, but returns readsZero: false, so the existing assertions still pass. The treemap model has the same discrepancy. Both should preserve a nonzero representation and derive readsZero from the formatted output.
   - Class: coverage-or-style (basis: Reproduced directly in both new formatting paths. This affects the test models and their claimed regression protection; no production renderer failure was established.)
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/record-treemap.fixture.ts:325` — (edge-case, degraded) A malformed link address throws instead of producing a refused link.
   - Scenario: Set links[0] to 'http://[' in links/a-box-that-opens-nothing-is-its-link and call runVector. The unguarded URL constructor throws TypeError: Invalid URL, aborting observation of the map. Under RV-6 and RV-8, the address should leave a plain box and a row explaining that the link is not allowed.
   - Class: coverage-or-style (basis: Reproduced in the newly introduced reference-model resolver. Existing refusal cases cover parseable forbidden schemes and credentials, but omit an address that cannot be parsed. No production renderer failure was established.)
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
