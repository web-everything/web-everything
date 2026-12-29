---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/codex-usage-ledger.mjs", "we:scripts/lib/antigravity-judge-spawn.mjs", "we:scripts/lib/__tests__/codex-usage-ledger.test.mjs", "we:scripts/lib/__tests__/antigravity-judge-spawn.test.mjs"]
dateOpened: "2026-12-28"
tags: []
---

# Prevention — Add a deterministic fault-injection test for EACCES and EPERM during identity lookup, asserting a… (from web-everything/web-everything#8149 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/codex-usage-ledger.mjs:214` — Add a deterministic fault-injection test for EACCES and EPERM during identity lookup, asserting appendAgyUsage returns null without creating directories or appending a row, and include it in the required test suite.
2. `we:scripts/lib/antigravity-judge-spawn.mjs:706` — Add one case to each 'writes a row for a wrapped spawn…' test: wrap nodeSpawn with a nonexistent binary and assert that no ledger file exists. For the class, run a condition-level mutation check on changed compound guards so each operand must redden a named test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8149@b73c6091c6c4f8d76d2a0fa7630789881518efa2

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
