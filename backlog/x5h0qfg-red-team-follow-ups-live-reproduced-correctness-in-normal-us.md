---
kind: story
size: 2
status: open
scope: ["we:scripts/readiness/heavy-admission.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7906 (head c55bfe308)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7906 (reviewed head `c55bfe308570d438ad1b0d80d5c82fb9b9a3f0d6`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/readiness/heavy-admission.mjs:866` — (failing-input, degraded) Small targeted runs incorrectly receive heavy-default remote placement
   - Scenario: With remote enabled, mode=heavy-default, loadPerCore=0.1 and env empty, argv ['npx','vitest','run','heavy-admission-platform-fallback'] returns remote=true with kind=FULL, although this substring selects the single we:heavy-admission-platform-fallback.test.mjs file. Using that file's full path returns remote=false; adding '-t','check:standards' changes it back to remote=true with kind=selected. The inherited classifier mistakes substring filters for whole suites and test-name text for a standards command. These small targeted runs should retain threshold routing instead of entering remote admissi
   - Class: live-reproduced (basis: Read-only Node probes reproduced all three routing decisions against the checked-out implementation. Forge's allowedCommand accepts these inputs. The observed failure is the placement decision; remote execution was not attempted.)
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
