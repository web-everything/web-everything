---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/heavy-cache.mjs", "we:scripts/lib/__tests__/pr-list-paged-delta.test.mjs", "we:scripts/lib/__tests__/heavy-cache.test.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Prevention — Add a heavy-cache test that makes the dirty marker unreadable (for example a directory at the mar… (from web-everything/web-everything#7511 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/heavy-cache.mjs:78` — Add a heavy-cache test that makes the dirty marker unreadable (for example a directory at the marker path) and asserts the store loads empty. Alternatively, give `latestDirtyMs` a strict mode that returns Infinity on a non-ENOENT error. The strict mode would be the cheaper durable guard.
2. `we:scripts/lib/__tests__/pr-list-paged-delta.test.mjs:151` — Add a hermetic assertion that `we:scripts/settings/pr-list-paging.json` yields valid non-null `loadBounds` through `resolvePrListPaging()`. That guards the config that makes reuse possible. Keep the live run as a recorded manual step.
3. `we:scripts/lib/heavy-cache.mjs:96` — File a card for an HMAC or content-hash field in the store, or document the trust boundary of the snapshot dir in `we:scripts/lib/heavy-cache.mjs`.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7511@a6fb564dc9da232bf52e4f5830becfc6d38ea1dd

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
