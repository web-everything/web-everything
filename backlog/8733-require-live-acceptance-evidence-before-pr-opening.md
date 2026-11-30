---
bornAs: x6plive
kind: story
size: 3
status: open
dateOpened: "2026-11-29"
scope: ["we:scripts/operations/open-pr.mjs", "we:scripts/operations/__tests__/open-pr.test.mjs", "we:scripts/pr-land.mjs", "we:scripts/__tests__/pr-land.test.mjs", "we:scripts/lib/"]
scopeRationale: "Shared evidence validator and its tests will be located under scripts/lib during preparation."
tags: [prevention]
---

# Require live acceptance evidence before PR opening

Prevention owed by the changes-requested review of PR #7685: its prep required live proof before the PR, while its PR body contained neither L1/L2 timestamps nor before/after smoke-call measurements. File the deterministic PR-open gate separately from the smoke sample repair; local unit tests cannot establish the requested live improvement.

## Design

When the prep's Acceptance requires LIVE proof before the PR, refuse PR opening unless the submitted body contains a structured L1/L2 evidence block with timestamps and before/after numbers for both daemons. Share validation through the declared open-pr path and its we:scripts/pr-land.mjs home. Parse evidence as data and validate completeness; do not treat a heading or a future-tense checklist as completed evidence.

## Acceptance

- Missing evidence, either missing daemon, invalid timestamps or missing before/after values blocks opening with named missing fields and no PR creation.
- A complete evidence block passes and is preserved in the submitted PR body.
- For GH-SMOKE-SHARED-READS.S1.1, evidence includes ET times, dry-run gh.attempts before/after, at least 30% reduction on each daemon, passing smokes, successful adoption and no smoke-queue-timeout.
- An unreadable prep or truncated evidence refuses and requests complete evidence; an acceptance without a pre-PR live requirement retains its existing behavior.

## Edge cases

Test empty and malformed blocks, zero baselines, negative or nonfinite counts, mismatched daemon identities and prose claiming success without numbers. Bound input size and avoid executing commands quoted in a prep or evidence block. A post-merge requirement remains a separately recorded follow-up and cannot substitute for pre-PR proof.

## Test plan

Use named validator tests plus a hermetic PR-open wiring test that captures PR creation. Missing L1/L2 evidence must be red before the gate and must produce zero creation effects after it. Include complete-evidence and no-live-requirement controls, plus malformed and oversized inputs.

## Proof plan

Replay the original PR #7685 body against the gate and record its refusal, then a complete synthetic fixture that reaches the captured creation effect. Label fixtures as synthetic; actual speed-up and adoption still require live daemon observations.
