/** OVERLAY-SHA-PIN — test-only trusted-file IO adapter backed by a caller-owned prefs file.
 * Production ignores env-selected followTip. Fixtures explicitly replace the canonical file read instead.
 * `readFile` may be injected to test shipped defaults using only temp fixtures. */
import fs, { readFileSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { LEGACY_PLATFORM_PREFERENCES_PATHS, PLATFORM_PREFERENCES_PATH, PLATFORM_PREFERENCES_ENV } from '../../policy-cascade.mjs';

const readFixtureFile = readFileSync;
let trustedFixture;
const trustedFixtures = new Set();
const platformPaths = new Set([PLATFORM_PREFERENCES_PATH]);
const legacyPaths = new Set(LEGACY_PLATFORM_PREFERENCES_PATHS);
let installed = false;
function installTrustedFixture(file, cloneRoot) {
  trustedFixtures.add(file);
  if (cloneRoot) {
    platformPaths.add(join(cloneRoot, 'scripts/lib/delivery-platform-preferences.json'));
    legacyPaths.add(join(cloneRoot, 'scripts/lib/delivery-priority-settings.json'));
  }
  if (installed) return;
  installed = true;
  const operatorPath = join(userInfo().homedir, '.claude', 'platform-preferences.json');
  fs.readFileSync = (path, ...args) => {
    // The production reader opens the selected file before the canonical files. Associate this read with
    // its registered fixture, so independent fixture environments do not inherit the last writer's mode.
    if (trustedFixtures.has(path)) trustedFixture = path;
    else if (!platformPaths.has(path) && !legacyPaths.has(path) && path !== operatorPath) trustedFixture = undefined;
    if (platformPaths.has(path)) {
      return trustedFixture ? readFixtureFile(trustedFixture, ...args) : (args[0] === 'utf8' ? '{}' : Buffer.from('{}'));
    }
    if (legacyPaths.has(path) || path === operatorPath) {
      if (path === operatorPath) trustedFixture = undefined;
      return args[0] === 'utf8' ? '{}' : Buffer.from('{}');
    }
    return readFixtureFile(path, ...args);
  };
  syncBuiltinESMExports();
}

/** Restore the process IO port after a suite (native soak callers may also use this in their teardown). */
export function restoreOverlayPrefsReader() {
  if (installed) { fs.readFileSync = readFixtureFile; syncBuiltinESMExports(); }
  installed = false;
  trustedFixture = undefined;
  trustedFixtures.clear();
  platformPaths.clear();
  platformPaths.add(PLATFORM_PREFERENCES_PATH);
  legacyPaths.clear();
  LEGACY_PLATFORM_PREFERENCES_PATHS.forEach(path => legacyPaths.add(path));
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);
const merge = (base, over) => {
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    if (UNSAFE.has(k) || k.startsWith('$')) continue;
    out[k] = isObj(out[k]) && isObj(v) ? merge(out[k], v) : v;
  }
  return out;
};
const readJson = (p, readFile) => { try { const v = JSON.parse(readFile(p, 'utf8')); return isObj(v) ? v : {}; } catch { return {}; } };

function write(env, dir, extra, name, readFile, cloneRoot) {
  if (typeof dir !== 'string' || !dir) throw new Error('overlay-audit-off: pass a caller-owned { dir }');
  const own = String(env?.[PLATFORM_PREFERENCES_ENV] ?? '').trim();
  const bases = own ? [own] : [...LEGACY_PLATFORM_PREFERENCES_PATHS, PLATFORM_PREFERENCES_PATH];
  const prefs = merge(bases.reduce((acc, p) => merge(acc, readJson(p, readFile)), {}), extra);
  const file = join(dir, name);
  writeFileSync(file, JSON.stringify(prefs));
  installTrustedFixture(file, cloneRoot);
  const { WE_DAEMON_OVERLAY_FOLLOW_TIP: _dropped, ...rest } = env ?? {};
  return { ...rest, [PLATFORM_PREFERENCES_ENV]: file };
}

export const withShippedPrefs = (env, { dir, readFile = readFixtureFile, cloneRoot } = {}) => write(env, dir, {}, 'platform-shipped.json', readFile, cloneRoot);
export const withOverlayAuditOff = (env, { dir, readFile = readFixtureFile, cloneRoot } = {}) => write(env, dir, { overlay: { followTip: 'follow' } }, 'platform-audit-off.json', readFile, cloneRoot);
