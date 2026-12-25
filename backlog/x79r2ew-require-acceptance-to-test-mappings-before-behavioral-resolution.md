---
kind: story
size: 3
status: open
parent: "4075"
relatedTo: ["1010", "1836", "2884", "3725", "3950", "4105", "4218", "5191", "4718", "3285", "4766"]
scope: ["we:scripts/check-standards-rules.mjs", "we:scripts/__tests__/check-standards-rules-content-lint.test.mjs", "we:scripts/check-backlog-item.mjs", "we:scripts/__tests__/check-backlog-item.test.mjs"]
dateOpened: "2026-12-24"
tags: [prevention, backlog, resolution-evidence]
---

# Require acceptance-to-test mappings before behavioral resolution

PR #7979's 2026-12-25T02:04:50Z changes-requested review found eight behavioral cards resolved with implementation references, unnamed tests, general coverage for a specific missing seam, or TODO executable acceptance. File the eight owed prevention requests as one shared structural resolution gate. This card files that work; it does not claim the gate is implemented.

## Design

Extend the existing shared backlog lint used by `we:scripts/check-backlog-item.mjs` and check:standards. For cards transitioning to resolved, or whose behavioral resolution is edited, require an evidence entry for every outstanding acceptance obligation. Each entry names the obligation, repository-qualified test file, exact test case (including parameter values when relevant), and the observable assertion; alternatively, it cites an explicit retirement decision identifying the retired obligation and its reason. Implementation symbols, successor status, manual-only scenarios and suite filenames alone are insufficient. Keep semantic review of whether an assertion actually proves the behavior; a structural gate cannot decide that from prose.

Reject live TODO/empty executable acceptance on such resolved cards. Distinguish current criteria from quoted/fenced or explicitly superseded historical notes. Resolve repository-qualified paths without assuming a sibling checkout exists; unavailable/unreadable test evidence must report the card, obligation and missing repository/file and withhold resolution. The operator fallback is to keep the card open until evidence can be inspected or an explicit retirement decision is recorded. Never execute commands supplied by card text. Scope rollout to changed resolutions; inventory historical debt separately rather than rewriting unrelated cards.

## Acceptance

- Reject a resolved obligation with only an implementation symbol, suite path, successor reference, or manual lifecycle probe. Require repository-qualified file, named case and assertion for each active obligation; reject an unmapped obligation even when every other entry is complete.
- For a claimed default, require a mapping to a case using omitted configuration, with an assertion of the default-path outcome. Explicit-enabled cases alone do not discharge it. For parameterized coverage, identify the actual fixture/mode values and their asserted outcomes.
- Reject resolved cards with live TODO executable acceptance. Accept complete evidence and explicit, obligation-specific retirement decisions; do not treat a general resolution sentence as retirement authority.
- Cover all eight review shapes: #1010's two fixtures and both patching modes or an explicit seam retirement; #1836's four unplugged rendered template results; #2884's accept/main-advance/rebase convergence and safety preference; #3725's pushed listing, unreachable-remote refusal, targeted refresh and failure isolation; #3950's acquire-to-verify marker lifecycle; #4105's retarget-before-delete ordering and dependent-PR preservation; #4218's tick completion while smoke remains pending; #5191's invalid-policy refusal and omitted-configuration default.
- CLI and check:standards expose the same actionable refusal from the shared lint. Missing/unreadable evidence cannot pass as an empty or successful scan. Keep source, docs, config and data behavior under the same resolution rule.

## Test plan

Add named cases to `we:scripts/__tests__/check-standards-rules-content-lint.test.mjs`: `rejects resolved obligations without named assertion mappings`, `rejects one unmapped obligation among complete entries`, `rejects default claims mapped only to explicit configuration`, `rejects live TODO executable acceptance on resolved cards`, `accepts complete mappings and explicit obligation retirements`, and `withholds resolution when the evidence repository is unavailable`. Parameterize the eight shapes above; assert the diagnostic's card/obligation identity and line. Treat these as planned tests, not existing proof.

Extend `we:scripts/__tests__/check-backlog-item.test.mjs` with `resolved card evidence refusal reaches the CLI`: feed a temporary invalid card through the real CLI, assert nonzero exit and the evidence diagnostic, then supply complete fixture evidence and assert success. Include fenced historical TODO and open-card controls, and shell-like fixture text that must cause no subprocess side effect.

## Done when

Run the two scoped suites through `npm run test:unit -- we:scripts/__tests__/check-standards-rules-content-lint.test.mjs we:scripts/__tests__/check-backlog-item.test.mjs` from WE, removing each documentary `we:` prefix before execution, and run the affected standards gate. The named negative cases fail against the ungated baseline and pass after implementation; removing the mapping check or TODO refusal makes its corresponding case fail again. Record outputs and the historical-debt inventory. Reuse #4718's TODO guard work and #3285's assertion-review convention rather than adding competing rules; #4766's build-readiness guard alone does not cover resolved evidence.
