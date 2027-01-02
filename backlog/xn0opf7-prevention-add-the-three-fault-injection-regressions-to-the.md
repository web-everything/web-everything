---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/8776-the-lane-save-carries-the-last-three-rare-folder-layouts-or.md", "we:scripts/lane-pool.mjs", "we:scripts/lib/lane-salvage.mjs", "we:scripts/__tests__/lane-pool.test.mjs", "we:scripts/lib/__tests__/lane-salvage.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add the three fault-injection regressions to the required unit suite, asserting refusal and uncha… (from web-everything/web-everything#8356 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/8776-the-lane-save-carries-the-last-three-rare-folder-layouts-or.md:23` — Add the three fault-injection regressions to the required unit suite, asserting refusal and unchanged lane content, and enforce the card’s planned closure gate that resolves named tests to their files.
2. `we:scripts/lane-pool.mjs:6147` — Before the work check, trim and remove fetch what origin lists into the lane without pruning, so that ancestry can be read, and the message names the ref that keeps the lane. Add a required test: a clean lane that is one commit behind origin is removed by trim. Also have the health watch alert when a trim over the cap removes nothing for several days.
3. `we:scripts/lib/lane-salvage.mjs:583` — Give the sweep live origin evidence and bundle against it, or keep the clone when origin/main is not covered by a live tip. Add a sweep case to we:lane-salvage-lost-work.test.mjs in which main is rewritten and the old commit must be restorable from the save.
4. `we:scripts/lib/lane-salvage.mjs:1660` — Pass live origin tips from sweepPoolLeftovers, and test reuse through sweepPoolLeftovers instead of calling salvageLane directly.
5. `we:backlog/8776-the-lane-save-carries-the-last-three-rare-folder-layouts-or.md:23` — Write the three cases, and add the check:standards rule that the card itself describes, which looks up each quoted test case in the file it names.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8356@3c2f7f8ae4aa08c89ecb3fd31bc1fc1282673906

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
