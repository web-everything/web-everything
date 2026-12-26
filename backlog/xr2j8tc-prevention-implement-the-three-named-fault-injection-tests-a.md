---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/xf0xl9m-the-lane-save-carries-the-last-three-rare-folder-layouts-or.md", "we:scripts/lib/__tests__/lane-salvage-config.test.mjs", "we:scripts/lib/lane-git-hardening.mjs", "we:scripts/lib/__tests__/lane-git-hardening.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Implement the three named fault-injection tests and require their suites whenever the guarded cod… (from web-everything/web-everything#8068 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/xf0xl9m-the-lane-save-carries-the-last-three-rare-folder-layouts-or.md:22` — Implement the three named fault-injection tests and require their suites whenever the guarded code changes.
2. `we:scripts/lib/__tests__/lane-salvage-config.test.mjs` — Add a deterministic mocked-filesystem test that omits maxFolders and asserts refusal at the documented default read count.
3. `we:scripts/lib/lane-git-hardening.mjs:315` — Add the test cases named in card A7: a non-UTF-8 driver name, and a hidden edit planted at trim's existing test barrier between the two looks. The class-wide guard is a mutation check over changed guard lines (`throw`, or a refusal return) that fails when no test goes red.
4. `we:backlog/xf0xl9m-the-lane-save-carries-the-last-three-rare-folder-layouts-or.md:22` — Add a check:standards rule for backlog cards: every `npx vitest run <filter>` in an Executable acceptance line must match at least one file under the config it names. For this card, add `--config we:vitest.integration.config.ts` to the trim commands.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8068@af71c8e4388c67b7f5f8b79a0b15af7784538ac8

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
