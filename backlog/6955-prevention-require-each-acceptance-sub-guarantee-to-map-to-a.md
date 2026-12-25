---
bornAs: xjpmpcu
kind: story
size: 3
parent: "4075"
status: closed
closedReason: duplicate
closedInto: "6697"
dateResolved: "2026-12-25"
scope: ["we:backlog/5745-drain-no-merge-while-a-fix-or-ci-heal-claim-is-live.md", "we:scripts/backlog.mjs", "we:scripts/check-standards-rules.mjs", "we:scripts/__tests__/"]
dateOpened: "2026-10-23"
tags: []
---

# Prevention — Require each acceptance sub-guarantee to map to a named planned test and observable assertion, in… (from web-everything/web-everything#5843 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/5745-drain-no-merge-while-a-fix-or-ci-heal-claim-is-live.md:28` — Require each acceptance sub-guarantee to map to a named planned test and observable assertion, including configuration-absent controls for default guarantees; enforce completeness with a structured acceptance-to-test mapping gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#5843@f533a36c1c1bd7ca618c17b64fc2329397b4a7d4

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

## Also raised by PR #7983 — resolution coverage

The changes-requested review of web-everything/web-everything#7983, posted 2026-12-25T02:41:57Z, owes both guards below. This card remains open; these checks and test cases are planned, not implemented.

1. Finding 1, #6290: require resolution evidence to map every acceptance behavior to a repository-qualified test file, an existing named case and its observable assertion; mechanically reject incomplete mappings. A rejection test does not establish card generation or acceptance pre-filling.
2. Finding 2, #7935: require separate mappings for every enumerated input form, including clone-folder names, event labels and aliases. Run a deterministic completeness check before resolution; a label or alias mapping cannot stand in for an omitted clone-name case.

### Planned acceptance-to-test mappings for these guards

All cases below belong in the planned file we:scripts/__tests__/backlog-resolution-evidence.test.mjs. The future implementation must wire the shared check into both the resolution command and standards validation, so direct status edits also fail validation.

| Behavior | Planned named case | Observable assertion |
| --- | --- | --- |
| Every behavior has complete resolution evidence | "rejects incomplete resolution evidence: %s" | Independently omit a behavior ID, repository-qualified file, named case or observable assertion; assert refusal naming the missing field and behavior. |
| Generation evidence reaches the producer | "rejection evidence cannot resolve pre-filling" | A #6290 fixture containing only a placeholder-rejection case refuses with pre-filling identified as uncovered; a fixture mapping a producer case that checks the generated acceptance items passes. |
| Every enumerated input form is covered | "rejects an unmapped input form: %s" | Remove clone-folder, event-label and alias rows independently from a #7935 fixture; each omission refuses and identifies that input form. Complete rows assert the resolved daemon identity. |
| Resolution requires observed tests | "planned or missing cases cannot resolve a card" | Explicitly planned cases, nonexistent files and absent named cases refuse resolution; complete mappings to existing cases pass the completeness check. Planned mappings may still describe open work. |
| Both resolution entry paths enforce the check | "resolution command and standards reject incomplete mappings" | On temporary card fixtures, the resolution command refuses before changing status, and standards validation rejects a directly edited resolved card with the same missing mapping. |

Run the planned file we:scripts/__tests__/backlog-resolution-evidence.test.mjs as a focused unit suite from the WE checkout when implementing these guards. A passing completeness check establishes mapping completeness; reviewers must still inspect the cited assertions and execution evidence before accepting a behavioral claim.

## Closed 2026-12-25 (backlog review)

Merged into #6697, which applies the planning rule this item asks for.
