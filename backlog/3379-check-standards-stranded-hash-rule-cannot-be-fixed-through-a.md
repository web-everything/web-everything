---
bornAs: xm1izdn
kind: story
size: 2
parent: "3321"
status: closed
closedReason: fixed-elsewhere
dateClosed: "2026-12-25"
dateOpened: "2026-08-27"
tags: []
---

# check:standards' stranded-hash rule cannot be fixed through a normal PR

Two live findings from tonight (2026-08-27), reproduced, not inferred.

**1. `numberPendingHashes` did not fire when PR #1664 merged.** That PR's own content was the
backlog card `we:backlog/3378-verify-lane-has-no-sanctioned-way-...md`, scaffolded as a
hash-slug id per the normal JIT-numbering flow. It should have been renumbered to a real `NNN` at
land time (per `we:scripts/lane-drain.mjs`'s `numberPendingHashes`, wrapped in
`withNumberingLock`). After the merge, `git ls-tree -r origin/main -- backlog/` (verified with a
fresh `git fetch origin main`) still showed it under its hash-slug name — stranded on the real
shared `main`, not a stale local view.

**2. The rule that catches this (`we:scripts/check-standards-rules.mjs:2218`,
`strandedHashesOnMain`) cannot be satisfied by the PR that fixes it.** It reads
`git ls-tree -r origin/main` directly (`we:scripts/check-standards.mjs:550`) — the real shared
branch, not the PR's own branch content. Running the sanctioned repair
(`we:scripts/backlog.mjs number-stranded`) in a lane fixes the file in that lane's `HEAD`, but
`check:standards` there still fails, because it is reading `origin/main`, which cannot reflect the
fix until it is already merged — which itself requires this check to pass. A structural
chicken-and-egg: verified by running `number-stranded` locally, confirming the rename, and
re-running `check:standards`, which still errored on the unrenamed name read from `origin/main`.

**Consequence, stated plainly:** while any card sits stranded on the real `main`, `check:standards`
fails for every PR, not just the one that would fix it — including PRs with no relation to backlog
numbering at all, since the rule runs unconditionally as part of the standard gate.

**3. The miss is not a one-off — it recurred on the very next merge.** This card's own PR (#1665,
which fixed finding 1 and added this card) landed cleanly, and THIS card's own hash-slug filename
(`3379`) was left stranded on `origin/main` afterward too — same shape, same silence, verified
immediately with a fresh `git fetch origin main` + `git ls-tree`. Two ad-hoc, non-"couple" PRs in a
row, two stranded hashes. Fixed the same way (`we:scripts/backlog.mjs number-stranded` →
`3379`→`#3379`), landed in a follow-up PR — but the recurrence is the real signal: whatever
`numberPendingHashes` needs to run reliably at land time, it is not running for this PR shape.

**4. `check:standards`' own enforcement of this rule is not reliable in CI, only locally.** GitHub
Actions' checkout is shallow, so `git ls-tree -r origin/main` cannot resolve there, and the rule is
written fail-soft on exactly that (`we:scripts/check-standards.mjs:553`, "origin/main not
resolvable here — the drain's post-land assert still guards the land path"). Confirmed live: PR
#1665's CI (`we:scripts/check-standards.mjs`'s job) passed clean while the exact same command
failed locally in a full clone. The rule is real and correctly designed for a full-clone context
(a lane, the primary checkout, the daemon) but currently gives false confidence that CI is
enforcing it — CI is not.

## Done when

1. **Executable** — a test reproduces the chicken-and-egg: a fixture where `origin/main` (not the
   working branch) carries a stranded hash, asserts `check:standards` fails for an UNRELATED
   change on a branch that already fixed its own copy of the file, and asserts today's design
   cannot pass without an out-of-band act (the drain merging despite this one rule, or a
   break-glass).
2. **Executable** — the drain's own merge path is asserted to run `numberPendingHashes` for every
   card in the PR it is about to merge, so a #1664-shaped miss cannot recur; a regression test
   drives a merge through a fixture drain and asserts no hash-slug filename survives on the
   fixture's `main` afterward.
3. Either the drain is proven to have (or gains) an override that lands a stranded-hash repair
   despite this one rule reading red, or `check:standards` is changed to treat this rule specially
   (e.g. exempt a PR whose own diff strictly reduces the stranded set) — whichever keeps the
   invariant enforced without making it self-blocking.

## Finding (2026-09-21): it recurred three times in one afternoon, and the deadlock is now the main cost

The same miss hit again after the drain merged PR 2400 (four hash-named cards, 19:24Z), then PR 2406 (six) and PR 2403 (two). Once the 180 s grace ended, `check:standards` on main reported the strays, every lane's `verify-lane` and `open-pr` went red, and three workers stopped. This card's Done-when 2 asks that a merge path number the cards of the PR it is merging; the 2026-09-21 cases add a second gap that item does not close: the numbering step in `we:scripts/merge-ai-prs.mjs` sits inside the `landedLocal` block, so a pass with no landable PR never numbers strays, and no PR is landable while verify is red. Filed as the story #3832 (the drain numbers strays on every pass, through the same transport). The manual repair that worked: `number-stranded` in a non-lane checkout, then `push-if-green` with `--assume-green`.

## Closed 2026-12-25: fixed elsewhere

The self-blocking gate is gone: in a lane or a pull request CI run a stranded hash is a warning, not an error (`strandedHashesOnMain` in `we:scripts/check-standards-rules.mjs`); test "inLane: a genuine strand is a WARNING naming the primary/drain remedy, never an error (a lane cannot repair it)" in `we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs`. The numbering and CI gaps that remain are the open cards #3832 and #3530.
