---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/judge-spawn.mjs", "we:scripts/lib/__tests__/judge-spawn.test.mjs"]
dateOpened: "2026-12-01"
tags: []
---

# Prevention — Log 'none' reasons only when the caller supplied probePr or probeRepo (the request is trying to b… (from web-everything/web-everything#7752 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/judge-spawn.mjs:100` — Log 'none' reasons only when the caller supplied probePr or probeRepo (the request is trying to be eligible). Add a test that a tool-free judgeSpawn with the default log writes nothing new to stderr.
2. `we:scripts/lib/judge-spawn.mjs:915` — Add a deterministic test that omits probeRoot and captures the mkdtempSync argument, asserting `/private/tmp/rev7702.` without writing to that directory.
3. `we:scripts/lib/judge-spawn.mjs:915` — Add a deterministic test that omits probeRoot and asserts the allocation prefix is /private/tmp/rev7702.; changing the default must make that named test fail.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7752@4789c7d00709cfc3e059ba8d18870ff219638c7a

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
