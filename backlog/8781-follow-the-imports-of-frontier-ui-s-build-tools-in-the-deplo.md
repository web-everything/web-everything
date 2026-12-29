---
bornAs: xa59t0o
kind: story
size: 3
status: open
scope: ["we:scripts/lib/could-let-somebody-in.mjs", "we:scripts/lib/__tests__/could-let-somebody-in.test.mjs", "we:scripts/check-standards.mjs", "we:scripts/check-standards-rules.mjs", "we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs"]
scopeRationale: "The Plateau and Frontier UI modules and we:webtraits/intentProfileResolver.ts named in acceptance are read-only inputs to the planned trace, not deliverables to edit. Only the classifier, scan tests and card-validation files are implementation targets."
dateOpened: "2026-12-26"
tags: []
---

# Follow Frontier UI and Plateau build imports and Plateau access-check callers

The web-everything deploy job builds two Frontier UI tools before it uses the deploy token. The list that says which changes get a red team names Frontier UI's files by hand. If one of those tools later imports a file from a folder that isn't on the list, a change to that file gets no red team. The trace of our own files exists; Frontier UI's half is missing. It goes with the split of build and deploy into two jobs.

PR #8106's 2026-12-26 review also found the same coverage gap in Plateau's callers: `plateau-app:src/main.ts` controls login, logout and signed-out redirects, while `plateau-app:src/plateau/source.ts` calls `clearFromLive`. Both are now listed. Follow the reverse imports of the listed sign-out and gate modules as well, so a new caller cannot silently lose the pass.

The 2026-12-27 review traced Plateau's production `vite.config.mts` across all three repositories and found 14 unlisted build inputs. PR #8106 now lists those inputs and pins them independently in `we:scripts/lib/__tests__/could-let-somebody-in.test.mjs` ("Plateau deploy build input retains the red team: %s %s"). The automatic cross-checkout trace below remains planned prevention work, so future imports cannot silently escape that inventory.

## Acceptance

- [A1] **Executable** — in `we:scripts/lib/__tests__/could-let-somebody-in.test.mjs`, the planned test "everything the deploy build loads from Frontier UI answers yes" starts at the `build:tools` entries of the checked out Frontier UI, follows their imports and fails when a loaded file answers no.
- [A2] **Executable** — in `we:scripts/lib/__tests__/could-let-somebody-in.test.mjs`, the planned test "says so when Frontier UI is not checked out" shows that a missing checkout is reported as incomplete and never counts as passed.
- [A3] **Executable** — in `we:scripts/lib/__tests__/could-let-somebody-in.test.mjs`, the planned test "every Plateau sign-out or gate importer answers yes or has a reason" follows direct and transitive importers of the listed sign-out and gate modules, including `plateau-app:src/return-to.ts`, `plateau-app:src/plateau/data/live.ts` and stored-key helpers. Also follow the modules that receive and test their access decisions, including an `isAdmin`-like flag, or flag those recipients as unlisted. Every caller or recipient answers yes or has an explicit, checked exception with a reason. Pin `plateau-app:src/main.ts`, `plateau-app:src/plateau/source.ts` and the Build-now/Stop gate recipient `plateau-app:src/backlog-view/queue-view.ts` independently of the classifier list.
- [A4] **Executable** — in `we:scripts/lib/__tests__/could-let-somebody-in.test.mjs`, the planned test "Plateau import coverage reports incomplete inputs" asserts incomplete status and offending repository-qualified paths for a missing Plateau checkout, unreadable module and unresolved local import. The planned test "Plateau import coverage detects new callers and stale exceptions" adds an unlisted caller and an unused exception in fixtures and asserts failure naming each offending path. Neither incomplete evidence nor stale exceptions may count as passing coverage.
- [A5] **Executable** — in `we:scripts/lib/__tests__/could-let-somebody-in.test.mjs`, the planned test "an import that cannot be resolved fails the scan" shows that the existing scan of web-everything's own protected entry points reports a dropped import, or lists it with a reason, instead of passing without it.
- [A6] **Executable** — in `we:scripts/lib/__tests__/could-let-somebody-in.test.mjs`, the planned test "everything the Plateau deploy build loads answers yes" starts at `plateau-app:vite.config.mts`, follows transitive local imports across explicitly mapped Plateau, Frontier UI and web-everything checkouts, and fails with repository-qualified paths for every loaded file that answers no. Pin the known build inputs independently of the classifier, including `plateau-app:src/explorer-runs/`, the backlog modules and fixture, the SaaS web-docs seed, Frontier UI's intent resolver and `we:webtraits/intentProfileResolver.ts`. The planned test "Plateau deploy import coverage reports incomplete inputs" asserts incomplete status and offending repository-qualified paths for each missing checkout, unreadable module, unresolved local import and path outside the mapped roots; none may count as passing coverage. The planned test "Plateau deploy import coverage detects new transitive inputs" adds an unlisted import in each repository's fixture and asserts the trace fails naming that file.
- [A7] **Executable** — file the 2026-12-27 review's deterministic acceptance-coverage prevention here: `we:scripts/check-standards.mjs` applies a card-validation rule to new cards requiring every executable acceptance item to reference a repository-qualified test file and quote a named case. In `we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs`, the planned cases "executable acceptance requires a repository-qualified test file and named case" and "executable acceptance accepts named planned tests" reject a missing file, an unqualified file and a missing case name, identify the card and acceptance item, and accept both implemented and explicitly planned named tests. The planned case "standards reports executable acceptance coverage omissions" drives the scoped standards entry point to prove the rule is wired. This guard remains planned work, not a claim that this PR implements it.
- [A8] **Executable** — in `we:scripts/lib/__tests__/could-let-somebody-in.test.mjs`, the planned test "a file that imports a listed markup or link check answers yes" reads the Frontier UI and Plateau checkouts, finds every file that imports a listed check of markup, links or attribute values, and fails naming each one that answers no. It also names files with an escaper of their own (`&lt;` in the code) or a raw markup write. A missing checkout counts as incomplete, never as passed.

## Non-goals

- [N1] No change to which files the list names today, and no change to the deploy workflow itself.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — the files are only read as text; no traced module is run by the test.
2. **Truncated reads** — an import that can't be resolved fails the test and is named.
3. **Shared state files** — n/a: the test writes nothing.
4. **Fail closed** — an unreadable entry file or an empty list of entries fails the test.
5. **Identity scoping** — map each traced file to its explicit repository root; the Plateau build trace may cross the three mapped checkouts, but a path outside those roots fails as incomplete. Never classify a sibling file under the importing repository's identity.
6. **State over time** — the entries are read from Frontier UI's own build command, so a new tool is followed without a change here.
7. **Who wrote it** — n/a: no author is judged.

## Built in part 2a, and what stays

All in `we:scripts/lib/__tests__/could-let-somebody-in.test.mjs` unless said otherwise. The card stays open.

- **Built.** The list counts more usual names, in every spelling, and the three further agent folders.
- **Built.** The scan of what check-standards, the operations and the services load now asks the list about every loaded file. An empty entry list fails ("empty deploy build entries fail coverage", "empty build entry list fails coverage").
- **Part of A8.** web-everything's own files that check a message origin or take messages are scanned. The Frontier UI files of that kind are named in the list by path. Stays: the test that reads the Frontier UI and Plateau checkouts, and the importers of markup, link and attribute checks.
- **Part of A3.** Today's direct Plateau importers of a sign-in or access module are named in the list by path. Stays: the test, transitive importers, the recipients of an access decision such as an admin flag, and the checked exceptions.
- **Stays.** A1, A2, A4, A5, A6 and A7.

## Prevention coverage recorded for PR #8106

The following prevention requests from the 2026-12-26 review are regression coverage delivered in this PR. The import traces and acceptance-validation guard in A1–A8 remain planned work:

- Missing, blank and non-string `dispatchKind` and `seat` values are parameterized in `we:scripts/lib/__tests__/could-let-somebody-in.test.mjs` ("malformed history discriminator … retains the pass") and in `we:scripts/operations/__tests__/review-no-way-in.test.mjs` ("… keeps the producer pass"). These pin the existing fail-closed repair through the producer.
- CamelCase and plural access paths for every repository are literal cases in "a known way in answers yes". Generic token/session plurals retain the pass; explicit design tokens remain excluded.
- High-value literal paths in that table pin all four repositories independently of the lists, including Plateau's `plateau-app:live-hosted.js`, `plateau-app:wip-relay.js`, `plateau-app:src/return-to.ts`, `plateau-app:src/main.ts` and `plateau-app:src/plateau/source.ts`.
