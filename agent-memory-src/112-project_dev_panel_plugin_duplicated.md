---
name: project_dev_panel_plugin_duplicated
description: the dev panel (Spec Explorer) lives once, in Plateau (#1579, #1614); WE loads and shows it only with WE_DEV_PANEL=1
metadata: 
  node_type: memory
  type: project
  originSessionId: 0bad5e23-04e5-46bd-807d-7d4f2cf70d4d
---

The Spec Explorer "dev panel" — which spawns the local Claude Code binary and streams responses over SSE to an in-page iframe — has a backend Vite plugin AND a frontend HTML page. Across the [[reference_repo_constellation]]:

- **backend `tools/dev-panel/vite-plugin.ts` — DE-DUPLICATED (#1579, 2026-06-22).** Single canonical copy now at `plateau:tools/dev-panel/vite-plugin.ts` (its ratified home per #1565 devtools-placement); the configs of WE :3000 and FUI :3001 read it from the sibling plateau source. In WE it is OFF unless asked for: only `WE_DEV_PANEL=1 npm run dev` loads it (through Vite's `loadConfigFromFile`, `scripts/dev/dev-panel-plugins.mjs`) and shows the Spec Explorer on the pages (`src/_data/devPanel.js`). NOT a `resolve.alias` (a plugin is config code — see [[project_vite_config_plugin_no_alias]]). Each repo keeps its own runtime `.browser-selection.json` (cwd-relative).
- **frontend `dev-panel.html` — DE-DUPLICATED too (#1614).** One copy at `plateau:tools/dev-panel/dev-panel.html`, served at `/demos/dev-panel.html` by the same plugin; WE and FUI hold none.

They run concurrently, so an error seen "on the site" may originate from whichever port the open tab is on — check the cwd of the listening process (`lsof -p <pid> -d cwd`) to know which repo/port produced it.

**Why:** the page was once copied into each repository and the copies drifted apart, so a bug fixed in one stayed in the other.

**How to apply:** both halves are single-source — edit only `plateau:tools/dev-panel/vite-plugin.ts`, verify each live via `curl localhost:{3000,3001}/__dev-panel/health`; on :3000 that answers only when the server was started with `WE_DEV_PANEL=1`, so no answer there is not a broken plugin. The page is edited there too.

Concrete instance (2026-06-02, pre-relocation): `findClaudeBinary()` hardcoded `<version>/claude`, but the managed Claude Desktop install now ships `<version>/claude.app/Contents/MacOS/claude` → `spawn ... ENOENT`. Fix hardened discovery (env override `DEV_PANEL_CLAUDE`/`CLAUDE_BIN` → PATH → managed install checking both `.app` bundle and bare-binary layouts, validated with `accessSync(X_OK)`).
