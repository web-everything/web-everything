---
bornAs: xtkghx2
kind: story
size: 5
parent: "1226"
status: open
scope: ["we:reports/", "we:scripts/parity-conformance.mjs", "fui:plugs/webtheme/conformanceHarness.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Compare the five design-system flavours with the real systems by picture and structure

The earlier child items of 1226 are resolved, with a gap list per target (shadcn, Material, Ant, Carbon, Fluent); 1226 stays open until this comparison, because parity was only checked by resolving token values to component slots, never by comparing pictures or structure with the real system. Run that comparison (fuzzy pixel plus structural diff) for each flavour with we:scripts scoring as the base, and add what it finds to each gap list under we:reports/.

## Acceptance

- [A1] **Executable**: one command compares each of the five flavours with its real system by fuzzy pixels and by structure, and fails when the reference for a flavour is missing.
- [A2] **Executable**: each gap list under we:reports/ records the comparison result for button, input and card.
- [A3] **Executable**: the check also fails as out of date when a target system has a newer release than the one last compared, so parity is rechecked release by release (from 1226).

## Non-goals

- [N1] Closing the gaps the comparison finds.

## Edge cases this change must handle

1. **Untrusted text**: n/a: fixed reference pages.
2. **Truncated reads**: a reference capture that is incomplete fails the run.
3. **Shared state files**: n/a: none.
4. **Fail closed**: a flavour with no reference or no capture counts as not compared, never as passing.
5. **Identity scoping**: n/a: none.
6. **State over time**: each result records the version of the real system it was compared with.
7. **Who wrote it**: n/a: none.

## Where it is built

The capture and comparison live in Frontier UI (fui:plugs/webtheme/), and Web Everything reads the verdict (we:scripts/parity-conformance.mjs), following we:docs/agent/platform-decisions.md#reproduction-conformance. All five gap reports under we:reports/ are outputs. Today the script scores token roles, covers three flavours by default and passes when Frontier UI is missing; the comparison must cover all five and fail when it cannot run.
