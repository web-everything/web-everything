---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:docs/agent/platform-decisions.md"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add a daemon-self-sync unit test that calls withSelfSync with entries: ['we:/x/review-daemon.mjs'… (from web-everything/web-everything#7664 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:docs/agent/platform-decisions.md:5867` — Add a daemon-self-sync unit test that calls `withSelfSync` with `entries: ['we:/x/review-daemon.mjs']` and an injected `acquireRead` spy, and asserts `readerKey === 'reader:we:review-daemon.mjs'`. A review lens that asks for a named test behind every 'keeps the default' doc clause would catch the whole class.
2. `we:docs/agent/platform-decisions.md:5868` — Add a deterministic regression test exercising the omitted readerKey option and asserting the resulting acquisition key.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7664@9ca42571e0e711d1fb8abfa73d3d2e4ae92a9c71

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
