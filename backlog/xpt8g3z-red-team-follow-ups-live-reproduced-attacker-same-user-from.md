---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/constellation-boundary.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, attacker-same-user] from web-everything/web-everything#8046 (head 546560882)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8046 (reviewed head `5465608829c859918a12dcdb860cb1a3b95196fc`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/constellation-boundary.mjs:41` — (failing-input, degraded) Fixed relative imports containing an apostrophe bypass the boundary gate.
   - Scenario: Track we:contracts/probe.ts containing import "../scripts/lib/owner'we:s-helper.mjs"; and scripts/lib/owner'we:s-helper.mjs. The current ownership map assigns these files to standard-def and longshore. collectEdges returns no edges, so checkEdges returns no findings with the empty blocked-pair allowlist. It should report constellation-boundary-new. FIXED_IMPORT excludes both quote characters from every path, even when the apostrophe is valid inside a double-quoted string; the shared reader also misses it.
   - Class: live-reproduced (basis: Executed the actual collectEdges and checkEdges exports against an in-memory tracked-file set using the repository ownership map. The ordinary we:helper.mjs control produced the expected violation; owner'we:s-helper.mjs produced empty edges and findings. Node SourceTextModule successfully parsed, linked, and evaluated the apostrophe-containing import. Unused Git dependencies were stubbed to avoid the checkout's missing micromatch dependency.)
   - Also class: attacker-same-user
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
