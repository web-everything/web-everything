/** Conflict-recovery breaks must reach their moving tips through an explicit, isolated prefs file. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runSoak } from '../soak.mjs';
import partialRetry from '../breaks/overlay-pin-partial-retry.mjs';
import admissionRepair from '../breaks/overlay-admission-repair-pin.mjs';
import refusalRetry from '../breaks/overlay-pin-refusal-retry.mjs';
import carriedBaseRetry from '../breaks/overlay-pin-carried-base-retry.mjs';
import conflictSkipped from '../breaks/pinned-overlay-conflict-skipped.mjs';
import { resolveOverlayFollowTip } from '../../../lib/daemon-overlays.mjs';
import { CACHE_VERSION, defaultCachePath } from '../../../lib/github-app-auth-env.mjs';
import { sanitizeSpawnEnv } from '../../../lib/gh-app-shim.mjs';
import { restoreOverlayPrefsReader } from '../../../lib/__tests__/helpers/overlay-audit-off.mjs';

// Exercise only each break's setup against a caller-owned world. No simulator, clones, processes or host IO.
vi.mock('../soak.mjs', () => ({ runSoak: vi.fn(() => ({ violations: [] })) }));

describe('OVERLAY-SHA-PIN conflict-recovery soak preferences', () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'overlay-conflict-prefs-'));
    vi.mocked(runSoak).mockClear();
  });
  afterEach(() => { restoreOverlayPrefsReader(); rmSync(dir, { recursive: true, force: true }); });

  it.each([partialRetry, admissionRepair, refusalRetry, carriedBaseRetry, conflictSkipped])(
    '$id selects file-layer follow so its conflict and repair assertions remain exercised',
    async (b) => {
      const prefs = join(dir, 'platform.json'), tool = join(dir, 'tool.json');
      writeFileSync(prefs, JSON.stringify({ overlay: { followTip: 'audited-only', stackMode: 'tops' },
        build: { nested: { keep: 1 } } }));
      writeFileSync(tool, '{}');
      // Env-only follow must stay refused. The break must deliberately select it through its prefs file.
      const env = { HOME: join(dir, 'home'), WE_PLATFORM_PREFERENCES_FILE: prefs,
        WE_DAEMON_OVERLAY_FOLLOW_TIP: 'follow' };
      expect(resolveOverlayFollowTip(env, { settingsPath: tool })).toBe('audited-only');
      const clone = join(dir, 'clone');
      mkdirSync(join(clone, 'scripts/lib'), { recursive: true });
      writeFileSync(join(clone, 'scripts/lib/daemon-rebuild.mjs'), '// fixture mechanism\n');
      const w = { root: dir, simCloneRoot: clone, env };
      await b.run({ log: vi.fn() });
      expect(runSoak).toHaveBeenCalledTimes(1);
      vi.mocked(runSoak).mock.calls[0][0].setup(w);

      expect(resolveOverlayFollowTip(w.env, { settingsPath: tool })).toBe('follow');
      expect(w.env.WE_DAEMON_OVERLAY_FOLLOW_TIP).toBeUndefined();
      expect(w.env.WE_PLATFORM_PREFERENCES_FILE).toBe(join(dir, 'platform-audit-off.json'));
      expect(JSON.parse(readFileSync(w.env.WE_PLATFORM_PREFERENCES_FILE, 'utf8'))).toEqual({
        overlay: { followTip: 'follow', stackMode: 'tops' }, build: { nested: { keep: 1 } },
      });
      // The soak imports native ESM from its clone, whose canonical preferences path differs from this repo.
      expect(JSON.parse(readFileSync(join(clone, 'scripts/lib/delivery-platform-preferences.json'), 'utf8'))
        .overlay.followTip).toBe('follow');
      expect(JSON.parse(readFileSync(prefs, 'utf8')).overlay.followTip).toBe('audited-only');
    },
  );

  it('supplies the fake App-token cache for pinned-conflict smoke after inherited credentials are stripped', async () => {
    const home = join(dir, 'home');
    const clone = join(dir, 'clone');
    mkdirSync(join(clone, 'scripts/lib'), { recursive: true });
    writeFileSync(join(clone, 'scripts/lib/daemon-rebuild.mjs'), '// fixture mechanism\n');
    const w = { root: dir, simCloneRoot: clone, env: { HOME: home,
      GH_TOKEN: 'sim-token-1', WE_PLATFORM_PREFERENCES_FILE: join(dir, 'platform.json') } };
    writeFileSync(w.env.WE_PLATFORM_PREFERENCES_FILE, '{}');
    await conflictSkipped.run({ log: vi.fn() });
    vi.mocked(runSoak).mock.calls[0][0].setup(w);

    expect(sanitizeSpawnEnv(w.env).GH_TOKEN).toBeUndefined();
    const cached = JSON.parse(readFileSync(defaultCachePath(home), 'utf8'));
    expect(cached.v).toBe(CACHE_VERSION);
    expect(cached.token).toBe('sim-token-1');
    expect(Date.parse(cached.expiresAt)).toBeGreaterThan(Date.now() + 60 * 60_000);
  });
});
