---
bornAs: xaibdqp
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/review-set-label.mjs", "we:scripts/__tests__/review-set-label.test.mjs"]
dateOpened: "2026-09-27"
tags: []
---

# File the prevention guard(s) owed by chalbert/web-everything#2807's independent review

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/review-set-label.mjs:695` — Use `payload?.error || ghErr(e, 'file-item failed')` (truthiness) for optional human-facing string fallbacks so an empty string can never silently win over the fallback; no existing lint enforces this distinction.

Idempotency key (do not edit): approval-prevention-key:chalbert/web-everything#2807@e68006cf49e8e747c7e1fdd9c39520b35e58e86c

## Done when

1. **Executable** — TODO: a command that fails before this item lands and passes after.

## Resolved 2026-12-24 (backlog review)

Done: the filing call moved to we:scripts/operations/land-prevention-card.mjs, whose file-item error fallbacks use the truthiness form asked for.

## Reopened 2026-12-25 (review of the close)

Still missing: a case in we:scripts/operations/__tests__/land-prevention-card.test.mjs for an empty error string and no card path.
