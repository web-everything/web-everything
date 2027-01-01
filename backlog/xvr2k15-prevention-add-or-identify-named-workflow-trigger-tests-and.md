---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/2157-review-npm-publish-lag-contracts-010-tagged-but-unpublished.md", "we:scripts/ci/workflow-commands.mjs", "we:scripts/ci/__tests__/pnpm-workflows.test.mjs", "we:backlog/907-first-real-publish-of-webeverything-contracts-migrate-a-cons.md", "we:scripts/ci/__tests__/workflow-commands.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add or identify named workflow-trigger tests and run them in the standards gate, asserting that p… (from web-everything/web-everything#8303 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/2157-review-npm-publish-lag-contracts-010-tagged-but-unpublished.md:46` — Add or identify named workflow-trigger tests and run them in the standards gate, asserting that publishing requires explicit workflow dispatch.
2. `we:scripts/ci/workflow-commands.mjs:11` — Add table rows to `splits commands before ignoring %s` generated from the list of separators (`;`, `&`, `|`, `(`, `)`, backtick) followed by `# note \<newline>npm publish`. A small differential test that runs generated snippets in bash with a stubbed npm would cover the whole class.
3. `we:scripts/ci/workflow-commands.mjs:28` — Extend the exemption test to `/\$\(|`|[<>]\(/` and add `echo x > >(npm publish)` to both tables of publishing forms.
4. `we:scripts/ci/__tests__/pnpm-workflows.test.mjs:114` — Let workflowCommands also give the reading with an unquoted trailing comment cut off, and add rows for `npm run x # publish` and `npm pack # --ignore-scripts` to the faults table.
5. `we:backlog/907-first-real-publish-of-webeverything-contracts-migrate-a-cons.md:11` — A check:standards rule that flags `Release-As: 0.1.0` in open cards, since that version is marked as not to be published.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8303@7b35502404a985e4dab5a61b0f8b28e90be08a54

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
