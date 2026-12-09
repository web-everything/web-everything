---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/codex-audit-io.mjs"]
dateOpened: "2026-12-09"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7805 (head acca01b24)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7805 (reviewed head `acca01b242f6183961c693f8aa391a32fbee1e3d`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/codex-audit-io.mjs:130` — (failing-input, degraded) Git diff.noprefix makes valid designed entries fail validation
   - Scenario: With Git configured diff.noprefix=true, a valid addition produces '+++ we:package.json' instead of '+++ we:b/package.json'. designedHunks returns no hunks because it requires a/ and b/ prefixes. A correctly bound list containing 'DC1 | we:package.json | 1-9 | Update metadata; ordered by Design ruling Change 1' consequently makes main return 2 with 'designed-refused: range not in diff'. The same change with default prefixes reaches the auditor. Pin the machine-parsed Git output format so supported user configuration cannot reject valid evidence.
   - Class: live-reproduced (basis: Real Git output generated with and without diff.noprefix was supplied through the production subprocess injection seam. The production parser and main reproduced the refusal only for prefix-free output.)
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
