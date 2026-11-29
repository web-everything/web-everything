---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/stand-down.mjs", "we:scripts/conveyor/__tests__/stand-down.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add a process test that makes the dispatch import or release call reject and asserts exit 1, the… (from web-everything/web-everything#7682 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/stand-down.mjs:887` — Add a process test that makes the dispatch import or release call reject and asserts exit 1, the `stand-down: fatal:` stderr line and empty stdout. For the class, file a diff-scoped mutation gate requiring a new `.catch` or exitCode line in a CLI entrypoint to redden some test.
2. `we:scripts/conveyor/stand-down.mjs:891` — File a lint rule or review lens: a top-level CLI catch-all handler must write `error.stack` when one is present.
3. `we:scripts/conveyor/stand-down.mjs:892` — Add a CLI-process test that makes main() throw (for example with a loader fault that makes the claim-release module throw, or a malformed fixture) and asserts status 1, the 'stand-down: fatal:' stderr line, and an untouched claim. More generally, a review rule: when a change replaces runtime-provided exit semantics (top-level await, uncaught throw) with explicit exitCode assignments, each assignment needs a test that reddens when it is removed.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7682@f52775aa1a4e8341f32b8cb562b5c3405186b83f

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
