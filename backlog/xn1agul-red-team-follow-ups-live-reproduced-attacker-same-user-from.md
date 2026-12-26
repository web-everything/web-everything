---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/constellation-boundary.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, attacker-same-user] from web-everything/web-everything#8067 (head 4a447d645)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8067 (reviewed head `4a447d645436d980fc9a5ceb024e5a13fcd05bde`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/constellation-boundary.mjs` — (edge-case, degraded) Line comments ending with a lone carriage return hide fixed imports
   - Scenario: Put require(// comment followed by a literal U+000D, then "we:../scripts/lib/target.cjs"); in we:contracts/x.cjs, with we:scripts/lib/target.cjs present. JavaScript ends the comment and calls require with the blocked path. collectEdges returns no edges and checkEdges returns no findings. gapSkipper recognizes only U+000A as a comment terminator. It should recognize all JavaScript line terminators and report constellation-boundary-new.
   - Class: live-reproduced (basis: Reproduced using the actual collectEdges/checkEdges implementation and vm execution capturing the require argument. Replacing U+000D with U+000A produces the expected finding. Missing, unused dependencies were stubbed in memory; these probes did not invoke them.)
   - Also class: attacker-same-user
   - Claude's re-check: demonstrated break
2. `we:scripts/lib/constellation-boundary.mjs` — (edge-case, degraded) An escaped backtick in a query hides subsequent fixed choice arms
   - Scenario: In we:contracts/x.cjs use require('we:./local.cjs?v=\'tail' && "we:../scripts/lib/target.cjs"); with we:contracts/local.cjs and we:scripts/lib/target.cjs present. JavaScript calls require with we:../scripts/lib/target.cjs, but collectEdges and checkEdges return empty lists. TEMPLATE mistakes the escaped backtick for the closing delimiter, so pathsIn never reaches the && arm. It should find the actual closing backtick and report the blocked import. Removing the escaped backtick restores detection.
   - Class: live-reproduced (basis: Executed the exact expression in vm and compared checker results against a control without the escaped backtick. The blocked address contains no escapes; the escape occurs only in the preceding local query. Unused dependency imports were stubbed in memory, with throwing stubs confirming they were never invoked.)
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
