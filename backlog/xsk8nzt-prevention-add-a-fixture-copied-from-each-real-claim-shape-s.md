---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/owed-fix-recovery.mjs", "we:scripts/conveyor/__tests__/owed-fix-default-io.test.mjs", "we:scripts/conveyor/__tests__/owed-fix-recovery.test.mjs"]
dateOpened: "2026-12-12"
tags: []
---

# Prevention — Add a fixture copied from each real claim shape (session 'fixing' claim with pid null and ttlMinu… (from web-everything/web-everything#7834 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/owed-fix-recovery.mjs:143` — Add a fixture copied from each real claim shape (session 'fixing' claim with pid null and ttlMinutes, expired lease) with its expected verdict, and file the lease-aware liveness rule as a precondition of RS-7336-2.
2. `we:scripts/conveyor/__tests__/owed-fix-default-io.test.mjs:270` — For each bound, assert on the reads (spy shows zero openSync/readSync for 501 valid claims) and test 500 as accepted; add this to the bounded-read review lens or a mutation check on exported MAX_* constants.
3. `we:scripts/conveyor/owed-fix-recovery.mjs:184` — Add a T3 case with two PR rows of the same number expecting head-unknown; require a named test for any guarantee stated in a comment.
4. `we:scripts/conveyor/owed-fix-recovery.mjs:95` — Add a kill0Probe case for 0, -5 and 1 asserting process.kill is not called.
5. `we:scripts/conveyor/__tests__/owed-fix-default-io.test.mjs:1` — A gate that checks every test name quoted in a prep's Test plan or Live proof exists in the diff's test files.
6. `we:scripts/conveyor/__tests__/owed-fix-default-io.test.mjs:465` — Drop the hash assertion and keep the behavioural not-opted-in check; a lint rule flagging source-file hash literals in tests would catch the class.
7. `we:scripts/conveyor/owed-fix-recovery.mjs:76` — Add a direct test, e.g. `it.each([0,-1,1,1.5,'2'])('kill0Probe refuses %s without calling process.kill')`, asserting process.kill was not called. Longer term, add a check:standards rule: any exported function wrapping process.kill must have a co-located test that passes a pid ≤ 1 and asserts process.kill is not called.
8. `we:scripts/conveyor/owed-fix-recovery.mjs` — Add the duplicate-row regression test and a mutation check that removing duplicate invalidation makes it fail.
9. `we:scripts/conveyor/__tests__/owed-fix-default-io.test.mjs` — Assert zero claim stat/open/read calls in the 501-claim case and require a mutation moving the count check after a claim read to fail that test.
10. `we:scripts/conveyor/owed-fix-recovery.mjs` — Add direct invalid-PID cases and require removal of kill0Probe's validation to fail the named test.
11. `we:scripts/conveyor/owed-fix-recovery.mjs:179` — Add a parameterized test named 'duplicate PR evidence refuses detection even when heads agree' in we:scripts/conveyor/__tests__/owed-fix-default-io.test.mjs, covering equal and differing duplicate heads and asserting no detection, head-unknown, and no liveness probe; it should fail when duplicate invalidation is removed.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7834@fc73ec61f326c490c5e47a2fbd7110cc403b90d6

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
