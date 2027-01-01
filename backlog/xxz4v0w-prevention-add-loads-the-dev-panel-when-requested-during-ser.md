---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/dev/__tests__/dev-server-files.test.mjs", "we:vite.config.mts", "we:./__tests__/vite.config.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add 'loads the dev panel when requested during serve' to we:web-everything/scripts/dev/__tests__/… (from web-everything/web-everything#8287 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/dev/__tests__/dev-server-files.test.mjs` — Add 'loads the dev panel when requested during serve' to we:web-everything/scripts/dev/__tests__/dev-server-files.test.mjs and run it in the existing test gate.
2. `we:scripts/dev/__tests__/dev-server-files.test.mjs` — Add 'rejects an empty requested panel with one plain sentence' to we:web-everything/scripts/dev/__tests__/dev-server-files.test.mjs using an existing empty directory and an exact diagnostic assertion.
3. `we:vite.config.mts:233` — Add a test that takes its names from the shared `secretFileName` rule in `we:scripts/readiness/forge-exec-manifest.mjs` and from the secret entries in `.gitignore`, and expects 403 for each. Add `**/.wrangler/**`, `**/.ssh/**`, `**/.aws/**`, `*credentials*.json` and `id_*` style patterns, after checking them against the tracked `src/_data/**/credential-*.json` files.
4. `we:scripts/dev/__tests__/dev-server-files.test.mjs:27` — Set `watch` to null after the merge and assert `server.config.server.watch === null` in the test. A lint rule could flag `watch: null` inside a `mergeConfig(...)` call.
5. `we:vite.config.mts:36` — Check for the plugin file, and add a test case with an empty panel folder that expects the plain sentence.
6. `we:scripts/dev/__tests__/dev-server-files.test.mjs` — Add named tests 'loads the requested panel during serve' and 'rejects an empty requested panel with one plain sentence' in we:web-everything/scripts/dev/__tests__/dev-server-files.test.mjs, asserting installed plugin presence and startup rejection with the complete diagnostic; include both in the existing test gate.
7. `we:scripts/dev/__tests__/dev-server-files.test.mjs` — Add 'loads the dev panel when requested during serve' with a valid fixture and a plugin-installation assertion to the existing test gate.
8. `we:scripts/dev/__tests__/dev-server-files.test.mjs` — Add a deterministic existing-but-empty panel fixture test named 'rejects an empty requested panel with one plain sentence' to the existing test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8287@86301291a6ee1ae18b0a0a1ab1e5f06231672c24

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
