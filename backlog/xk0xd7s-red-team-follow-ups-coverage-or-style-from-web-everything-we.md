---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/file-field.fixture.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8234 (head 02770bfb7)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8234 (reviewed head `02770bfb7ad44cdbcece913ee8fe8b33b2f7c2e6`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/file-field.fixture.ts:170` — (edge-case, degraded) The reference matcher rejects valid uppercase MIME specifiers.
   - Scenario: Render with accept="APPLICATION/PDF", then choose report.pdf with type="application/pdf" and size=1000. The model's fitsKind returns false; accept="application/pdf" returns true for the same file. MIME matching must be case-insensitive, so both should accept it. The wildcard branch likewise rejects accept="IMAGE/*" for image/png. Existing vectors cover uppercase filename extensions but omit uppercase MIME tokens, allowing this incorrect matcher to pass.
   - Class: coverage-or-style (basis: A read-only Node probe executed the matcher body with TypeScript annotations removed and reproduced the rejection. This affects the conformance model and missing cases; the PR explicitly ships no component implementation, so no deployed runtime failure is claimed.)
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
