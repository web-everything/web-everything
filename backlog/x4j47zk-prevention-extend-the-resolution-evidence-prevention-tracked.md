---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/3509-the-net-and-jvm-ssr-parsers-mistake-a-prefixed-closing-tag-f.md", "we:backlog/3122-remediate-the-10-red-warn-only-we-docs-a11y-routes-completin.md", "we:backlog/5600-policy-cascade-delivery-policies-resolve-standard-default-pl.md"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Extend the resolution-evidence prevention tracked by card 8761 to require a fixture ID or named t… (from web-everything/web-everything#8027 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:backlog/3509-the-net-and-jvm-ssr-parsers-mistake-a-prefixed-closing-tag-f.md:32` — Extend the resolution-evidence prevention tracked by card 8761 to require a fixture ID or named test, runner and observable assertion before resolving behavioral defect cards.
2. `we:backlog/3122-remediate-the-10-red-warn-only-we-docs-a11y-routes-completin.md:40` — File a preparation check requiring separate omitted-configuration and explicit-override test mappings whenever acceptance changes a default.
3. `we:backlog/5600-policy-cascade-delivery-policies-resolve-standard-default-pl.md:72` — File a preparation gate requiring each migrated consumer to have a named boundary test covering omitted settings, platform values, tool overrides and invalid-value handling.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 1 → #5473, finding 3 → #5360, finding 5 → #5615.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8027@f4f8635d0787bb3da841bc9691855c51528c0f5d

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
