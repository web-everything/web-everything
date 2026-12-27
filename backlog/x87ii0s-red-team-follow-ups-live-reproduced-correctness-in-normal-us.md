---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/usage/details.ts"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#379 (head a68eb4d8a)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#379 (reviewed head `a68eb4d8a23ae21f8a47b34cbaafe434c099851d`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/usage/details.ts:114` — (edge-case, degraded) Merged groups produce incorrect session counts and per-session rates
   - Scenario: Record five sessions each for projects A, B and C, each using 100 new tokens. Before importing that day, restrict the reader's project allow-list to C. takeFile merges A and B into Other with 1,000 tokens but sessions=5, retaining the maximum constituent count because overlap is unknown. Open that day's Project → Other detail: it displays 'Sessions: 5' and 'New tokens a session: 200', although those ten sessions averaged 100 tokens. Treat the count as a lower bound and omit the exact per-session rate when the distinct count is unavailable.
   - Class: live-reproduced (basis: A read-only probe generated valid records with finished(), passed them through takeFile(), and evaluated the unchanged shareDetail/model logic in memory with formatting helpers isolated. It reproduced the incorrect count and rate. This requires an ordinary project allow-list change, without an attacker or concurrency.)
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
