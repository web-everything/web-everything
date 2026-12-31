---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/claude-otel-collector.mjs", "we:scripts/operations/__tests__/claude-otel-collector.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Refuse any request that has an Origin header or a content type other than application/json, with… (from web-everything/web-everything#8274 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/claude-otel-collector.mjs:266` — Refuse any request that has an Origin header or a content type other than application/json, with a named test that posts with a foreign Origin and expects nothing stored. As a gate for the class: a check:standards rule that a loopback node:http server with a writing POST route must check Origin or Host.
2. `we:scripts/operations/claude-otel-collector.mjs:316` — After a successful listen, attach a lasting error listener that logs, plus a named test that emits two errors on each returned server and expects no throw. As a gate: a lint rule that flags `server.once('error', …)` on a long-running server without a lasting `on('error')`.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8274@5b8bdf79fc228482140ad2dfd00433d7d8485daf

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
