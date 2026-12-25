---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/judge-spawn.mjs", "we:scripts/lib/__tests__/judge-spawn.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Give the pipe row a writer that has already sent a 'COPY ' line, or inject fsPort.readSync and as… (from web-everything/web-everything#8059 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/judge-spawn.mjs:346` — Give the pipe row a writer that has already sent a 'COPY ' line, or inject fsPort.readSync and assert that it is never called for a non-regular file. A guard/mutation table for tellCopies, like the one for the probe script, would cover the class.
2. `we:scripts/lib/judge-spawn.mjs:305` — Add one row with a dangling link at $TMPDIR/tree and one with submodule.recurse=true and a submodule to the tests that run the printed commands, or extend the guard/mutation table to those lines.
3. `we:scripts/lib/judge-spawn.mjs:127` — Also refuse when .git/logs/HEAD is a link, or search .git/logs without a depth limit, and add a 'tree/.git/logs/HEAD is a link' row to the existing describe.each of redirects.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8059@a941eab461ceeff26f04b9cffc6a342a80406feb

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
