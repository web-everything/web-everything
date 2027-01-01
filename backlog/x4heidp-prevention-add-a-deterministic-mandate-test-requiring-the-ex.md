---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/jury-core.mjs", "we:scripts/lib/review-core.mjs", "we:scripts/lib/__tests__/jury-core.test.mjs", "we:scripts/lib/__tests__/review-core.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic mandate test requiring the exception to depend on newly permitted behavior, w… (from web-everything/web-everything#8281 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/jury-core.mjs:2653` — Add a deterministic mandate test requiring the exception to depend on newly permitted behavior, with a contrasting strengthened-check scenario; retain the ordinary baseline comparison for unchanged gaps.
2. `we:scripts/lib/jury-core.mjs:2651` — Add the phrases 'A way in that this change opens goes back also when it is small or unlikely' and 'A check that this change adds or rewrites, and that lets through what it is there to stop, is such a way in' to PROMISED in we:send-back-text.test.mjs, which already checks every seat including round 2.
3. `we:scripts/lib/review-core.mjs:1251` — Assert the independence sentence for every validator seat in we:send-back-text.test.mjs, or add a golden fixture of the validator mandate.
4. `we:scripts/lib/jury-core.mjs:2653` — Add a deterministic mandate assertion rejecting unconditional baseline booleans for rewritten guards, backed by a named partial-repair classification case.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8281@183efacfdd55891febd3fdc90959c224a68c9cbb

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
