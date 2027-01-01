---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/red-team-withheld-publish.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [theoretical-race] from web-everything/web-everything#8323 (head 4befb2a60)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8323 (reviewed head `4befb2a6055ef9b7b86b87eb1fea00a99d8c9038`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/red-team-withheld-publish.mjs:174` — (edge-case, broken) Hydration caches evidence before the comment fetch, allowing a newly recorded break to be omitted from publication.
   - Scenario: Start with a completed clean seat row and a finished status whose result has comment='withheld', findings=[], foldedVerdict='accept', and confirmedMissCount=0. During listComments, append another completed seat row for the same head containing a confirmed break. Hydration has already populated the memoized rows snapshot, so heldForHead checks stale evidence: the publisher posts the clean result and seals an empty break list. It should detect the new break and hold publication. Removing the new hydration block makes this same probe return held with no post.
   - Class: theoretical-race (basis: An isolated Node VM probe executed the actual publisher, policy, and shared normalizer with mocked I/O and rendering dependencies. Injecting the append during listComments produced status=posted, one row read, and sealedBreaks=[], although the policy held against the updated rows. Production occurrence requires overlapping publication and evidence writing; no live concurrent run was observed. The publisher's status-file lock differs from the head lock used by evidence writers.)
   - Claude's re-check: demonstrated break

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
