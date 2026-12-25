---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/alpha-files.mjs", "we:scripts/lib/__tests__/alpha-files.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add two rows to that table: dist replaced by a link to a folder that holds we:index.html and manifest.web… (from plateauapp/plateau-app#341 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/alpha-files.mjs:77` — Add two rows to that table: `dist` replaced by a link to a folder that holds we:index.html and manifest.webmanifest, and an existing `taken` folder. For the whole class, add a deterministic gate: a branch-coverage threshold of 100% on we:scripts/lib/alpha-files.mjs in the vitest config, so that an untested throw fails CI.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#341@c764cc75d24c4b69d2842b4d3f316b483b9ce88a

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
