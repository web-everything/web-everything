---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/keep.mjs", "we:tools/live-adapters/send.mjs", "we:tools/live-adapters/__tests__/keep.test.mjs", "we:tools/live-adapters/__tests__/send.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Make the live-host key-file test an it.each over every program that takes --key-file (we:tools/live-adapt… (from plateauapp/plateau-app#313 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/keep.mjs:222` — Make the live-host key-file test an it.each over every program that takes --key-file (we:tools/live-adapters/send.mjs, we:tools/live-adapters/keep.mjs, we:host.mjs). Derive that list by searching tools/live-adapters for '--key-file', so that a new program without the check fails.
2. `we:tools/live-adapters/send.mjs:303` — Add a case to 'the sender only delivers' that writes a record with { n: 1, list: ['capacity'], done: false } and expects no request until it becomes done: true. For the class of defect, file a small mutation check over the guard lines of we:tools/live-adapters/send.mjs and we:tools/live-adapters/keep.mjs in CI.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#313@f32608aaa518442c1001be28b4a743e758908cfb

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
