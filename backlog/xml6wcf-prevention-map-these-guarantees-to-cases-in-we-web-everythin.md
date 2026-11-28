---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/test-timings.json"]
dateOpened: "2026-11-28"
tags: []
---

# Prevention — Map these guarantees to cases in we:web-everything/web-everything/scripts/ci/__tests__/refresh-ti… (from web-everything/web-everything#7632 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/test-timings.json` — Map these guarantees to cases in we:web-everything/web-everything/scripts/ci/__tests__/refresh-timings.test.mjs; if absent, add deterministic cases for missing shard reports, coverage below 90% with default options, obsolete-file removal, and unchanged soak-only timings, asserting rejection or exact output as appropriate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7632@c1db17d72e3f908123b04a0e87063ef8bcac385d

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
