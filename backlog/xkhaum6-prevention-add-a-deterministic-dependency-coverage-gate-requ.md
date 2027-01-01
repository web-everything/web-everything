---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/figures.mjs", "we:tools/live-adapters/send.mjs", "we:tools/live-adapters/__tests__/figures.test.mjs", "we:tools/live-adapters/__tests__/send.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic dependency-coverage gate requiring validation helpers to participate in the version f… (from plateauapp/plateau-app#425 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/figures.mjs:801` — Add a deterministic dependency-coverage gate requiring validation helpers to participate in the version fingerprint, with a regression test for an omitted helper changing.
2. `we:tools/live-adapters/figures.mjs:801` — Extend the existing CODE_PRINT test, which already pins a file hash of private, ordinary, titles and reports, to we:tools/live-adapters/figures.mjs, we:usage-totals.mjs, we:dates.mjs and we:may-leave.mjs. Any change to a checking file then forces a new version.
3. `we:tools/live-adapters/send.mjs:1435` — Add a case to we:scripts/live-texts-lost.test.mjs: count begun anew, first delivery refused with 422, no failed try and no 409, the word taken, then the reader silent; assert that the withdrawn field is gone from the site. As a durable gate, a mutation check over changed helpers in we:tools/live-adapters/send.mjs that fails when emptying one reddens nothing.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#425@518554f2d2cea07f2a67591f1e6994fdcb0cbc9c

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
