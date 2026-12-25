---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/alpha-files.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#341 (head 1957009b8)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#341 (reviewed head `1957009b8d2fe9dbbb4a7d092b6d9650de0b106c`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/alpha-files.mjs:36` — (failing-input, degraded) Source-map stripping deletes text inside a valid template literal.
   - Scenario: Supply we:bundle/worker.js containing "export default { fetch() { return new Response('\n//# sourceMappingURL=example.map\n//#'); }};\n//# sourceMappingURL=we:worker.js.map\n", with the required site files. Run stageBuild followed by takeBuild. Both succeed, but fetch() now returns "\n//#" instead of "\n//# sourceMappingURL=example.map\n//#". The backward scan treats the template's closing line as a comment and deletes literal content. Only the actual trailing source-map comment should be removed.
   - Class: live-reproduced (basis: Executed the actual stageBuild and takeBuild functions using an in-memory filesystem, then imported and evaluated the original and resulting modules. Their response bodies differed as described. This reproduces the helper defect; Wrangler's end-to-end output was not tested.)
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
