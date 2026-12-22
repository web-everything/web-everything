---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/forge-bypass-review.mjs", "we:scripts/lib/forge-adapter/bypass-review.mjs", "we:docs/agent/merge-queue-switch.md", "we:scripts/operations/__tests__/forge-bypass-review.test.mjs", "we:scripts/lib/forge-adapter/__tests__/bypass-review.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Add runner tests that spawn a child which echoes a sentinel environment variable, spawn a wrapper… (from web-everything/web-everything#7905 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/forge-bypass-review.mjs:28` — Add runner tests that spawn a child which echoes a sentinel environment variable, spawn a wrapper with a hanging grandchild and assert both are dead after the timeout, and assert the default prefix resolves to an existing file. For the class, run a mutation check over changed lines of new scripts/operations modules.
2. `we:scripts/lib/forge-adapter/bypass-review.mjs:71` — Add one scenario row each for a discovered source type that differs from the manifest, an uncommitted ruleset whose read fails, and a page of more than 100 rows, asserting the exact reason. For the class, add a check that every reason string literal in the forge-adapter modules appears in a test assertion.
3. `we:scripts/lib/forge-adapter/bypass-review.mjs:67` — Add three cases: a source_type mismatch, an uncommitted ruleset with an unreadable body, and a non-zero exit with a fully valid body, each asserting `unknown` and the exact reason. As a durable gate, file a check that every `failed('<reason>')` or `reason: '<reason>'` literal in forge-adapter modules is asserted by name in a test.
4. `we:scripts/operations/forge-bypass-review.mjs:23` — Add an A6 case whose child spawns a pipe-holding grandchild and assert it returns within the deadline, plus a subprocess test of the real entrypoint with a stub `gh` on PATH and a non-default `--manifest`. As a gate, file a check that each scripts/operations CLI with an `import.meta.url` main block has at least one test that spawns it.
5. `we:scripts/lib/forge-adapter/bypass-review.mjs:10` — Refuse `.` and `..` in one shared path-component helper used by both the port and the adapter, and add those values to the T9 and T12 tables. As a gate, file a lint that flags hand-written owner/repo regexes in forge-adapter code outside that helper.
6. `we:docs/agent/merge-queue-switch.md:16` — File a PR-body gate that requires the Acceptance and Test plan text inline, or a repository path that resolves at the PR head, when the body says 'see prep'.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7905@79d15b3a5be1afefd25027e4a5b3ce70b00f6c90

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
