---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:vite.config.mts", "we:scripts/check-vite-config-standalone.mjs", "we:./__tests__/vite.config.test.mjs", "we:scripts/__tests__/check-vite-config-standalone.test.mjs"]
dateOpened: "2026-12-20"
tags: []
---

# Prevention — Add a case to the check script asserting that edits to the panel sources are still watched (for example, a… (from frontier-ui/frontierui#67 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:vite.config.mts:131` — Add a case to the check script asserting that edits to the panel sources are still watched (for example, a dev server restarts or watches the files in loaded.dependencies), and have the config register those dependencies with the watcher.
2. `we:scripts/check-vite-config-standalone.mjs:1` — Add a check:standards rule that every scripts/check-*.mjs is referenced by a we:package.json script or by we:check-standards.mjs, and wire this one in.
3. `we:vite.config.mts:133` — Point TMPDIR at each case's own temp folder in the checker, and assert that no `fui-dev-panel-*` entry remains after both successful and rejected serve loads.
4. `we:vite.config.mts:130` — Add a checker case that runs the config with a stubbed `loadConfigFromFile` returning null and asserts rejection, or have the card mark the branch as defensive and untested.
5. `we:scripts/check-vite-config-standalone.mjs:1` — Call the checker from `check:standards` (it takes about 4 seconds), and add a standards rule that every `scripts/check-*.mjs` is reachable from a we:package.json script or CI.

Idempotency key (do not edit): approval-prevention-key:frontier-ui/frontierui#67@377f0ed16340431cbfddf889555bdd16318b5627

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
