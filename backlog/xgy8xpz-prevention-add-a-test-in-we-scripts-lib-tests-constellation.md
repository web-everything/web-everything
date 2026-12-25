---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/constellation-boundary.mjs", "we:scripts/lib/__tests__/constellation-boundary.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a test in we:scripts/lib/__tests__/constellation-boundary.test.mjs that removes the importing… (from web-everything/web-everything#8056 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/constellation-boundary.mjs:177` — Add a test in we:scripts/lib/__tests__/constellation-boundary.test.mjs that removes the importing file's import of a listed fixture and expects a run limited to that file to block. To make it pass, leave `file` and `files` off a stale finding whose edge still exists as test code only, or say in the doc that this case is caught by the full run only.
2. `we:scripts/lib/__tests__/constellation-boundary.test.mjs:220` — Extend the throwaway-repository test with an import in a pair that is only counted and assert the exact `Counted only: ...` text, and assert that we:check-standards.mjs prints constellationBoundary.message.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8056@26753bbafa2a4033bcc330e9033d5a367b4ebf51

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
