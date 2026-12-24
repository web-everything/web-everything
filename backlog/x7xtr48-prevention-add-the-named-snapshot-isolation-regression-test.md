---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/forge-exec-run.mjs", "we:scripts/readiness/__tests__/forge-exec-run.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Add the named snapshot-isolation regression test to the required test suite, with assertions on d… (from web-everything/web-everything#7955 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/forge-exec-run.mjs:1386` — Add the named snapshot-isolation regression test to the required test suite, with assertions on distinct profiles and extracted dependency contents.
2. `we:scripts/readiness/forge-exec-run.mjs:1388` — Require a CI test named “rejects slot-user writes to archive profiles” that asserts writes to the archive and recorded digest fail under the slot-user identity.
3. `we:scripts/readiness/forge-exec-run.mjs:1388` — Add the named slot-user write-isolation test to the required runner test suite, covering both the archive and digest.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7955@091e22896a7e00e8fad22928f6bd1c5264f7443d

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
