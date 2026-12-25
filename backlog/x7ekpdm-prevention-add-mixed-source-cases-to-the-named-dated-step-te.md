---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/adapters/reviews.mjs", "we:src/plateau/types/reviews/model.ts", "we:src/plateau/view-docs/view.ts", "we:tools/live-adapters/private.mjs", "we:live-hosted.js", "we:tools/live-adapters/adapters/__tests__/reviews.test.mjs", "we:src/plateau/types/reviews/__tests__/model.test.mjs", "we:src/plateau/view-docs/__tests__/view.test.mjs", "we:tools/live-adapters/__tests__/private.test.mjs", "we:./__tests__/live-hosted.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add mixed-source cases to the named dated-step test and require them in CI, asserting both the retained s… (from plateauapp/plateau-app#337 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/adapters/reviews.mjs:183` — Add mixed-source cases to the named dated-step test and require them in CI, asserting both the retained subject and the send-back count.
2. `we:src/plateau/types/reviews/model.ts:87` — Extend the same-second test into a CI parity check between sentBack and reviews.things(), including both input orders.
3. `we:tools/live-adapters/adapters/reviews.mjs:24` — Add deterministic boundary fixtures and a read-range spy to the adapter tests, including omitted-option cases, and run them in CI.
4. `we:src/plateau/view-docs/view.ts:38` — Add the saved-copy partial-to-complete regression test to the document-view CI suite.
5. `we:tools/live-adapters/private.mjs:42` — Add cases to we:live-followups.test.mjs that only HEADER can hide (`\nCookie: theme=dark; sid=<secret>` and `\nAuthorization: Digest ..., response=<secret>`), and add a mutation check that reverts each hiding pattern in we:tools/live-adapters/private.mjs alone and requires a named test to fail.
6. `we:live-hosted.js:670` — One helper `visible(seen, kind)` used by account, latest, follow and costs, with a table test that runs every read path for a kind that is closed, expired or not listed.
7. `we:live-hosted.js:604` — In wipe(), set a last alarm for the end of the newest counted day plus 40 days that deletes `days`, with a test that moves the clock past it and expects only `keep` to be left; or say in the header that the row stays until the next write.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#337@2203a765a03ae0c6f83e7d8b002015a089e9b628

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
