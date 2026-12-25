---
kind: story
size: 3
status: open
scope: ["we:scripts/ci/__tests__/shard-assign.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Two deterministic gates: a blocking check that every tracked test-named file is discovered by som… (from web-everything/web-everything#7975 review)

Filed mechanically by the unattended review loop (#2749) — every finding below reduced web-everything/web-everything#7975's review (reviewed head `537de9556089901a547ad4d072cfc2c422dc2557`) to prevention-outstanding by naming a guard neither captured nor filed:
1. `we:scripts/ci/__tests__/shard-assign.test.mjs:93` — Two deterministic gates: a blocking check that every tracked test-named file is discovered by some configured suite, and a scanTestTampering finding for renames from a blocking suite into none. Both are already filed by this PR as backlog card #8760 (A1 to A3), so no new filing is needed. preventionCaptured is false only because no gate exists yet.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 1 → #5360, finding 3 → #5360, finding 4 → #5473.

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
