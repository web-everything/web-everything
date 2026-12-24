---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/disclosure.vectors.ts"]
dateOpened: "2026-12-23"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#7953 (head 40de0c547)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7953 (reviewed head `40de0c54738166432202861157351d98da1d5268`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/disclosure.vectors.ts:58` — (edge-case, degraded) Count vectors reject the localized digits required by the shared rules
   - Scenario: Run disclosure/count/shown-of under an ancestor with lang="ar-EG", using its supplied summary="Jobs", count="12", shown="3". A conforming localized accessible name is "Jobs ٣ من ١٢". The nameInOrder observation stops at the missing ASCII "3" and returns only ["Jobs"], failing the expected list. The harness should establish a matching language fixture or compare localized number strings.
   - Class: correctness-in-normal-use (basis: The shared plain-part rules adopt RV-11, which requires numbers in the nearest lang's form; the harness establishes no language. A read-only Node probe verified the Arabic digits using Intl.NumberFormat("ar-EG") and confirmed failure against the shipped expectation.)
   - Also class: coverage-or-style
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
