---
kind: epic
parent: "872"
status: open
humanGate: { kind: setup, short: "DO NOT PUBLISH 0.1.0 (broken package, see the card). A first publish needs a new version, and goes by the four steps at the top of we:.github/workflows/release-please.yml; pushing a tag or merging the release request starts nothing.", what: "A person publishes a new version of `@webeverything/contracts` by the four steps at the top of we:.github/workflows/release-please.yml: the release request is merged, an admin makes the release with its tag, the label is changed, and a person starts we:.github/workflows/publish-contracts.yml on that tag. Pushing a tag or merging the request publishes nothing. Not agent-executable: each of these steps is a person's. Once the version is on the registry, the remaining half is agent-doable: swap FUI's vite-alias + tsconfig path-map (frontierui/vite.config.mts:222, fui:frontierui/tsconfig.json:51) for a pinned `@webeverything/contracts` dependencies entry." }
dateOpened: "2026-06-18"
dateStarted: "2026-06-18"
tags: []
scope:
  # First-real-publish half — bump the package off the placeholder and advance the release baseline
  # (owner/CI-gated: a new version, never 0.1.0, by the four steps at the top of we:.github/workflows/release-please.yml).
  - we:contracts/package.json
  - we:.release-please-manifest.json
  # Consumer-migration half (agent-doable) — swap FUI off the #878 dev-time path-mapping/alias to the
  # pinned published @webeverything/contracts dep.
  - fui:frontierui/package.json
  - fui:frontierui/tsconfig.json
  - fui:frontierui/vite.config.mts
---

# First real publish of @webeverything/contracts + migrate a consumer from dev path-mapping to the pinned published dep

**Do not publish 0.1.0 (2026-12-25).** The tagged 0.1.0 of `@webeverything/contracts` must not be published: packed locally, 34 of its 35 code entries point to files outside the package, so nobody could use them, and npm keeps a version for good. First comes the plan row WE-CONTRACTS-PACKAGE, then the operator's yes or no once a release is planned.

The #872 endgame step that #877's CI pipeline enables but does not perform: actually bump @webeverything/contracts off the placeholder 0.0.0, publish it (via the #877 contracts-v* tag workflow), and migrate a consumer (FUI and/or plateau-app) from the #878 dev-time path-mapping (../webeverything/contracts source) to a PINNED @webeverything/contracts dependency in we:package.json. Until this lands, no consumer pins a version and the contract can't skew — which is why the #876 version-skew drift gate has nothing to check (verified batch-2026-06-17: neither FUI nor plateau-app declares a @webeverything/contracts dep; version is 0.0.0). This creates the version-skew surface #876 guards. Separately-prioritized (#804 2b, the [constellation-placement](docs/agent/platform-decisions.md#constellation-placement) rule, 'no hurry').

## Human-gate (kind: setup) — blocked-in-fact on external publish infrastructure (batch-2026-06-18)

This item's core deliverable is an **actual npm publish of `@webeverything/contracts`** plus migrating a
consumer to a **pinned published** dependency. Verified the publish path is not agent-executable:

- **Registry/org absent** — `npm view @webeverything/contracts version` → `E404 Not Found`; the
  `@webeverything` org is not published. `npm whoami` → `E401 Unauthorized` (no publish credentials in
  this environment).
- **Publishing is a person's step** (changed 2027-01-01): a person starts
  `we:.github/workflows/publish-contracts.yml` on the tag of a release. Pushing a tag or merging the release request
  publishes nothing. The way is in the four steps at the top of `we:.github/workflows/release-please.yml`.
- **The consumer migration cascades from the publish** — FUI consumes the contract via vite alias +
  tsconfig path-mapping to the source (`../webeverything/contracts/*.ts`,
  `frontierui/vite.config.mts:222`, `fui:frontierui/tsconfig.json:51`). Pinning it to
  `"@webeverything/contracts": "^0.x"` before the version exists on the registry would **break FUI's
  `npm install`**. So the migration can't land independently of the publish.

**Gate clears when** a person has published a new version by the four steps at the top of
`we:.github/workflows/release-please.yml` and the registry has it. Then the consumer-pinning half is a small,
agent-doable follow-up (swap FUI's alias/path-map for a pinned `dependencies` entry). No agent-doable slice
remains until then. The files stand at `0.1.0`, which must not be published; release-please sets the next
version, and the tag is set by an admin. Publishing really publishes only on a tag `contracts-v<version>`
(corrected 2027-01-02).

## Publish mode (decided 2026-07-02): PUBLIC + provenance

`@webeverything/contracts` publishes **public** (`--access public --provenance`), even though FUI impl
(`@frontierui/*`) and Plateau products (`@plateaujs/*`) stay private until go-public. Rationale: this is a
**type-only** contract distribution — no logic, no secrets — so a public type surface is fine, and public
mode erases the private-package friction: provenance works (it needs a public package + the Actions
`id-token` permission, both already wired — no OIDC trusted-publisher registration needed, the `NPM_TOKEN`
auth suffices), publishing is free for this scope, and **consumers need no read token** — FUI/plateau/CI just
`npm install`. Public/internal naming boundary and private-until-go for the rest is #2155 (Plateau scope
naming). Dropping the long-lived token for full OIDC trusted publishing is optional later hardening (#2154).

## Publishing is CI-owned (decided 2026-07-02): release-please, 0.x-locked (#2156)

The version bump + publish are no longer a manual `npm version` + tag-push ceremony — that's owned by the
merge-PR release flow. **release-please** (`we:.github/workflows/release-please.yml`, #2156) maintains a
Release PR off Conventional Commits. Merging it only sets the version: the tag, the release and the publish are
the further steps at the top of that file (changed 2027-01-01). Config locks the
package to **0.x** (`bump-minor-pre-major` + `bump-patch-for-minor-pre-major`) so no change ever auto-crosses
to 1.0 — the 1.0 graduation is a deliberate flip at go-public, never automatic (owner constraint). The
`NPM_TOKEN` secret is already set. So this item's residual is just: the first publish of a new version by those
steps (not 0.1.0, see the top of this card), then the
agent-doable consumer-pinning half (deferred to go-public to avoid private read tokens — moot here since the
package is public).

## Still missing (checked 2026-12-25)

we:contracts/package.json is 0.1.0; not on npm (404); Frontier UI not moved to a pinned dependency
