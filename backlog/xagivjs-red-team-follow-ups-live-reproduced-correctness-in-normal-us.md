---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/pr-size-admission.mjs"]
dateOpened: "2026-12-15"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7872 (head e1166dcf5)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7872 (reviewed head `e1166dcf5f9b50f40cb56b1d0da6388db574d3f5`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/pr-size-admission.mjs:157` — (edge-case, degraded) Exempting a parent makes already-landed descendant lanes fail admission
   - Scenario: Create history O → P → S → H, with lane/parent at P, lane/landed-child at S, and lane/own at H. Main contains a cherry-picked or squashed copy of S's own patch, while P remains unmerged. Persist a green record for P and submit H against main with continues=lane/parent(at)&lt;P-sha&gt;. The checker refuses lane/landed-child: skipping P removes it from the candidates used to subtract inherited ancestry, so S is incorrectly judged together with P's unlanded patch. Admission should succeed because P is explicitly exempted and S's own patch has landed. The same fixture passes with base=lane/parent.
   - Class: live-reproduced (basis: Executed the actual checker and publishing runner against an injected Git history; the runner refused and submitted only --check. Repeated the checker probe using real Git patch-id --verbatim comparisons, obtaining the same false refusal. No concurrency or attacker assumptions are required.)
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
