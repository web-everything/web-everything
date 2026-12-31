---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci-card-only.mjs", "we:scripts/ci/__tests__/ci-standards-tier.test.mjs", "we:scripts/__tests__/ci-card-only.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Run the 'we:AGENTS.md rides along with new counts only' case with --spec-tier=1 as well: new coun… (from web-everything/web-everything#8247 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci-card-only.mjs:281` — Run the 'we:AGENTS.md rides along with new counts only' case with --spec-tier=1 as well: new counts give tier=spec, changed rules give light=false. More generally, use a describe.each over both tiers for every guard in the shared pass loop.
2. `we:scripts/ci-card-only.mjs:280` — Add a two-entry merge_group fixture: entry 1 changes the we:AGENTS.md rules, entry 2 changes only counts plus a standards file, --base is entry 1 and fresh main is the root. Expect light=false.
3. `we:scripts/ci-card-only.mjs:102` — Allow an optional middle part in the pattern, such as (AGENTS|CLAUDE|GEMINI|SKILL)(\.[a-z]+)?\.md, and add both names to the refused cases in we:scripts/ci/__tests__/ci-standards-tier.test.mjs.
4. `we:scripts/ci/__tests__/ci-standards-tier.test.mjs:70` — Add a parameterized test covering every promised agent filename at root and nested paths for both tier classifiers, with explicit false assertions; this guard must be filed.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8247@803d3f799a32b218bfd41ed7d84541f60f2d138b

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
