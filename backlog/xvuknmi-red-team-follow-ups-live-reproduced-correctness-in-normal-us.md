---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/review-loop-policy.mjs", "we:scripts/operations/review-pr.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8174 (head 61f2e8c05)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8174 (reviewed head `61f2e8c059fe4e9642fea7898211838061c28d9b`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/review-loop-policy.mjs:368` — (edge-case, degraded) Long-form repository prefixes produce malformed card citations
   - Scenario: Call buildRoundCardsFilingInput for frontier-ui/frontierui with a finding citing frontierui:package.json at line 3. The digest contains 'frontierui:fui:package.json:3', while the scope correctly contains frontierui:package.json. The basename pass exempts only short prefixes and inserts fui: inside the existing long prefix. Preserve the existing prefix or canonicalize it once so the citation resolves.
   - Class: live-reproduced (basis: A read-only Node probe of the exported builder reproduced the malformed anchor. Unavailable unrelated dependencies used throw-on-use substitutes; none were invoked.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:scripts/operations/review-pr.mjs:3198` — (failing-input, degraded) Deferred findings of different kinds are collapsed before filing
   - Scenario: Provide two later-round deferred advisory findings with file we:blocks/button/button.ts, line 8, summary 'the label wraps', cosmetic impact, and categories codex-correctness/style and codex-correctness/layout. The new insertion keeps only the style finding because cardKey ignores category. The new finding-key scheme assigns these distinct keys, but the layout finding never reaches filing. Deduplication should preserve both kinds.
   - Class: correctness-in-normal-use (basis: Executing the exact reducer insertion block in memory produced one follow-up from these two inputs; roundCardsFindingKeys produced two distinct keys. The existing later-round classifier preserves both findings before this insertion. No attacker or concurrency is required.)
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
