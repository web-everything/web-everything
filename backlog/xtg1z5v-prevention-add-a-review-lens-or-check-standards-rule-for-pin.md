---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/__tests__/fix-executor-routing.test.mjs", "we:docs/agent/platform-decisions.md", "we:scripts/operations/__tests__/ci-heal-pr-dispatch.test.mjs"]
dateOpened: "2026-12-14"
tags: []
---

# Prevention — Add a review-lens or check:standards rule for 'pin' docs that cite executable tests: every quoted… (from web-everything/web-everything#7853 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/__tests__/fix-executor-routing.test.mjs:64` — Add a review-lens or check:standards rule for 'pin' docs that cite executable tests: every quoted or paraphrased operator-facing reason phrase in the doc section must appear as a literal in the cited test files. The cheap fix here is to extend the two toContain/stringContaining assertions to include 'wait for quota reset or clear provider hold'.
2. `we:docs/agent/platform-decisions.md:6537` — Add a PR-template or write-gate check that requires the Acceptance, Risks and Test plan sections from the prep to be inlined or linked by a resolvable path in the PR body.
3. `we:scripts/conveyor/__tests__/fix-executor-routing.test.mjs` — Add a deterministic combined-input regression test that distinguishes maximum progression from additive progression.
4. `we:scripts/operations/__tests__/ci-heal-pr-dispatch.test.mjs` — Extend the deterministic wrapper test matrix to exercise explicit overrides against an opposing default.
5. `we:docs/agent/platform-decisions.md:6554` — Add a deterministic combined-input regression test that distinguishes maximum from addition.
6. `we:scripts/conveyor/__tests__/fix-executor-routing.test.mjs:27` — Parameterize the routing matrix over explicit codex-first and omitted settings so both paths are deterministically checked.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7853@dea1e68dcfa28282c6c1a9f5ac7d21b569de680d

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
