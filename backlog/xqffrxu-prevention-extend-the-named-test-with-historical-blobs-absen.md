---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/__tests__/scheduled-and-release-fetch.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Extend the named test with historical blobs absent from the checked-out commit and deterministica… (from web-everything/web-everything#7951 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/__tests__/scheduled-and-release-fetch.test.mjs:115` — Extend the named test with historical blobs absent from the checked-out commit and deterministically assert that the own-history fetch leaves those blobs absent locally, with lazy fetching disabled during inspection.
2. `we:scripts/ci/__tests__/scheduled-and-release-fetch.test.mjs:134` — Add a deterministic workflow check, as a check:standards rule or a table-driven vitest. For each job that runs `npm publish`, require a preceding `npm run check:standards` step with no `continue-on-error` and no `if`. Also pin each workflow's `permissions` block to an expected map.
3. `we:scripts/ci/__tests__/scheduled-and-release-fetch.test.mjs` — Add a deterministic assertion to the named test requiring --filter=blob:none in the own-history fetch command.
4. `we:scripts/ci/__tests__/scheduled-and-release-fetch.test.mjs` — Add a deterministic assertion in the named release-branch test that the workflow's own-history fetch includes --filter=blob:none, alongside the existing ancestry assertions.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7951@d9575f684d005e990d38afe0a0f82fe12ac6feb0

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
