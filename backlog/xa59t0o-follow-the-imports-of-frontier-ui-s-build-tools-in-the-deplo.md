---
kind: story
size: 3
status: open
scope: ["we:scripts/lib/could-let-somebody-in.mjs", "we:scripts/lib/__tests__/could-let-somebody-in.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Follow Frontier UI and Plateau build imports and Plateau access-check callers

The web-everything deploy job builds two Frontier UI tools before it uses the deploy token. The list that says which changes get a red team names Frontier UI's files by hand. If one of those tools later imports a file from a folder that isn't on the list, a change to that file gets no red team. The trace of our own files exists; Frontier UI's half is missing. It goes with the split of build and deploy into two jobs.

PR #8106's 2026-12-26 review also found the same coverage gap in Plateau's callers: `plateau-app:src/main.ts` controls login, logout and signed-out redirects, while `plateau-app:src/plateau/source.ts` calls `clearFromLive`. Both are now listed. Follow the reverse imports of the listed sign-out and gate modules as well, so a new caller cannot silently lose the pass.

The 2026-12-27 review traced Plateau's production `vite.config.mts` across all three repositories and found 14 unlisted build inputs. PR #8106 now lists those inputs and pins them independently in `we:scripts/lib/__tests__/could-let-somebody-in.test.mjs` ("Plateau deploy build input retains the red team: %s %s"). The automatic cross-checkout trace below remains planned prevention work, so future imports cannot silently escape that inventory.

## Acceptance

- [A1] **Executable** — the test "everything the deploy build loads from Frontier UI answers yes" starts at the `build:tools` entries of the checked out Frontier UI, follows their imports and fails when a loaded file answers no.
- [A2] **Executable** — the test "says so when Frontier UI is not checked out" shows that a missing checkout is reported and never counts as passed.
- [A3] **Executable** — the test "every Plateau sign-out or gate importer answers yes or has a reason" follows direct and transitive importers of the listed sign-out and gate modules, including `plateau-app:src/return-to.ts`, `plateau-app:src/plateau/data/live.ts` and stored-key helpers. Every caller answers yes or has an explicit, checked exception with a reason. Pin `plateau-app:src/main.ts` and `plateau-app:src/plateau/source.ts` as known callers independently of the classifier list.
- [A4] **Executable** — a missing Plateau checkout, unreadable module or unresolved local import is reported as incomplete coverage, never a passing trace. Fixture cases exercise a newly added caller and a stale exception.
- [A5] **Executable** — the test "an import that cannot be resolved fails the scan" shows that the existing scan of web-everything's own protected entry points reports a dropped import, or lists it with a reason, instead of passing without it.
- [A6] **Executable** — in `we:scripts/lib/__tests__/could-let-somebody-in.test.mjs`, the planned test "everything the Plateau deploy build loads answers yes" starts at `plateau-app:vite.config.mts`, follows transitive local imports across explicitly mapped Plateau, Frontier UI and web-everything checkouts, and fails with repository-qualified paths for every loaded file that answers no. Pin the known build inputs independently of the classifier, including `plateau-app:src/explorer-runs/`, the backlog modules and fixture, the SaaS web-docs seed, Frontier UI's intent resolver and `we:webtraits/intentProfileResolver.ts`. The planned test "Plateau deploy import coverage reports incomplete inputs" asserts incomplete status and offending repository-qualified paths for each missing checkout, unreadable module, unresolved local import and path outside the mapped roots; none may count as passing coverage. The planned test "Plateau deploy import coverage detects new transitive inputs" adds an unlisted import in each repository's fixture and asserts the trace fails naming that file.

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

## Prevention coverage recorded for PR #8106

The remaining prevention requests from the same review are regression coverage delivered in this PR, not additional open implementation work:

- Missing, blank and non-string `dispatchKind` and `seat` values are parameterized in `we:scripts/lib/__tests__/could-let-somebody-in.test.mjs` ("malformed history discriminator … retains the pass") and in `we:scripts/operations/__tests__/review-no-way-in.test.mjs` ("… keeps the producer pass"). These pin the existing fail-closed repair through the producer.
- CamelCase and plural access paths for every repository are literal cases in "a known way in answers yes". Generic token/session plurals retain the pass; explicit design tokens remain excluded.
- High-value literal paths in that table pin all four repositories independently of the lists, including Plateau's `plateau-app:live-hosted.js`, `plateau-app:wip-relay.js`, `plateau-app:src/return-to.ts`, `plateau-app:src/main.ts` and `plateau-app:src/plateau/source.ts`.
