---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/unknown-prefix-scan.mjs"]
dateOpened: "2026-12-13"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7841 (head 341e633a5)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7841 (reviewed head `341e633a5bc5944e7be71280e381cf13047154d1`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/unknown-prefix-scan.mjs:21` — (edge-case, degraded) Clearance misses an unknown prefix following a bare glob.
   - Scenario: Scan one card containing status: open and scope: ["src/* outside:src/*.mjs"]. The scan returns cleared: true, flagged: [], and exit code 0. Its normalization preserves this entry as one whitespace-separated string, so deliveryLocusForScope misses outside. The production loader's second normalization produces we:src/* and outside:src/*.mjs, which admission rejects. The scan should flag outside and exit 1.
   - Class: live-reproduced (basis: Reproduced with the checked-out scan, real gray-matter parser, and production normalizeScope. Supplied the nonempty one-card corpus through runUnknownPrefixScan's injected directory/read functions; observed false clearance and exit 0. Applying the loader's second normalization exposed unknown: [outside].)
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
