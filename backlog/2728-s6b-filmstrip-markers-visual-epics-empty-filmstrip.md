---
bornAs: xk9mz2v
kind: story
size: 3
parent: "2705"
status: open
blockedBy: ["2721", "2688"]
scope: ["plateau-app:src/feature-tracker/markers-filmstrip.ts", "plateau-app:src/feature-tracker/markers-filmstrip.css"]
dateOpened: "2026-07-27"
tags: []
---

# S6b · Filmstrip markers (visual epics) + empty-filmstrip

Visual-epic filmstrip (shipped/current/draft frames + ghost projected-next) fed by #2688 design-increment snapshots. Explicit named surface + own baseline for M24 (filmstrip empty: honest 'no snapshots').

## Deliverable
A visual-epic FILMSTRIP (shipped/current/draft frames + a ghost projected-next), fed by #2688 design-increment snapshots. Explicit named surface + own baseline for M24 (filmstrip empty: an honest "no snapshots", never a lost/broken frame).

## FT cases → rendered=yes
F8; M24–M27.

## Scope
- `plateau-app:src/feature-tracker/markers-filmstrip.ts`
- `plateau-app:src/feature-tracker/markers-filmstrip.css`

## Acceptance
Frames come from #2688 snapshots (empty/single/many/ghost honest); M24 renders the honest empty note with its own baseline; matches baseline in both themes.

## Step of the redrawn feature screen (2026-12-25): 4 of 4, what was delivered

Also takes the demands of 2731 (merged changes of a feature, with the generic fallback), as written in backlog/2731. Merged changes first, then pictures; the picture index is empty today, so pictures wait until something fills it.

## Checks this step keeps

- Each interaction of this step is asserted to actually fire, not just to be present in the page (from 2730).
- Both themes and a narrow screen: no sideways scroll of the page, every signal colour has a text or accessible twin (tested), and a theme change redraws every drawing (from 2734).
- A change to the approved look is an explicit commit a person approved, never silent; a missing baseline is a hard failure (from 2733 and 2735). The page matching its drawing is item 2811.
- Until the whole screen is covered by that check, each step keeps a baseline of every state it renders, in both themes and both screen sizes, with chart anchors documented and checked by machine, and the assembled screen is spot-checked against the baselines at each step (from 2720 and 2735).
