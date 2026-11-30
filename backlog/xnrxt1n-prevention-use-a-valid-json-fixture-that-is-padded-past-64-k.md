---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/wedge-producer.mjs", "we:scripts/lib/protected-path-floor.mjs", "we:scripts/lib/__tests__/wedge-producer.test.mjs", "we:scripts/lib/__tests__/protected-path-floor.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Use a valid-JSON fixture that is padded past 64 KiB, and spy on fs.readSync to assert that no mor… (from web-everything/web-everything#7665 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/wedge-producer.mjs:27` — Use a valid-JSON fixture that is padded past 64 KiB, and spy on fs.readSync to assert that no more than WEDGE_MAX_BYTES+1 bytes are read in total. A review lens could also flag rejection tests whose fixture fails more than one guard at once.
2. `we:scripts/lib/wedge-producer.mjs:112` — Add a test that injects fs.writeFileSync to rename and recreate the directory after writing, then asserts no we:review.json lands in the new directory. The general rule is a review lens requiring each throw-guard in new IO code to have a fault-injection test.
3. `we:scripts/lib/wedge-producer.mjs:16` — Add a test that injects a fake fs whose readSync reports a file larger than the bound and counts the bytes requested. Assert the total is at most WEDGE_MAX_BYTES + 1 and that readFileSync is never called. Separately, a standards rule could flag comments that say 'at most' or 'bounded' in a function without a matching test assertion on read length.
4. `we:scripts/lib/wedge-producer.mjs:16` — Add a deterministic instrumented-filesystem test enforcing the 65,537-byte read ceiling, including partial reads and file growth.
5. `we:scripts/lib/wedge-producer.mjs:40` — Add parameterized rejection tests named inspector_rejects_unsafe_counts, inspector_rejects_invalid_sequence_order, inspector_rejects_out_of_window_sequences, inspector_rejects_excess_ticks, and inspector_rejects_mixed_generations.
6. `we:scripts/lib/protected-path-floor.mjs:258` — Add a deterministic filesystem-spy test asserting exclusive creation before rename and no rename when exclusive creation fails.
7. `we:scripts/lib/wedge-producer.mjs:16` — Add a deterministic instrumented-filesystem test that exercises short reads and growth and asserts at most 65,537 bytes are read.
8. `we:scripts/lib/wedge-producer.mjs:40` — Add parameterized negative inspector tests with otherwise-valid snapshots, changing one invariant per case and asserting ok:false.
9. `we:scripts/lib/wedge-producer.mjs:111` — Add a deterministic filesystem fixture that supplies an existing temporary path and checks exclusive creation, unchanged bytes, and absence of publication.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7665@7c997646a0555cc16e04ce785a1e01674434352e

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
