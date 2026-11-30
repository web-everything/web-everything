---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/shared-smoke-identity.mjs", "we:scripts/lib/__tests__/shared-smoke-identity.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — A repo-scan test asserting that every git grep -l snapshot-complete path is in consumers or menti… (from web-everything/web-everything#7703 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/shared-smoke-identity.mjs:15` — A repo-scan test asserting that every `git grep -l snapshot-complete` path is in consumers or mentionOnly, and that each consumer's blob oid equals its pin.
2. `we:scripts/lib/__tests__/shared-smoke-identity.test.mjs` — Parameterize the entry-rule tests over every root-check file.
3. `we:scripts/lib/shared-smoke-identity.mjs` — A PR-body gate requiring pasted evidence for each live proof ID named in Acceptance.
4. `we:scripts/lib/shared-smoke-identity.mjs:206` — Inject a port where lstat stays identical but a second readdir or readlink differs, and expect changed-during-walk.
5. `we:scripts/lib/shared-smoke-identity.mjs:50` — Require an explicit rel when recording an observation, and assert rel in every changed-during-walk test.
6. `we:scripts/lib/shared-smoke-identity.mjs:219` — A table-driven test over phase, operation and errno.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7703@ec9d63ac9ae4bca4f9803bf96aaa9f316ea8074b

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
