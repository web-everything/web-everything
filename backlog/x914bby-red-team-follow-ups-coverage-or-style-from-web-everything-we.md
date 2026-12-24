---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/detail-panel.vectors.ts"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#7972 (head a4d42749e)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7972 (reviewed head `a4d42749e6f6debdd8d201863122855570f437ef`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/detail-panel.vectors.ts:64` — (edge-case, degraded) Back cancellation can add a hidden history entry while passing both new Back cases.
   - Scenario: Open record 2, type 'new words', press browser Back, and keep editing. Running the existing addsAndGoesBack fault returns entriesAdded: 2 instead of 1, yet back-keep passes every observed key. The longer back-keep-adds-no-step sequence also passes with the extra entry. Neither case observes entriesAdded. Applying this fault only to keeping after Back leaves all 48 new cases passing. These cases should reject the added Forward entry, as DP-7 requires restoration without an extra step.
   - Class: coverage-or-style (basis: Reproduced through read-only Node execution of the new vectors and fixture. This demonstrates a conformance coverage gap; no production browser implementation was tested.)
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
