---
bornAs: xsx7878
kind: story
size: 2
status: open
scope: ["we:scripts/guard-bash.mjs", "we:scripts/__tests__/guard-bash.test.mjs"]
dateOpened: "2026-12-02"
tags: []
---

# RAW-PR-GUARD-READ-CORPUS: a keeper corpus of read-only `gh api` commands the raw-PR guard must allow

**RAW-PR-GUARD-READ-CORPUS: a keeper corpus of read-only `gh api` commands the raw-PR guard must allow.** 2026-11-30 ET, PR #7586 round-6 over-deny: unquoted `$VAR` and `--jq .[0]` reads are denied as "raw PR creation" (we:guard-bash.mjs:4630-4631, expansionSplit). Add a corpus of quoted and unquoted read-only commands that must return null, and a denial message that says "quote the argument". Judge ruling we:state/judge-7586-ruling-2026-11-30.md. — (Held-card #513 from the operator handoff list.)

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
