---
bornAs: xj4p8q2
kind: story
size: 5
status: resolved
dateResolved: "2026-12-25"
graduatedTo: scripts/__tests__/browser-test-folders.test.mjs
dateOpened: "2026-12-22"
scope: ["we:config/constellation-ownership.json", "we:src/_data/plugs/", "we:scripts/__tests__/", "we:src/_includes/plug-descriptions/", "we:src/_includes/project-webdirectives.njk"]
tags: [prevention, documentation]
---

# Keep plug summaries, retired plugs and browser test folders honest

PR #7908 review identified evidence, lifecycle, scope-freeze and CI-discovery gaps. The immediate repair distinguishes invoked hooks from declarations, marks the retired template base, removes the record baseline, tests all ten summaries and runs rendered content checks in CI. This card keeps the checks that protect what a reader sees and what CI runs. The other gates are left out below. Wording tests do not establish upstream runtime behavior.

## Acceptance

- [A2] A plug with `replacedBy` says it is retired and names the replacement, both in its summary and in its description page, and the description shows no `extends` of the retired class. A summary or description that says retired without `replacedBy` fails. CustomTemplateDirective is replaced by CustomTemplateType. The Frontier UI class is not read by this test.
- [A11] Every folder under `tests/` and `blocks/` holding Playwright specs is run by a switched-on CI job, or is listed as manual or switched off, with its reason. A switched-off job or step does not count. The limit: the test matches command text, so an echoed or commented-out command would still count.
- [A12] A plug summary, which the plug list renders through `| safe`, may only hold `code`, `em` and `strong` tags, without attributes and closed.
- The ten fold summaries were compared by hand, once, with Frontier UI's code, and the wrong sentences corrected, also on the description pages of CustomContext and CustomExpressionParser.

## Test plan

| Acceptance | Test file | Named case(s) | Observable assertion |
| --- | --- | --- | --- |
| A2 | `we:scripts/__tests__/plug-summary-markup.test.mjs` | `%s is consistent about being retired`; `rejects a retired plug that stays silent or names no replacement` | Silent, unnamed and unmarked retirements are reported, and a description that still extends the retired class. |
| A11 | `we:scripts/__tests__/browser-test-folders.test.mjs` | `lists every spec folder exactly once`; `fails for an unlisted folder`; `%s is run by a switched-on CI job`; `fails for a folder run only by a switched-off job`; `%s is still not run, and says why`; `does not count a switched-off job or step` | A new or unlisted spec folder fails; so does a listed CI command that is gone or switched off. |
| A12 | `we:scripts/__tests__/plug-summary-markup.test.mjs` | `%s uses only allow-listed markup`; `accepts plain text and allow-listed inline markup`; `rejects %s` | Script, image handler, encoded javascript link, event attribute, unknown tag and unclosed, stray or crossed tags are rejected. |
| Summaries | `we:scripts/__tests__/intents-plugs-fold-contracts.test.mjs` | the existing per-class cases | The corrected sentences are present. |

## Left out

- A1 — handed over to Frontier UI on 2026-12-25 by message; registry contract tests belong to that repository.
- A2, in part — Frontier UI's own deprecation mark is not compared with the plug record.
- A3 — a PR-evidence gate checks papers about papers, for a fold that has already landed.
- A4 — a sentence-to-test mapping gate costs more than reading ten short summaries.
- A5 — asks for evidence references about third-party Action behavior; not worth the cost.
- A6 — asks for evidence references about third-party Modal behavior; not worth the cost.
- A7 — same mapping gate as A4, per sentence.
- A8 — a test that tests the test runner; both suites already run in their own CI. Its other ask, that missing sources fail instead of being skipped, is left out with it.
- A9 — the record baseline that caused it is removed; a lint for its return has no current case.
- A10 — a one-off field-order check for a change that has landed.
- A13 — a card-format gate concerns every card, not this fold.

## Filed

- Rewrite the Web Directives project page (`we:src/_includes/project-webdirectives.njk`) from `<template is>` to `CustomTemplateType`. It only carries a note today.
- The CustomTemplateDirective page still shows the badge "Concept", because its record keeps `status: concept`; `replacedBy` is not rendered, and CustomTemplateType has no plug page.

## Risks

| Risk | Test-plan coverage |
| --- | --- |
| R1: A new plug is retired in code but not marked here. | Not covered: Frontier UI is not read. |
| R2: A summary drifts from Frontier UI's behaviour later. | Not covered: the comparison was done once by hand. |
| R3: Markup reaches the safe-render path. | A12 unsafe-markup cases. |
| R4: A browser test folder is never run and nobody notices. | A11 folder list. |

## Non-goals

- Implementing new lifecycle invocation semantics or changing third-party design-system runtimes in the documentation repair.
- Switching on the browser test folders that CI does not run today.

Update 2026-12-25: browser checks in CI are item #8765. It does not run the five specs of we:blocks/__tests__/e2e as they are: four give way to Frontier UI's copies, and source-toggle moves to we:tests/smoke.

Resolved 2026-12-25: the texts are on main (web-everything#8038), Frontier UI's side is frontierui#212, and the four test files of the test plan pass (177 tests).
