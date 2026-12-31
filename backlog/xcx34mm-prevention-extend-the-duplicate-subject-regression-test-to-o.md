---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/holds/details.ts", "we:scripts/live-adapter-parts.test.mjs", "we:tools/live-adapters/adapters/holds.mjs", "we:src/plateau/now-screen.ts", "we:src/plateau/types/plan/now.ts", "we:src/plateau/types/plan/views.ts", "we:tools/live-adapters/adapters/parts.mjs", "we:src/plateau/data/detail.ts", "we:src/plateau/data/live.ts", "we:src/plateau/types/holds/__tests__/details.test.mjs", "we:tools/live-adapters/adapters/__tests__/holds.test.mjs", "we:src/plateau/__tests__/now-screen.test.mjs", "we:src/plateau/types/plan/__tests__/now.test.mjs", "we:src/plateau/types/plan/__tests__/views.test.mjs", "we:tools/live-adapters/adapters/__tests__/parts.test.mjs", "we:src/plateau/data/__tests__/detail.test.mjs", "we:src/plateau/data/__tests__/live.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Extend the duplicate-subject regression test to open the figure and assert that its list represents exact… (from plateauapp/plateau-app#422 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/holds/details.ts` — Extend the duplicate-subject regression test to open the figure and assert that its list represents exactly the counted subjects.
2. `we:scripts/live-adapter-parts.test.mjs` — Add a deterministic regression test instrumenting filesystem reads and asserting the maximum bytes consumed for both JSON counts and JSONL histories.
3. `we:tools/live-adapters/adapters/holds.mjs:23` — Add a lib reader for files that are public but trusted: it allows reading by others and refuses group or world write and foreign owners. Add a holds test with a 0o666 policy, and a check:standards rule that a change from readOwnJson to readJson in an adapter needs such a test.
4. `we:src/plateau/now-screen.ts:115` — Add a now-screen test that keeps the drawn Copy button, calls showSignedOut without a storage event, presses the button and expects writeText not to be called. Run a mutation check on the `allowed()` guards in this file.
5. `we:src/plateau/types/plan/now.ts:69` — Add a deterministic rendering test that counts record accesses for increasing numbers of held groups and asserts approximately linear growth before expanding the list.
6. `we:src/plateau/types/holds/details.ts:113` — Add a deterministic figure-to-list agreement test with multiple holds on one thing for each affected list.
7. `we:src/plateau/types/plan/views.ts:361` — Gate cross-page review requests with a parameterized agreement test covering complete, days-cut, and verdicts-only snapshots.
8. `we:tools/live-adapters/adapters/parts.mjs:9` — Add a deterministic instrumented-I/O test asserting byte limits for both JSON and history reads.
9. `we:src/plateau/data/detail.ts:731` — Add a unit test: mount a detail, call earlier(map), check that the past bar's title still says the true distance from now, then unmount and check that ago() counts from Date.now(). More generally, add a lint or review rule that every module-level setter like countFromEarlier or readingIsCut needs a matching reset on the unmount path.
10. `we:src/plateau/data/live.ts:937` — Add a case to we:live-lost.test.ts that stubs nothingSent() to true, fires open and then error, and expects 'lost' with no timer advance. More broadly, add a review lens that pairs every inline "is said at once / never" comment with a named test.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#422@1aa43311b10dc62a67980f84fedb8b3ba7aec91f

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
