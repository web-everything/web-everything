---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/soak/breaks-shape.mjs", "we:scripts/conveyor/soak/known-breaks.mjs", "we:scripts/conveyor/soak/breaks/index.mjs", "we:scripts/conveyor/soak/__tests__/breaks-shape.test.mjs", "we:scripts/conveyor/soak/__tests__/known-breaks.test.mjs", "we:scripts/conveyor/soak/breaks/__tests__/index.test.mjs"]
dateOpened: "2026-12-04"
tags: []
---

# Prevention — Add a test that runs the fallback with a maxBuffer smaller than the fixture history, or against a… (from web-everything/web-everything#7783 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/soak/breaks-shape.mjs:102` — Add a test that runs the fallback with a maxBuffer smaller than the fixture history, or against a fixture over the limit, and expects a correct result. Better, replace the full-history scan with a bounded query such as `git log --cherry-mark`, or `rev-list --max-count` plus per-commit `patch-id`, that works in a blobless clone.
2. `we:scripts/conveyor/soak/breaks-shape.mjs:73` — Skip candidate files that fail to parse instead of aborting, and add a fixture test that includes a non-ESM matching file. Pass `-F` to git grep. A lint rule that flags `git grep -e <variable>` without -F/--fixed-strings would catch the regex part.
3. `we:scripts/conveyor/soak/known-breaks.mjs:21` — Add a known-breaks test with an injected declared break, checking that knownUnfixed lists it and soakBehaviourOptions turns its gate off. Add a check:standards rule that flags any direct `.fixPresent(` call outside we:scripts/conveyor/soak/breaks-shape.mjs and the breaks/ directory.
4. `we:scripts/conveyor/soak/breaks-shape.mjs:57` — Add one test per stated bound: a file over 1 MiB, an injected git spy that asserts env.GIT_NO_LAZY_FETCH === '1', and a 'we:../x.mjs' path from git. A review lens that maps each bound named in a comment to a named test would catch this class.
5. `we:scripts/conveyor/soak/breaks-shape.mjs:62` — Add a test that injects a fake `execFileSync`-shaped function (for example a `spawn`/`exec` hook that receives command, args and options) and asserts that every call gets env.GIT_NO_LAZY_FETCH==='1', env.GIT_CONFIG_GLOBAL==='/dev/null', timeout<=5000 and a finite maxBuffer. More generally, add a lint or check:standards rule that flags a comment guarantee about subprocess bounds when no test asserts the options object.
6. `we:scripts/conveyor/soak/breaks/index.mjs:10` — Add a check:standards rule that the shape summary in we:breaks/index.mjs matches the one in we:scripts/conveyor/soak/breaks-shape.mjs (same literal fixPresent clause), or generate one from the other.
7. `we:scripts/conveyor/soak/breaks-shape.mjs:17` — Load typescript/esbuild with dynamic `import()` inside the marker branch, or move resolveFixPresent to its own module. A lint that bans heavyweight devDependency imports in files whose header declares them import-light would catch the class.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7783@8ff5b40d21fc7d6e31a117217528f559a062037d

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
