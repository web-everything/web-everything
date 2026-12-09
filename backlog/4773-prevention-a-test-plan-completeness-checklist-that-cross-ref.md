---
bornAs: xb5nd1h
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/2693-auto-case-taxonomy-webcases-incl-error-latency-families.md", "we:scripts/check-standards.mjs", "we:scripts/prep-trace.mjs", "we:scripts/__tests__/prep-trace.test.mjs"]
dateOpened: "2026-10-01"
tags: []
---

# Prevention — A test plan completeness checklist that cross-references all stated design guarantees with the correspo… (from chalbert/web-everything#3349 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/2693-auto-case-taxonomy-webcases-incl-error-latency-families.md` — A test plan completeness checklist that cross-references all stated design guarantees with the corresponding test plan bullets.
2. `we:backlog/2693-auto-case-taxonomy-webcases-incl-error-latency-families.md` — Automated traceability linking design assertions directly to test plan scenarios to ensure no dropped clauses.

## Additional prevention debt — PR #7805

The 2026-12-09 security review of PR #7805 found that a designed-changes audit
shipped without the prep's validation, record isolation, or prompt guarantees,
while its tests remained green. All four findings request the same deterministic
prep-to-PR trace gate; track that work here rather than opening duplicate cards.

- Parse the supplied prep's Test plan and require every owned `D<n>` identifier
  in an executable named test (or test-name tag) in the PR's changed test files.
  A mention in a comment or an unchanged test must not satisfy the gate.
- Refuse missing, unreadable, truncated, duplicate or ambiguously scoped plans
  with a diagnostic naming the missing evidence. Multi-slice plans must declare
  ownership explicitly: S1 cannot claim S2 extractor tests.
- Wire the gate into build or PR admission. Test the producer and consumer:
  removing a named test, changing its id, moving it outside the changed files,
  or claiming another slice's test must prevent admission.
- Require scratch-copy mutation receipts for the prep's declared mutants. For
  the designed-changes prep these are M1–M11, with M2 belonging to S2; a surviving
  mutant, missing receipt, wrong source hash or failed restoration must refuse.
- Preserve the audit unit invariant added in PR #7805: every appended record
  from a run with `flags.designed` carries `designedSha256` and `designedCount`,
  has no fingerprint, and neither uses nor supplies a delta basis. M6 must fail
  the D3 tests in `we:scripts/operations/__tests__/codex-audit-designed.test.mjs`.
- Require the S2 hunk-parser test to include added or deleted source text that
  resembles `+++ b/<path>` or `--- a/<path>`. The sibling parser
  handoff verdict module's `parseHunks` function currently reads these headers
  anywhere in the diff; S2 must bind them to the file header, as S1 now does.

Trace acceptance: the unit suite at `we:scripts/__tests__/prep-trace.test.mjs`
must cover each refusal above, and the real build/PR admission surface must
refuse a scratch PR whose prep names a test absent from its changed test files.
The generic admission gate remains open work in this card; PR #7805 repairs the
audit sink and its tests, and does not claim to deliver the generic gate.

Idempotency key (do not edit): approval-prevention-key:chalbert/web-everything#3349@d070b6ba6e750681af0754391b8ddc31b407e3f2

## Done when

1. **Executable** — TODO: a command that fails before this item lands and passes after.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.
