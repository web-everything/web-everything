---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:docs/agent/testing/remote-targets.md"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — A review lens or check:standards rule that flags 'never'/'no X' sentences in docs/agent/testing/*… (from web-everything/web-everything#7681 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:docs/agent/testing/remote-targets.md:44` — A review lens or `check:standards` rule that flags 'never'/'no X' sentences in docs/agent/testing/*.md with no matching `not.toHaveBeenCalled` assertion in the paired test file. The cheapest durable fix is a test that spies on the forge-remote-health module's `peekRemoteBreaker` and asserts it is never called.
2. `we:docs/agent/testing/remote-targets.md:46` — Add the named boundary test to the required test suite, with assertions that fail if an independent breaker lookup or runner probe is introduced.
3. `we:docs/agent/testing/remote-targets.md:46` — Add a deterministic test that observes breaker access and asserts zero calls during preflight, including when every configured host refuses.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7681@bd4aae33565a929d8496185ea7312ca2b0f24fad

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
