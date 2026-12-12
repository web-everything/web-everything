---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/codex-audit.mjs"]
dateOpened: "2026-12-12"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7830 (head f4ce756b5)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7830 (reviewed head `f4ce756b57a21330f436e52613c2ef37f7c1c8a9`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/codex-audit.mjs:151` — (edge-case, degraded) Guard-test classification misses the existing delegated approval binding tests.
   - Scenario: Supply a valid hash-bound prep whose Scope contains we:scripts/lib/pr-state/holds/__tests__/delegated-approval-binding.test.mjs, return that path as changed-file evidence, and return Codex output 'NOT WEAKENED' followed by 'we:scripts/lib/pr-state/holds/__tests__/delegated-approval-binding.test.mjs:90 drops wrong-head approval assertion INTENDED (§ Design ruling)'. main exits 0 and writes a NOT WEAKENED scratch record. This test directly exercises approvalBindsHold and approvalValid from guarded we:scripts/lib/pr-state/holds/verdict.mjs, but basename reconstruction classifies it as plain. It should be
   - Class: live-reproduced (basis: Reproduced through exported main using the real settings resolver and protected-path floor, with in-memory reviewed prep bytes and injected Git/model evidence. Observed the source module classified guard, its approval-binding test classified plain, exit 0, and a passing scratch record.)
   - Also class: correctness-in-normal-use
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
