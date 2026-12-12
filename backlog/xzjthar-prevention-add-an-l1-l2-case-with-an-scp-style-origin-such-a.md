---
kind: story
size: 3
status: open
scope: ["we:scripts/lane-pool.mjs", "we:docs/lane-pool-canonical-origin-spec.md", "we:scripts/__tests__/lane-pool.test.mjs"]
dateOpened: "2026-12-12"
tags: []
---

# Prevention — Add an L1/L2 case with an scp-style origin such as fixture-host:web-everything.git, run with url.… (from web-everything/web-everything#7823 review)

Filed mechanically by the unattended review loop (#2749) — every finding below reduced web-everything/web-everything#7823's review (reviewed head `4ddb9e98361e90ed60d6ba579a9df220064c907e`) to prevention-outstanding by naming a guard neither captured nor filed:

1. `we:scripts/lane-pool.mjs:1177` — Add an L1/L2 case with an scp-style origin such as `fixture-host:web-everything.git`, run with url.&lt;base&gt;.insteadOf pointing at the bare fixture, and assert the stored remote URL is unchanged. More generally, extract the origin classifier into a pure helper in we:lib/lane-pool-paths.mjs and give it a table test covering URL, scp, absolute and relative inputs.
2. `we:scripts/lane-pool.mjs:1177` — Add a unit row that extracts the cloneOrigin expression (as L8 already does with `extracted`) and checks `git(at)host:org/repo.git`, `ssh://...`, `https://...` → unchanged and `./x`, `x` → `resolve(x)`. More generally, a lens/check that every spec sentence in we:docs/lane-pool-canonical-origin-spec.md names a test.
3. `we:scripts/lane-pool.mjs:2425` — File a follow-up card to apply launchLane classification at every reapDeadLeasesInPool call site, and extend the command-matrix test to assert which reaper callers skip.
4. `we:docs/lane-pool-canonical-origin-spec.md:6` — Add a deterministic parameterized test asserting the exact origin passed to remote creation for local paths, file URLs, SSH URLs, and scp-style origins.
5. `we:docs/lane-pool-canonical-origin-spec.md:9` — Add a deterministic CLI test that omits --origin, removes eligible canonical-origin sources, and asserts refusal plus unchanged lane snapshots.
6. `we:docs/lane-pool-canonical-origin-spec.md:9` — Add the named negative-origin regression test to the required isolation suite, covering both omitted origin authority and ineligible authority.
7. `we:docs/lane-pool-canonical-origin-spec.md:6` — Require a deterministic table-driven test of the production normalization path for relative paths, absolute paths, file URLs, HTTPS URLs, SSH URLs, and scp-style origins, without making network requests.
8. `we:scripts/lane-pool.mjs:1177` — Add an L1/L2 case with an scp-style origin. It can be a pure unit test of the origin-classification expression, asserting that the stored remote URL equals the input byte for byte. Better still, move the `/^[^/]*:/` check, which is duplicated here and in resolveRepo, into one shared helper with its own table test.
9. `we:docs/lane-pool-canonical-origin-spec.md:8` — In this suite, add one case that runs `acquire` from lane(3) without `--origin` (or with an empty inherited origin) and asserts exit 1, the 'requires a canonical origin' message, and an unchanged snapshot of lane(3). Alternatively, cite the existing test that defends it in the spec line.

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
