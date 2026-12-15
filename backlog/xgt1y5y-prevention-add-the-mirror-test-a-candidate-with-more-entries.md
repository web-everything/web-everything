---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/privacy-fulltree.mjs", "we:scripts/check-standards.mjs", "we:scripts/check-standards-rules.mjs", "we:scripts/__tests__/privacy-fulltree.test.mjs", "we:scripts/__tests__/check-standards.test.mjs", "we:scripts/__tests__/check-standards-rules.test.mjs"]
dateOpened: "2026-12-15"
tags: []
---

# Prevention — Add the mirror test: a candidate with more entries than the trusted revision and --max-entries be… (from web-everything/web-everything#7860 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/privacy-fulltree.mjs:152` — Add the mirror test: a candidate with more entries than the trusted revision and --max-entries between the two counts, expecting `incomplete:entries`. To catch the class, make the mutant matrix executable: a script that applies each row's edit and fails unless the named test reddens.
2. `we:scripts/check-standards.mjs:1618` — Either convert the 41 files in one sweep, or compare with the merge-base content and report only new matches. To catch the class, require any new check:standards rule to state its current hit count on the full tree, with a test that the count is zero or baselined.
3. `we:scripts/check-standards-rules.mjs:46` — Invert the rule: flag any import.meta.url comparison whose other side uses process.argv[1] without realpathSync, and add the no-resolve form as a test case. Pair it with the sweep or baseline from the previous finding, because it would flag many more existing files.
4. `we:scripts/privacy-fulltree.mjs:131` — Record the base evidence in the inventory, for example baseRef and baseOid with null when unchecked, or require either --base-ref or an explicit --main-run flag. Add a test that omission is refused or recorded. When the workflow lands, add a check:standards rule that any workflow step invoking we:scripts/privacy-fulltree.mjs on pull_request or merge_group passes --base-ref origin/main.
5. `we:scripts/check-standards-rules.mjs:47` — Invert the rule: flag any equality between import.meta.url (bare or inside fileURLToPath) and an expression containing process.argv[1] unless that expression also calls realpathSync. Add a table-driven test that lists every spelling found in the repo.
6. `we:scripts/privacy-fulltree.mjs` — Add deterministic process-port tests for kill returning false and delayed close, asserting the lifecycle behavior and child-cleanup inventory result explicitly.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7860@589604dc0cf97254dbc317518960c7ba05f85e8d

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
