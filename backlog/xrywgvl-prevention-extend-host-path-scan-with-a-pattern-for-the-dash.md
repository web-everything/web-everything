---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/host-path-baseline.json"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Extend host-path-scan with a pattern for the dash-encoded '-(Users|home)-name-' form and for slas… (from web-everything/web-everything#7721 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/host-path-baseline.json:1` — Extend host-path-scan with a pattern for the dash-encoded '-(Users|home)-<name>-' form and for slashless '/(Users|home)/<name>' ending at a quote, bracket or end of token, still subject to PLACEHOLDER_NAMES. Add named cases to the host-path-scan tests for both shapes.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7721@4fb1793655408887b8696857f367b3ac48066667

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
