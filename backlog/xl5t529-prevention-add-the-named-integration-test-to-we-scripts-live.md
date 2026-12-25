---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/read-source.mjs", "we:tools/live-adapters/cost-file.mjs", "we:scripts/live-costs.test.mjs", "we:live-hosted.js", "we:tools/live-adapters/site.mjs", "we:tools/live-adapters/__tests__/read-source.test.mjs", "we:tools/live-adapters/__tests__/cost-file.test.mjs", "we:./__tests__/live-hosted.test.mjs", "we:tools/live-adapters/__tests__/site.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add the named integration test to we:scripts/live-reading-code.test.mjs and run it in the existing test g… (from plateauapp/plateau-app#340 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/read-source.mjs:105` — Add the named integration test to we:scripts/live-reading-code.test.mjs and run it in the existing test gate; this additional guard still needs filing.
2. `we:tools/live-adapters/cost-file.mjs:35` — Add a deterministic contention test to we:scripts/live-cost-history.test.mjs using a controlled lock and exact count assertions, enforced by the existing test gate; this additional guard still needs filing.
3. `we:scripts/live-costs.test.mjs:138` — Add the named stream-lifecycle test to we:scripts/live-costs.test.mjs and enforce it in the existing test gate; this additional guard still needs filing.
4. `we:live-hosted.js:523` — Add two cases to we:scripts/live-retention.test.mjs: a problem delivery with a future `readAt` notes the present time, and one with an older `readAt` sets the alarm at that time plus the kind's days. For the class, run a mutation check over changed lines of we:live-hosted.js in CI.
5. `we:tools/live-adapters/site.mjs:14` — Add a test that runs `ask` against a local HTTP server and asserts that every header we:send.mjs or we:keep.mjs reads arrives. A check could also compare the `headers.get('x-...')` names in those files with HEADERS_READ.
6. `we:tools/live-adapters/cost-file.mjs:35` — Add tests for a fresh lock, a lock older than 10 seconds and a read-only folder, and branch on `error.code === 'EEXIST'`. A lint rule against catch blocks that ignore the error of an exclusive open would catch the class.
7. `we:tools/live-adapters/read-source.mjs:105` — Add a `readSource` test with one malformed log line that asserts no `x-reading`, and a reader test where only `more` changes that asserts a second snapshot event. The same changed-line mutation check would catch the class.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#340@e8dab228e421693934527d1f7ac554c1ef89d833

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
