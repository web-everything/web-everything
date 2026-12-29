---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/__tests__/trusted-pr-text.test.mjs", "we:scripts/conveyor/stuck-pr-watch.mjs", "we:skills-src/conveyor/fix-agent-brief.md", "we:scripts/conveyor/convert-advisory-dispatch.mjs", "we:scripts/conveyor/__tests__/stuck-pr-watch.test.mjs", "we:scripts/conveyor/__tests__/convert-advisory-dispatch.test.mjs"]
dateOpened: "2026-12-28"
tags: []
---

# Prevention — Use a deterministic check that rejects any protected field in direct PR reads, with negative fixt… (from web-everything/web-everything#8154 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/__tests__/trusted-pr-text.test.mjs:120` — Use a deterministic check that rejects any protected field in direct PR reads, with negative fixtures for comments alone, title/body alone, and reordered fields.
2. `we:scripts/conveyor/__tests__/trusted-pr-text.test.mjs:120` — Make the rule a `check:standards` scan over the dispatched briefs: refuse any `gh pr view` or `gh issue view` whose `--json` list contains `comments`, `reviews`, `title` or `body`, and any `--comments` flag. Include planted lines that must fail.
3. `we:scripts/conveyor/stuck-pr-watch.mjs:128` — Assert in both tests that the `--jq` argument selects the account type, or run the projection through a real `jq` on a small REST fixture.
4. `we:skills-src/conveyor/fix-agent-brief.md:151` — Have the brief send exit 3 to the stand-down and exit 1 to `blocked-on-infra`, with a brief test asserting that both exit codes are named with their own route.
5. `we:scripts/conveyor/convert-advisory-dispatch.mjs:136` — File a card to move the shared marker gate to a read that carries the account type, or to feed the converter from readTrustedPrText, with a test case for a User account that has a bare App login.
6. `we:scripts/conveyor/__tests__/stuck-pr-watch.test.mjs:76` — Extend the named timeline test with a deterministic assertion that the gh jq projection extracts actorType from actor/user.type; removing that extraction must make the test fail.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8154@c8efc225855ad0d1a85b27d5c6bbec935131bdbe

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
