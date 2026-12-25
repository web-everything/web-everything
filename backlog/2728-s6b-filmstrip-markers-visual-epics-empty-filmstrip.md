---
bornAs: xk9mz2v
kind: story
size: 3
parent: "2705"
status: open
blockedBy: ["2726", "2688"]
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

## Stays open (checked 2026-12-25)

Open card 2734 is blocked by it, and it shows a visual feature's design history as a strip of pictures (the snapshot reader exists in plateau:src/feature-tracker/design-snapshots.ts, the strip does not).
