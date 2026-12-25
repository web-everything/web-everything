---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/run-tests.mjs", "we:package.json", "we:.gitignore", "we:scripts/__tests__/run-tests.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Extend 'reports launch errors with exit 127' to emit error followed by close with a spawn-failure code an… (from plateauapp/plateau-app#325 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/run-tests.mjs:21` — Extend 'reports launch errors with exit 127' to emit error followed by close with a spawn-failure code and assert that the final exit status remains 127; run it in the test gate.
2. `we:scripts/run-tests.mjs:4` — Add a gated integration test named 'routes with linked node_modules and transfers only Git-known files' that asserts the symlink is ignored and checks the transferred file set against staged and untracked fixtures.
3. `we:package.json:14` — Add an assertion to we:scripts/run-tests.test.mjs that we:package.json scripts.test equals `node we:scripts/run-tests.mjs`. For the class: a check:standards rule that a launcher script under scripts/ is referenced by a we:package.json script.
4. `we:.gitignore:1` — Add a named test that creates a temp git repo with this we:.gitignore and a symlinked node_modules, then asserts `git ls-files --others --exclude-standard` does not list it. A check:standards rule refusing `node_modules/` with a trailing slash would also do.
5. `we:scripts/run-tests.mjs:4` — Add a named router contract test, 'routes tracked and staged files but excludes untracked files', asserting the actual transferred file set, and run it as a deterministic integration gate.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#325@174dd254db425bf369a46b02b37e0a577fa34844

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
