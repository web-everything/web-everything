---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/verdict-ledger.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#7645 (head e2d6b4c4b)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7645 (reviewed head `e2d6b4c4b76313faeaee879d2b29155e7879aacd`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/verdict-ledger.mjs:667` — (edge-case, degraded) Both builders silently discard non-enumerable own origin fields before validation.
   - Scenario: Create valid label-input arguments, then call Object.defineProperty(args, 'originReasonCodes', {value:null}). buildLedgerEvent(args) succeeds and drops the field, although serializeLedgerEvent(args) correctly refuses it. Likewise, a valid verdict argument object with a non-enumerable originReasonCodes property succeeds through buildVerdictRecord. Rest destructuring removes these properties before the new checks, allowing invalid inputs to become appendable records. The documented own-key write contract requires both builders to throw TypeError before field selection.
   - Class: live-reproduced (basis: A Node probe executed the actual builders and serializers: both builders accepted the non-enumerable inputs, while equivalent enumerable inputs threw. The unrelated review-escalation import was stubbed because markdown-it is unavailable; its functions were not called.)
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
