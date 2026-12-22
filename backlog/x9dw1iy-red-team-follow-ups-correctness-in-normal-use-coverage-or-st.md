---
kind: story
size: 2
status: open
scope: ["we:scripts/ci-runners.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from plateauapp/plateau-app#289 (head 995a2a0cb)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#289 (reviewed head `995a2a0cb891ac448b58877a6a088b95b6b886a3`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/ci-runners.test.mjs:92` — (failing-input, degraded) The new unit test fails on macOS installations without timeout.
   - Scenario: Run npm test -- we:scripts/ci-runners.test.mjs on stock macOS 14 without GNU coreutils. The new test unconditionally invokes timeout, which is unavailable there. All three attempts return command-not-found without invoking the fake npx, so readFileSync(LOG) throws ENOENT. The local unit suite should test the Ubuntu workflow without requiring an undeclared system utility.
   - Class: correctness-in-normal-use (basis: macOS 14 supplies bash but no timeout command. A read-only shell probe with timeout absent from PATH confirmed that every attempt fails before invoking its command. The added test has no availability check or platform guard; Ubuntu CI supplies timeout and therefore misses this failure.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break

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
