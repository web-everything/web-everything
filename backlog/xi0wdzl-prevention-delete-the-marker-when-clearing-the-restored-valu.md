---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/wip/glance/glance-requests-view.ts", "we:src/wip/wip-live.ts", "we:src/plateau/data/stored-keys.ts", "we:src/wip/glance/__tests__/glance-requests-view.test.mjs", "we:src/wip/__tests__/wip-live.test.mjs", "we:src/plateau/data/__tests__/stored-keys.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Delete the marker when clearing the restored value, and require a regression test that discards, retypes… (from plateauapp/plateau-app#346 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/wip/glance/glance-requests-view.ts:286` — Delete the marker when clearing the restored value, and require a regression test that discards, retypes identical words, signs out, and asserts the new draft remains visible.
2. `we:src/wip/wip-live.ts:189` — Require a parameterized regression test covering command, ask, and resync after the sign-out mark changes, asserting zero sends on the old socket.
3. `we:src/plateau/data/stored-keys.ts:276` — Add a table-driven test over every kind of kept request (unconfirmed, confirmed with a reply owed, legacy with a stage). Fill every payload and context field with a unique marker, run forgetToldRequests, and assert that only an explicit allow-list of fields survives in the stored string. That also catches any field added later.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#346@d7b08bade45d46485d968b3f5d228a9730162d2b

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
