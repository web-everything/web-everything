---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/__tests__/ci-secrets.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Deterministic gate in this same test: also treat a job as a holder when it mentions github.token… (from web-everything/web-everything#7913 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/__tests__/ci-secrets.test.mjs:83` — Deterministic gate in this same test: also treat a job as a holder when it mentions `github.token` or when its effective `permissions` (job level, else workflow level) grant any write scope including id-token. File as a follow-up card.
2. `we:scripts/ci/__tests__/ci-secrets.test.mjs:77` — Deterministic gate in this same test: read with `join(fileURLToPath(dir), f)`, or assert every listed workflow name matches /^[\w.-]+\.ya?ml$/, and add a `#` file name to the scratch-copy test. File as a follow-up.
3. `we:scripts/ci/__tests__/ci-secrets.test.mjs:80` — Add a deterministic discovery test containing nested workflow and composite-action fixtures and assert that neither appears in the discovered or uncovered file lists.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7913@69b3388cb1d2dbbae5cbcc29cb1bbd84b7c9dfd9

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
