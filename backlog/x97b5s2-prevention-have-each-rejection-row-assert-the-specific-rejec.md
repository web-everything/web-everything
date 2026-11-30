---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/drain-queue-safety.test.mjs", "we:scripts/readiness/__tests__/bundle-scan-tracked-sources-clean.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Have each rejection row assert the specific rejection reason, or have a positive control derive e… (from web-everything/web-everything#7717 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/drain-queue-safety.test.mjs:981` — Have each rejection row assert the specific rejection reason, or have a positive control derive each bad URL from the accepted URL by changing one component. File as a backlog item.
2. `we:scripts/readiness/__tests__/bundle-scan-tracked-sources-clean.test.mjs:14` — Add a report-only pre-PR check that runs scanBundleRange over merge-base..HEAD and names any refused path. File it alongside FORGE-KEYSCAN-TRACKED-SWEEP.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7717@3e0a3dee4ee16272533a9dbaf6e24566462f41ce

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
