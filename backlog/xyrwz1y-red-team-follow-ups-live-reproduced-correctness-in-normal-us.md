---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/constellation-boundary.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8056 (head 26753bbaf)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8056 (reviewed head `26753bbafa2a4033bcc330e9033d5a367b4ebf51`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/constellation-boundary.mjs:169` — (edge-case, degraded) Deleting a resolution candidate can introduce an import without attributing the finding to the deleted file.
   - Scenario: Classify contracts/** as standard-def and scripts/** as longshore, with an explicit standard-def override for we:scripts/a.mjs. Let we:contracts/x.ts import '../scripts/a', with both we:scripts/a.mjs and we:scripts/a.ts present. Initially there are no findings. Remove we:scripts/a.mjs from the tracked inventory: resolution switches to we:scripts/a.ts and produces constellation-boundary-new. Its file attribution omits we:scripts/a.mjs, so both scope partitions return zero blockers for the sole changed file. The finding should also block a run scoped to the deletion that caused it.
   - Class: live-reproduced (basis: A read-only Node probe executed the actual collectEdges, checkEdges, partitionLocal and partitionFindings functions. The baseline returned no findings; after deletion, the comparison returned one finding but both changed-file scopes returned zero blockers. Only the unused merge-base dependency was stubbed; the full CLI was not run.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:scripts/lib/constellation-boundary.mjs:177` — (edge-case, degraded) Removing production use of a fixture causes an unattributed stale-list finding.
   - Scenario: With contracts/** classified standard-def and scripts/** longshore, let we:contracts/entry.ts import './__fixtures__/helper', and let we:contracts/__fixtures__/helper.ts import 'we:../../scripts/a.mjs'. Allowlist the helper-to-script edge both locally and on main. Initially this passes. Remove only the import in we:contracts/entry.ts: the helper becomes test-only, causing constellation-boundary-stale. The finding names the helper, target and configuration files but omits we:contracts/entry.ts. Both scope partitions therefore return zero blockers for the only edited file. The stale finding should block that e
   - Class: live-reproduced (basis: A read-only Node probe using the actual collection, comparison and scope-partition functions observed a clean baseline, then one stale finding and zero blockers in both scopes limited to we:contracts/entry.ts. This exercises the supported nonempty-allowlist case. Only the unused merge-base dependency was stubbed; the full CLI was not run.)
   - Also class: correctness-in-normal-use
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
