---
kind: story
size: 2
status: open
scope: ["we:scripts/ci/check-packed-package.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#8330 (head 8c062ad88)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8330 (reviewed head `8c062ad882533530b62fc38069d781f0a378126b`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/ci/check-packed-package.mjs:219` — (edge-case, degraded) Repeated conditions in export arrays cause valid runtime imports to be rejected.
   - Scenario: Use package name "made-up", exports {"./t":[{"node":"we:./x.js"},{"node":"we:./x.d.ts"},"we:./x.js"]}, existing we:x.js and we:x.d.ts files, and we:b.js containing import 'made-up/t'. The new logic includes we:x.d.ts among runtime targets and rejects the package. That target is unreachable: when node is active, the first entry wins; otherwise both conditional entries are skipped. The check should accept this package because every reachable target is we:x.js.
   - Class: correctness-in-normal-use (basis: Node 22.1's packageExportsResolve returned we:x.js with and without the node condition, including import, require and browser condition sets. An in-memory probe of the new target-union logic included we:x.d.ts and failed the declaration check. The full checker was unavailable because TypeScript is not installed in this checkout.)
   - Also class: coverage-or-style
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
