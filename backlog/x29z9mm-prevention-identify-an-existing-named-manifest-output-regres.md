---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/gen-cem.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Identify an existing named manifest-output regression test or add a deterministic fixture compari… (from web-everything/web-everything#8350 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/gen-cem.test.mjs:106` — Identify an existing named manifest-output regression test or add a deterministic fixture comparison covering omitted, true, and false readonly values.
2. `we:scripts/__tests__/gen-cem.test.mjs:110` — Add a case with `tagName: [{ tag: 'x-a', class: 'A' }]` and a bad `readonly` on an entry with `on: ['a']`, expecting 'entry 2 of 2'. For the class, file a mutation gate on changed lines of we:scripts/gen-cem.mjs that includes moving or removing the new call.
3. `we:scripts/__tests__/gen-cem.test.mjs:135` — Compare booleans instead of raw values there, for example `expect(p.readonly === undefined && p.kind === undefined, label).toBe(true)`. For the class, file a check:standards rule that flags `expect()` on a raw `readonly` field of loaded blocks.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8350@d1f6d9981da4a1c57478d09c477c944cb334587b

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
