---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/send.mjs", "we:scripts/live-machine-names.test.mjs", "we:tools/live-adapters/__tests__/send.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add a deterministic fake-clock regression test covering refusal with both changed and unchanged capabilit… (from plateauapp/plateau-app#322 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/send.mjs:697` — Add a deterministic fake-clock regression test covering refusal with both changed and unchanged capability, subsequent re-enablement, and assertions before and after the one-hour boundary.
2. `we:scripts/live-machine-names.test.mjs:128` — Read until the end of the whole event (`/event: snapshot\ndata: .*\n\n/`) and pair each `not.toContain` with a positive assertion on the same text, here that the still-listed 'Attic' is in it. As a gate: a lint rule for test files that flags a `not.toContain` on a value with no positive assertion on that same value.
3. `we:tools/live-adapters/send.mjs:598` — Add four short cases: a 503 without the header leaves names on; with `every.hourly` set to a small known value, no name goes before it passes and one goes after; a GET answer has no `x-machine-names`; `ask` drops an unlisted header. As a gate: run mutation testing on the changed lines of we:live-hosted.js and tools/live-adapters and fail on survivors.
4. `we:scripts/live-machine-names.test.mjs:301` — Assert the rule, not the count: `plainNames(list).length === list.length` and `new Set(list).size === list.length`, which also hold for an empty list. As a gate: a check that runs the config tests with each optional wrangler.toml list set to empty.
5. `we:tools/live-adapters/send.mjs:698` — Add a deterministic clock-controlled test that rejects a named delivery, submits changed readings during the cooldown, and asserts their payloads contain no names; run it in the existing test gate.
6. `we:scripts/live-machine-names.test.mjs:267` — Add a deterministic clock-controlled regression test that rejects a named delivery, supplies subsequent readings, and asserts every outgoing delivery remains unnamed before the one-hour boundary; include it in the required test suite.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#322@3148dd4f80eee72aad11e856e716d0dbb4656fcc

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
