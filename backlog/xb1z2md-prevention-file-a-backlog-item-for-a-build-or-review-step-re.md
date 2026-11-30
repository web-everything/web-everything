---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/store-no-vite.test.mjs", "we:scripts/lib/daemon-rebuild/rebuild-job.mjs", "we:scripts/lib/daemon-rebuild/__tests__/rebuild-job.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — File a backlog item for a build or review step requiring each 'never does X' test to be shown red… (from web-everything/web-everything#7702 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/store-no-vite.test.mjs:148` — File a backlog item for a build or review step requiring each 'never does X' test to be shown red against a mutation that does X, with fault injection scoped to the single call under test.
2. `we:scripts/lib/daemon-rebuild/rebuild-job.mjs:147` — File a gate that fails a PR whose card Acceptance requires a LIVE proof when the body has no command-and-output block for it.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7702@bf55ce37dfe8efb02688a7a8b77766d86501f14b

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
