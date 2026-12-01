---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/stand-down-answer.mjs"]
dateOpened: "2026-12-01"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7743 (head 5c63ca69b)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7743 (reviewed head `5c63ca69bdcef4b74da7c937e7e367f965773f4a`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/stand-down-answer.mjs:169` — (edge-case, degraded) Release preview emits flags that exceed its own parser limit
   - Scenario: Create a trusted fix-begin at head H, followed by 21 unbound stand-downs, a head-bound terminal N, and its latest no-code rearm-review answer A. With valid timestamps and no intervening boundaries, --release-for=A --preview returns ok:true and a releasesFlag containing 21 entries. Reusing that flag fails before IO because --releases accepts at most 20 entries. Supplying a subset also fails the exact-set check. The preview should detect the capacity limit and report it explicitly, or generate a set the CLI can accept.
   - Class: correctness-in-normal-use (basis: An isolated read-only probe executed the actual candidate, digest, preview and argument-parser code with real stand-down builders and authorship checks. The fixture claim reader was supplied directly and advisory supersedes were absent. It produced 21 eligible entries, then rejected its generated flag with the 1–20-entry error.)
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
