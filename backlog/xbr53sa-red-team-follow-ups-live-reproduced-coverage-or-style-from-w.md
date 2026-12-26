---
kind: story
size: 2
status: open
scope: ["we:scripts/readiness/heavy-admission.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8074 (head 594bd751c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8074 (reviewed head `594bd751c7bc60040871f362a2151b104f6d38d3`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/readiness/heavy-admission.mjs:1015` — (edge-case, degraded) Credential warning filenames containing colon-space are truncated to a different path.
   - Scenario: The built-in client emits credential-warn with detail 'docs/plan: we:draft-token.md: high-entropy-password' for the valid filename 'docs/plan: we:draft-token.md'. Splitting at the first ': ' makes the saved detail 'docs/plan', pointing operators at a different, potentially nonexistent file. Preserve the complete filename while withholding the finding text, or withhold the ambiguous detail.
   - Class: live-reproduced (basis: A read-only, in-memory probe executed the actual manifestEntry/warnCredential producer and the PR's detailWord function. The producer emitted the complete filename and finding; detailWord returned 'docs/plan'. No files were written.)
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
