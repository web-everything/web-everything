---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/forge-share.mjs", "we:scripts/lib/trim-log.mjs", "we:scripts/lib/__tests__/forge-share.test.mjs", "we:scripts/lib/__tests__/trim-log.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic test with per-field getter counters and assert exactly one access for every k… (from web-everything/web-everything#8097 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/forge-share.mjs:183` — Add a deterministic test with per-field getter counters and assert exactly one access for every known resource field.
2. `we:scripts/lib/trim-log.mjs:50` — Add a Linux test using a set-group parent directory that asserts the temporary directory retains set-group and the replacement log retains the expected group and permissions.
3. `we:scripts/lib/forge-share.mjs:183` — Record reads in an array in the existing proxy test and assert the sorted array equals the six keys exactly once each. For the class: a review-gate step that requires a named test for each 'once', 'only' or 'never' in an added comment.
4. `we:scripts/lib/trim-log.mjs:49` — Add a test that sets the set-group bit on the parent folder and asserts that the mode passed to chmodSync for the new folder keeps the bits lstat reported, by hooking chmodSync and lstatSync so it holds on both systems. For the class: the same review-gate step that asks for a named test for each guarantee in an added comment.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8097@bf0ec6c5a6c201aa988a6e870b8f260257b7122a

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
