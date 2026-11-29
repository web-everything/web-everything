---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/pr-comments-complete.mjs", "we:scripts/lib/strict-read.mjs", "we:scripts/conveyor/head-commit-date.mjs", "we:scripts/conveyor/stand-down-answer.md", "we:scripts/conveyor/__tests__/helpers/fake-gh-shim.mjs", "we:scripts/conveyor/__tests__/pr-comments-complete.test.mjs", "we:scripts/lib/__tests__/strict-read.test.mjs", "we:scripts/conveyor/__tests__/head-commit-date.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add a write-gate in codex-build that extracts every backticked test name from the prep's Tests se… (from web-everything/web-everything#7648 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/pr-comments-complete.mjs:99` — Add a write-gate in codex-build that extracts every backticked test name from the prep's Tests section and fails the build when a name is absent from the diff's test files.
2. `we:scripts/lib/strict-read.mjs:27` — The same planned-test-name gate would flag the missing `head-reader-calendar-boundaries`. Also make isoDate round-trip the y/m/d parts so the helper rejects calendar-invalid dates.
3. `we:scripts/conveyor/head-commit-date.mjs:6` — Export one `isRepoSlug` from we:scripts/lib/strict-read.mjs, and add a standards rule that flags duplicate copies of the owner/name regex literal.
4. `we:scripts/conveyor/stand-down-answer.md:20` — Same planned-test-name gate as above. Its output would list exactly these missing names.
5. `we:scripts/conveyor/pr-comments-complete.mjs:99` — Add a prep-to-test gate: every backtick-named test in a prep's Tests section must appear as a test title in the diff, or the build audit fails. That gate would have flagged the missing `enrich-unbound-invalid-repo-no-gh` and `stand-down-contract-docs-pinned`.
6. `we:scripts/conveyor/head-commit-date.mjs:29` — Add a calendar round-trip check to strict-read isoDate (the date components must match after parse and re-format), plus a check:standards rule banning bare Number.isFinite(Date.parse(x)) as evidence validation outside that helper.
7. `we:scripts/conveyor/stand-down-answer.md:20` — Add a lint or review-lens rule: a test whose only bounded-read evidence is `opts.maxBuffer` on a mock must also run the default wrapper with oversized output. Also add the prep-to-test name gate described in the first finding.
8. `we:scripts/conveyor/__tests__/helpers/fake-gh-shim.mjs:547` — Add a deterministic fixture contract test covering omitted, explicitly empty, and nonempty tables, preserving an explicit supplied-table indicator through initialization.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7648@5a142522a9fc349f537e9a8f9a641de82114f0e0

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
