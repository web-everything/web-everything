---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/merge-ai-prs.mjs", "we:scripts/__tests__/merge-ai-prs.test.mjs"]
dateOpened: "2026-12-05"
tags: []
---

# Prevention — Add a review lens or fixture rule: any new pre-merge gate in main() that compares against listedH… (from web-everything/web-everything#7788 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/merge-ai-prs.mjs:6690` — Add a review lens or fixture rule: any new pre-merge gate in main() that compares against listedHeadSha needs a CLI case with a non-dry-run rebase-drop (or must explicitly skip v.rebaseDrop === 'rebased' candidates and leave them to the revalidation bucket). Concretely, add a drain-workflow-edit-cli case that simulates a rebased verdict under the waiver.
2. `we:scripts/merge-ai-prs.mjs:6690` — Add a CLI or plan-level test that removes listedHeadSha from a waiver candidate and asserts the outcome (defer, or that the merge binds to the checked head). More generally, a check:standards or review rule that flags `a || b` fallbacks feeding a fail-closed 'missing input' guard unless a test covers the fallback.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7788@8fd47f5bb47b5c03013f0c63cb10921c238c484a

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
