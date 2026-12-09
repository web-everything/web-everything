---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/codex-audit-io.mjs", "we:scripts/operations/codex-audit.mjs"]
dateOpened: "2026-12-09"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7805 (head 9900c1311)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7805 (reviewed head `9900c13110d645f8e71eeda01d23ad06abfd4f2e`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/codex-audit-io.mjs:104` — (edge-case, degraded) Git display settings cause valid designed audits to be refused
   - Scenario: Run a valid designed audit with Git configured with diff.noprefix=true or color.ui=always. The hunk reader does not override either setting, while its parser requires literal, uncolored '+++ b/' and '(at)(at)' headers. It therefore returns no hunks, causing exit 2 with 'range not in diff' before auditing. Pin color and file prefixes so valid evidence remains usable under these settings.
   - Class: correctness-in-normal-use (basis: Read-only Git probes confirmed both altered output formats. The parser's literal header checks cannot recognize them; no attacker or concurrency is required. Full module execution was blocked by the checkout's missing markdown-it dependency.)
   - Claude's re-check: demonstrated break
2. `we:scripts/operations/codex-audit.mjs:72` — (edge-case, degraded) Designed-path validation compares a two-dot file list against three-dot hunks
   - Scenario: Branch H changes we:src/example.mjs and we:src/other.mjs from common ancestor O. Main B independently acquires the identical we:src/example.mjs change. A valid DC1 entry for example's changed lines appears in B...H audit hunks, but diffFiles(B,H) uses B..H and lists only we:src/other.mjs. Validation exits 2 with 'path not in diff' and never launches the auditor. Derive designed-path membership from the same three-dot range being audited.
   - Class: correctness-in-normal-use (basis: An audit-core probe supplied these file-list and hunk results: it returned exit 2 with zero model calls and zero records. Including example in the file list was a positive control that returned exit 0. The adapter's two-dot versus three-dot commands establish how ordinary diverged history produces this mismatch.)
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
