---
kind: story
size: 2
status: open
scope: ["we:vite.config.mts"]
dateOpened: "2026-12-20"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from frontier-ui/frontierui#67 (head 377f0ed16)

Filed mechanically by the red-team gate: the post-accept red team on frontier-ui/frontierui#67 (reviewed head `377f0ed16340431cbfddf889555bdd16318b5627`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:vite.config.mts:131` — (edge-case, degraded) Dev-panel edits no longer trigger a server restart
   - Scenario: Start npm run dev:vite with a valid Plateau sibling, then change the health endpoint response in we:plateau-app/tools/dev-panel/vite-plugin.ts. Subsequent requests keep receiving the old response until a manual restart. Previously, the static import registered this file as a config dependency, triggering an automatic restart. The nested loader returns dependencies, but this change retains only its plugins.
   - Class: correctness-in-normal-use (basis: A read-only esbuild metafile probe showed no Plateau files among the new outer config dependencies, while the previous static import included the plugin and its imported modules. Installed Vite 5.4.21 derives configFileDependencies from that outer bundle and uses them to trigger config-change restarts. No running-server mutation was performed.)
   - Claude's re-check: demonstrated break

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
