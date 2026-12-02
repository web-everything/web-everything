---
bornAs: x9bpjkm
kind: story
size: 2
status: open
scope: ["we:scripts/guard-bash.mjs", "we:scripts/__tests__/guard-bash.test.mjs"]
dateOpened: "2026-12-02"
tags: []
---

# REST-MERGE-CLUSTERED-METHOD: gh api merge PUT detector misses clustered -iX PUT

The gh api merge PUT detector in we:scripts/guard-bash.mjs (around :4966-4967) misses a clustered short flag with a separate value (-iX PUT, -sX PUT, -isX PUT). Pre-existing on main, found while ruling PR 7586. Fix: one shared pflag-aware gh api method reader for the merge and raw-create guards, plus a table test of every method spelling (-X V, -XV, -X=V, -iX V, -iXV, -iX=V, --method V, --method=V) against each mutating-endpoint guard.

## Acceptance

- [A1] **Executable** — `node --test we:scripts/__tests__/guard-bash.test.mjs` includes a table test of every method spelling that fails before this item and passes after.
- [A2] Must: an unparseable method value refuses (fail closed); the table also covers non-code inputs (docs, config, data) that reach the same endpoints.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] Does not change which endpoints are guarded; only how the method flag is read.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — Command text is untrusted: the reader parses flags only, never evaluates values.
2. **Truncated reads** — n/a: the guard reads one command string.
3. **Shared state files** — n/a: no shared state files.
4. **Fail closed** — An unrecognised or ambiguous method spelling is treated as a mutating call and refused.
5. **Identity scoping** — n/a: no identity involved.
6. **State over time** — n/a: stateless per command.
7. **Who wrote it** — n/a: the guard treats every author the same.
