---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/red-team-run-result.mjs", "we:scripts/lib/__tests__/red-team-run-result.test.mjs"]
dateOpened: "2026-12-11"
tags: []
---

# Prevention — Record truncation explicitly instead of inferring it from length: carry a clipped bit through sea… (from web-everything/web-everything#7818 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/red-team-run-result.mjs:56` — Record truncation explicitly instead of inferring it from length: carry a clipped bit through sealedBreakKeys and the posted render, or fail closed when the clipped length before flattening hit MAX_TEXT. Add a whitespace-padded 600+ category row to the 'stored-finding predicate refuses everything the seal-key check refuses' parity table, asserting that the seal-key verdict equals the raw verdict.
2. `(no file cited)` — Add a named live-proof check (a script, or a required PR-body section that a write-gate validates). It should record #7526's initial retry state, the dispatched head (must equal 8e057d46) and a provider-round count of exactly 1 across repeated daemon ticks, and stop the draft->ready transition if any is missing.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7818@c322a61188723ee068fa449132554a3ef237717f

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
