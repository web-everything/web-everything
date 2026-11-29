---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/open-pr.mjs", "we:scripts/operations/open-pr-io.mjs", "we:scripts/operations/__tests__/open-pr.test.mjs"]
dateOpened: "2026-11-28"
tags: [testing, prevention]
---

# Require a PR-body result for every live-proof Acceptance item

Add a PR-body gate requiring a recorded result for each Acceptance item marked as live proof. A test-plan pointer alone must not count as a result, and a passing unit suite must not stand in for observations of the running system.

## Source and current gap

Filed for PR #7603, review `security/test-coverage` (2026-11-29T04:15:39Z, reviewed head `697e72ef984b0095bb61281444cef4428a6f5b6d`). This card records the owed prevention; it does not implement the gate or claim the missing proof was collected.

The OVERLAY-SHA-PIN PR body points to prep Acceptance and Test plan sections but records no Acceptance item 4 live results. Item 4(c) requires live daemon clones to resolve `audited-only` and running daemons not to set the overlay follow knob. Host state cannot be established by a fixture test. The reviewer separately confirmed the item 3 migration inventory: no migrated fixture adds environment-only `follow`, and the removed assertion was replaced by a stricter value. Item 3 needs no standing test because runtime already refuses environment-only `follow`.

## Acceptance

- [A1] **Executable** — Add a named gate test in `we:scripts/operations/__tests__/open-pr.test.mjs` using an Acceptance list with multiple live-proof items. Refuse a PR body missing any item's result and name each missing item. A body containing only a prep path or test-plan pointer fails; a complete per-item result mapping passes.
- [A2] Each recorded result identifies the Acceptance item, observation command or method, outcome, and evidence location. An explicit blocked or unavailable result must be surfaced as incomplete live proof, never as a pass. A unit-test result cannot satisfy an item marked as live proof.
- [A3] Exercise the real open-PR operation wiring: missing or unreadable Acceptance evidence refuses before creating a PR; the complete mapping permits the existing path. Cover repeated item labels from different source cards, an empty result, and a failed evidence read so omissions cannot silently disappear.
- [A4] Run `npm run test:unit --` with the test file `we:scripts/operations/__tests__/open-pr.test.mjs` (strip the repo qualifier in argv) and record red/green receipts. Include an OVERLAY-SHA-PIN-shaped fixture with item 4(c) missing and then explicitly recorded; do not invent host observations for the historical PR.

## Planned Acceptance-to-test manifest

These are planned cases, not implemented tests. Every case belongs in `we:scripts/operations/__tests__/open-pr.test.mjs`.

| Item | Planned case name | Observable assertions |
| --- | --- | --- |
| A1 | `requires every live-proof item result` | Multiple live items with one or all results missing refuse and list every missing source-scoped identity; prep/test-plan pointers alone refuse; a complete mapping passes. |
| A2 | `rejects incomplete or substituted live proof` | Parameterize missing item identity, command/method, outcome and evidence location, plus empty results. Each refuses with its missing field; blocked/unavailable observations remain incomplete, and unit-only results never count as live proof. A complete observed result passes. |
| A3 | `validates scoped evidence before PR creation` | Invoke the operation with a create-PR spy: missing, unreadable or truncated Acceptance sources refuse with zero creates; repeated labels in distinct cards require distinct results; quoted examples cannot substitute. Re-read changed body/source evidence; a complete mapping creates exactly once. |
| A4 | `requires the OVERLAY-SHA-PIN item 4(c) observation` | The historical-shaped fixture refuses when 4(c) is missing and accepts an explicitly recorded synthetic observation; fixtures are labelled synthetic and claim no historical host proof. Record red/green receipts for the named A1–A3 cases. |

## Non-goals

- [N1] Do not run live probes automatically or infer their success from green CI. The gate checks recorded coverage and exposes incomplete proof; reviewers still assess the evidence.
- [N2] Do not add a standing test for OVERLAY-SHA-PIN Acceptance item 3's one-time fixture migration.

## Edge cases this change must handle

- **Untrusted text / normalization** — Treat PR bodies and Acceptance text as data. Match explicit item identities scoped to their source; quoted examples and unrelated prose cannot satisfy missing results.
- **Truncated reads / resource bounds** — Missing, unreadable or incomplete Acceptance input fails with a named reason and a request to supply complete evidence.
- **Shared state / state over time** — Validate the actual proposed body and Acceptance sources at the operation boundary; do not reuse coverage after either changes.
- **Identity / trust boundary** — A recorded author claim is evidence to review, not independent attestation that a probe passed.
- **Recovery** — Once omitted results are supplied, the same gate can proceed through the normal open-PR path without a bypass flag.

## Related work

Card #6752 concerns card lint and Acceptance-to-test manifests. Its owed deterministic gate must require each executable behavioral Acceptance guarantee to map to a repository-qualified test file, concrete planned case name and observable assertions, including every required field and failure variant (not only result completeness). This item covers the distinct PR-body requirement to record results of live-proof Acceptance items.
