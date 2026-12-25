---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/wip/wip-decide.ts", "we:src/graduation/graduation-view.ts", "we:src/wip/glance/glance-broadcast.ts", "we:src/wip/__tests__/wip-decide.test.mjs", "we:src/graduation/__tests__/graduation-view.test.mjs", "we:src/wip/glance/__tests__/glance-broadcast.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic test in we:src/wip/signed-out-other.test.ts that omits live, uses an HTTPS location,… (from plateauapp/plateau-app#343 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/wip/wip-decide.ts:403` — Add a deterministic test in we:src/wip/signed-out-other.test.ts that omits live, uses an HTTPS location, returns an expired-session response, and asserts the display and socket are stopped.
2. `we:src/graduation/graduation-view.ts:267` — Add a deterministic cross-tab test in we:src/wip/signed-out-other.test.ts that marks the session ended externally, delivers a Graduation report, and asserts its storage key remains absent.
3. `we:src/graduation/graduation-view.ts:267` — Run one table-driven test over every page that keeps a copy (the OLDER_COPIES list): note the end, deliver a late answer, expect the key to be absent. Fail if a key in OLDER_COPIES has no row in the table.
4. `we:src/wip/glance/glance-broadcast.ts:25` — Add a lint rule for the src/wip render files: any `${...}` inside an HTML template literal must be a call to esc/safeUrl or a named markup helper, or be on an explicit allow list.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#343@790e14a8c3204ab5ff9aaf5a5013fc42d35185bc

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
