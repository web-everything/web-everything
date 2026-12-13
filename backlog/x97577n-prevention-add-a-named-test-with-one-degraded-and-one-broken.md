---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/drain-red-team-evidence.mjs", "we:scripts/lib/__tests__/drain-red-team-evidence.test.mjs"]
dateOpened: "2026-12-13"
tags: []
---

# Prevention — Add a named test with one degraded and one broken confirmed break, sorted so the degraded one com… (from web-everything/web-everything#7846 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/drain-red-team-evidence.mjs:886` — Add a named test with one degraded and one broken confirmed break, sorted so the degraded one comes first, asserting the send-back reason names the broken one. Then rank fallback entries by impact (sealed key field 1, or `impactIfUnfixed`).
2. `we:scripts/lib/drain-red-team-evidence.mjs:908` — Extend HT15 to assert that `standingRuling` reaches the reader, and add an HT13 case with one send-back finding plus one unsealed held entry that expects no `+1 more`.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7846@60c6e27c965bba0fc31256af7b7a240bae184100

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
