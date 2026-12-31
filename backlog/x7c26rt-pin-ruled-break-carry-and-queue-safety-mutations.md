---
kind: story
status: open
size: 3
dateOpened: "2026-12-31"
scope: ["we:scripts/lib/__tests__/rebase-verdict-carry.test.mjs", "we:scripts/lib/__tests__/drain-mq-retry-freeze-ejection.test.mjs", "we:scripts/lib/drain-queue-safety.mjs", "we:.github/workflows/"]
tags: [review-prevention]
---

# Pin ruled-break carry refusals and queue-safety mutations from PR 8266

File the later-round advisory coverage suggestion and queue-safety prevention from PR #8266 without expanding its carry implementation. A ruled-on source-head break must still prevent carrying a later clean result. Queue logs must agree with their final held list and contain exactly one final HOLD line.

## Acceptance

- [A1] **Executable** — Add a parameterized test named `refuses clean carry after a ruled-on source-head break` to we:scripts/lib/__tests__/rebase-verdict-carry.test.mjs. Cover a human ruling and an operator-card release followed by a clean result; both refuse carry. Run it in the existing affected-test gate.
- [A2] **Executable** — Run changed-line mutation checks for the queue-safety modules in CI. Removing the companion's zero-blocking-row check or allowing two final HOLD lines must redden the named cases in we:scripts/lib/__tests__/drain-mq-retry-freeze-ejection.test.mjs. Those two cases are added by this repair; this card tracks their CI mutation enforcement.

## Non-goals

- [N1] Changing carry eligibility, queue retry caps or queue admission policy.

## Edge cases this change must handle

1. **Untrusted text** — Contradictory gate logs refuse retry clearance.
2. **Truncated reads** — Incomplete logs remain refused; mutation execution must report incomplete runs.
3. **Shared state files** — n/a: test fixtures and isolated CI mutation workspaces only.
4. **Fail closed** — An unexecuted mutation or missing named test is not a passing check.
5. **Identity scoping** — Match the source head and the PR in carry and queue fixtures.
6. **State over time** — Test break, authenticated release, then clean result in that order.
7. **Who wrote it** — Use the production trusted-account fixture shapes for rulings and operator-card markers.
