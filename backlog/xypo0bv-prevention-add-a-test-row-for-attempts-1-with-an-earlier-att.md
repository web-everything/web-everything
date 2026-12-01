---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/label-swap-reconcile.mjs", "we:skills-src/review/SKILL.md", "we:scripts/operations/__tests__/label-swap-reconcile.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Add a test row for attempts 1 with an earlier-attempt comment, asserting unknown (for example a p… (from web-everything/web-everything#7726 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/label-swap-reconcile.mjs:46` — Add a test row for `attempts > 1` with an earlier-attempt comment, asserting `unknown` (for example a `prior-attempts-unwindowed` reason) rather than `not-landed`. More broadly, a review rule: any classifier that trusts a 'last' field must have a test with a non-default count.
2. `we:skills-src/review/SKILL.md:141` — Add a PR-body gate: when the diff touches a file whose doc demands live proof (for example a `live-proof-required:` marker), require a fenced live-output block in the PR description before review starts.
3. `we:scripts/operations/label-swap-reconcile.mjs:132` — Add a case to the 'refuses mutation and method/payload overrides' it.each that only the flag allowlist catches, e.g. ['api','graphql','--input','body=we:req.json','-f','query=query{viewer{login}}']. More generally, run a mutation check (e.g. a Stryker or a check:standards mutation lane) over read-only/refusal seams so that a guard no test depends on is flagged.
4. `we:scripts/operations/label-swap-reconcile.mjs` — Add a deterministic adapter test that captures the throttled subprocess options and asserts finite timeout and output limits.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7726@132901cdb863cdac5925a7014efd08badbcacc06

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
