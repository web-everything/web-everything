---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/alpha.test.mjs", "we:scripts/lib/alpha-files.mjs", "we:scripts/lib/__tests__/alpha-files.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add the named regression test using omitted limits and controlled filesystem fixtures, with assertions fo… (from plateauapp/plateau-app#345 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/alpha.test.mjs:250` — Add the named regression test using omitted limits and controlled filesystem fixtures, with assertions for default depth, entry count, and byte rejection; add a deterministic mutation check that disconnects each default independently.
2. `we:scripts/lib/alpha-files.mjs:97` — Add a test that calls takeBuild with two arguments on a site 17 folders deep (cheap to build) and one with a sparse file over 256 MiB, expecting both refusals. As a class guard, file a check:standards rule: a function with a defaulted limits/options parameter needs a refusal test that omits it.
3. `we:scripts/alpha.test.mjs:227` — Use a sparse file just over 10 MiB and have the existing node:fs mock count readFileSync calls on we:worker.js, asserting zero. As a class guard, have the mutation-check tooling treat a red run without a named failing test as not caught.
4. `we:scripts/alpha.test.mjs:267` — Move the filter into a small helper and test it with vi.stubEnv('CLOUDFLARE_API_TOKEN', …), as the GH_TOKEN test does. As a class guard, file a lint that refuses a raw process.env passed to a child process in scripts/*.test.mjs unless it goes through that helper.
5. `we:scripts/alpha.test.mjs` — Add default-invocation boundary cases in plateauapp/plateau-app:scripts/alpha.test.mjs and a deterministic mutation gate that independently enlarges each effective takeBuild default and requires its corresponding named test to fail.
6. `we:scripts/alpha.test.mjs` — Add a required parameterized test named “takeBuild enforces each default limit without overrides”, asserting acceptance at each boundary and rejection immediately above it; assert the entry-read count for the traversal bound and that rejection creates no output.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#345@77c42ab0e4d3bd524eb9c7ca827be7994f597ca8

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
