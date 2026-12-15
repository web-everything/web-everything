---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/codex-model-routing.test.mjs", "we:scripts/lib/codex-model-routing.mjs"]
dateOpened: "2026-12-15"
tags: []
---

# Prevention — Add a catalogue-consistency test asserting every catalogue slug has an explicit expected bucket.… (from web-everything/web-everything#7870 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/codex-model-routing.test.mjs:225` — Add a catalogue-consistency test asserting every catalogue slug has an explicit expected bucket. Alternatively, add a lint-style test that fails when a new slug lacks an observed-bucket entry.
2. `we:scripts/lib/codex-model-routing.mjs:69` — Add a unit test that compares CODEX_USAGE_BUCKETS with an explicit slug-to-bucket table, so each catalogue addition fails until its bucket is stated as observed or null.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7870@d895cd219765632e3a4ab42b659a454006744b04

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
