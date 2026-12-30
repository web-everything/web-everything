---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/stepper.fixture.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8214 (head aa14115fc)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8214 (reviewed head `aa14115fca464d3ab3eaacbb5f9355a84913314d`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/stepper.fixture.ts:515` — (edge-case, degraded) Redraw matching merges duplicate step names
   - Scenario: Render a and b both named 'Same', followed by c named 'Review'. Press Next once, then swap them for x and y named 'Same' and z named 'Review'. The new swap branch selects x and marks both x and y done. ST-7 requires matching duplicate names in order: y should remain current and only x should be done.
   - Class: live-reproduced (basis: A read-only Node probe executed the actual swap branch with TypeScript annotations removed and faults disabled. It returned current x, done x/y and focus step:x instead of current y, done x and focus step:y. This reproduces a reference-model defect.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/stepper.fixture.ts:518` — (edge-case, degraded) A shorter redraw can leave existing steps without a current step
   - Scenario: Advance through Account, Address and Payment until Payment is current, then swap all three for one newly named Replacement step x. The model leaves current and focus null despite x remaining counted. ST-7 requires selecting the preceding available step when the former current position has no replacement, so x should be shown and receive the focus previously inside Payment.
   - Class: live-reproduced (basis: A read-only Node probe executed the actual swap branch with faults disabled. The result contained counted step x but current null and focused null. The fallback searches only surviving old names and never selects the newly named remaining step.)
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
