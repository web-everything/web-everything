---
kind: story
size: 2
status: open
scope: ["we:scripts/readiness/__tests__/bundle-scan-tracked-sources-clean.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7923 (head 19dc02b77)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7923 (reviewed head `19dc02b7710ef142ffe3a66114c0d31597eef1b1`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/readiness/__tests__/bundle-scan-tracked-sources-clean.test.mjs:50` — (failing-input, degraded) The promised dependency selection drops this contract under the real test limit.
   - Scenario: Change only we:scripts/check-standards-rules.mjs. Building the actual tracked-file graph and calling selectRelatedTests with repository defaults maxTests=40 and maxDepth=2 finds 1182 reachable tests and 49 direct tests, selects 40, and omits we:scripts/readiness/__tests__/bundle-scan-tracked-sources-clean.test.mjs. Its DEFERRED_SCAN_TESTS entry provides no scanner fallback. The new selection contract nevertheless passes because its synthetic graph contains only one test. The dedicated credential regression check should remain selected for every promised dependency under the configured gate limits.
   - Class: live-reproduced (basis: Read-only execution of the actual graph builder and selector against tracked repository sources reproduced the omission. The configured limits are recorded in we:scripts/verify-settings.json.)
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
