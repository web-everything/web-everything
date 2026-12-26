---
kind: story
size: 3
status: open
scope: ["we:scripts/operations/review-pr.mjs", "we:scripts/operations/__tests__/review-no-way-in.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Preserve proof flags in no-way-in acceptance publication

Filed from PR #8106's 2026-12-26 codex-correctness advisory at `we:scripts/operations/review-pr.mjs:2403`: acceptance publication discards the proof flags that prevent a no-way-in exemption. The review explicitly assigned this later-round advisory to a card rather than a source repair in that PR.

## Acceptance

- [A1] **Executable** — acceptance publications preserve `trustedAcceptHead`, `operatorClearedHead` and `carriedFrom` when consulting the shared no-way-in policy. A parameterized integration test drives each flag through acceptance and verifies every publication retains the red-team obligation.
- [A2] **Executable** — the same ordinary accepted plain-path review without proof flags remains eligible for the exemption; an earlier break still retains the obligation independently of the flags.

## Non-goals

- [N1] No change to the path classifier, operator ruling, or the meaning of the three proof flags.

## Edge cases

Check all acceptance publication branches and resumed review state. Missing review evidence remains fail-closed. The tests use local injected IO; no network, real publication or mutable shared store is required.
