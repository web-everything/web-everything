---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/codex-direct-shims/git", "we:scripts/codex-direct-task.mjs", "we:scripts/__tests__/codex-start-lane-hooks.test.mjs", "we:scripts/__tests__/codex-direct-task.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — For the direct task, point core.hooksPath at a tool-owned folder holding only a refusing pre-push… (from web-everything/web-everything#8199 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/codex-direct-shims/git:3` — For the direct task, point core.hooksPath at a tool-owned folder holding only a refusing pre-push hook, instead of /dev/null. That covers aliases, full paths and `rebase --exec` while the repository's hooks stay off. Keep the shim for `--no-verify`, add `send-pack` to it, and add test rows for each form.
2. `we:scripts/codex-direct-task.mjs:367` — Use a refusal that does not depend on PATH (the tool-owned refusing pre-push hook above), and add a test that resolves we:scripts/codex-direct-shims/git through `zsh -lc` and `bash -lc` with the direct-task environment and expects the push to be refused.
3. `we:scripts/__tests__/codex-start-lane-hooks.test.mjs:126` — Have the test read the option list from the shim's `case` line and generate one refusal row per option, so an option without a row cannot exist.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8199@f8c74abe40fd8aae505398af4af1bfb686a09626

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
