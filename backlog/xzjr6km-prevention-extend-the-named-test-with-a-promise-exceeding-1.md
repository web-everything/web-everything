---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/adapters/explorer.mjs", "we:scripts/live-reports-form.test.mjs", "we:tools/live-adapters/send.mjs", "we:tools/live-adapters/adapters/__tests__/explorer.test.mjs", "we:tools/live-adapters/__tests__/send.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Extend the named test with a promise exceeding 1,000 characters and assert that the detail representation… (from plateauapp/plateau-app#393 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/adapters/explorer.mjs:605` — Extend the named test with a promise exceeding 1,000 characters and assert that the detail representation preserves the entire input.
2. `we:scripts/live-reports-form.test.mjs:45` — Add a deterministic compatibility test using a retained version-1 reader fixture against the new writer's output.
3. `we:tools/live-adapters/send.mjs:627` — Add the row 'the file and the key are gone' to WAYS in we:scripts/live-texts-lost.test.mjs, so each way of losing state is crossed with every sort of withdrawn data. Then also take other evidence of an earlier run, such as the sentence record (`recordFile`), before seeding `holds: false`.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#393@a2e03ce03c1d8ed86727054825090ecd494197ce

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
