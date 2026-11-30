#!/usr/bin/env node
/** Register the user-level lane guard through the origin-pinned, fail-closed snapshot launcher.
 * `print --origin=<url>` renders the entry; `install --origin=<url>` preflights before any write.
 * `status` verifies the exact installed command; `uninstall` also removes historical entries.
 */
import { readFileSync, writeFileSync, existsSync, copyFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeLineSync } from './lib/write-all-sync.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

/** Historical primary location, retained for legacy diagnostics. */
export function primaryGuardPath(from = HERE) {
  const i = from.indexOf(`${sep}.lanes${sep}`);
  const workspace = i >= 0 ? from.slice(0, i) : resolve(from, '..', '..');
  return join(workspace, 'webeverything', 'scripts', 'guard-lane.mjs');
}
export const GUARD_PATH = primaryGuardPath();
export const SETTINGS_PATH = join(homedir(), '.claude', 'settings.json');
/** The Edit|Write matcher the guard belongs on. Kept as a constant so `status` and `install` cannot disagree. */
export const MATCHER = 'Edit|Write';

/**
 * THE ENTRY'S IDENTITY, carried by the entry itself rather than inferred from its path (#3198).
 *
 * Identity used to be "the command contains `guard-lane.mjs`", and that is a filename, which is not an
 * identity. It broke in BOTH directions and neither needs anyone doing anything unusual:
 *
 *   · RENAME OR MOVE the guard — the ordinary consequence of reorganising `we:scripts/` — and every hook
 *     already installed on every machine becomes invisible to this installer. `withGuardHook` appends a
 *     SECOND entry beside the stale one, `withoutGuardHook` leaves the stale one behind, and `guardStatus`
 *     reports a clean slate that is not clean. The guard fails OPEN, so a stale entry is not a broken guard
 *     that complains — it is no guard, on every write, silently.
 *   · SOMEONE ELSE'S HOOK MENTIONS THE NAME — a logger that echoes its command, a wrapper, a comment — and a
 *     re-install deletes it. Nothing warns; it is simply gone from their settings.
 *
 * A trailing `#`-comment is the marker because it survives where a sidecar field might not: `command` is the
 * one part of a hook entry a settings reader must preserve verbatim, and everything after `#` is inert to the
 * shell that runs it. It is also legible to whoever opens `settings.json` looking for what put it there.
 */
export const HOOK_MARKER = '#we:guard-lane';

/**
 * The pre-marker shape, recognised so machines that already carry it are repaired rather than doubled.
 *
 * DELIBERATELY NARROWER than the substring test it replaces: the WHOLE command must be a bare node invocation
 * of a `guard-lane.mjs`, which is what this installer wrote and nothing else looks like. `includes()` also
 * matched `echo "running guard-lane.mjs"`, and matching it meant DELETING it. The literal name is frozen here
 * on purpose — legacy entries carry the name as it was, so deriving this from the current filename would make
 * the fallback stop recognising exactly the entries it exists for.
 */
const LEGACY_COMMAND = /^node\s+\S*guard-lane\.mjs$/;

export const ORIGIN_RE = /^[A-Za-z0-9@:._\/+~-]+$/;
const WRAPPER_PREFIX = `sh -c 'launcher="$HOME/workspace/.guard-main/scripts/hooks/run-pinned-guard.mjs"; [ -f "$launcher" ] || { echo "Pinned guard: dedicated clone launcher missing; run scripts/hooks/sync-guard-clone.mjs" >&2; exit 2; }; `;
const INVOCATION = 'node "$launcher" scripts/guard-lane.mjs;';
const SUFFIX = ` code=$?; [ "$code" -eq 0 ] || exit 2'`;
const launcherPath = home => join(home, 'workspace/.guard-main/scripts/hooks/run-pinned-guard.mjs');
const validOrigin = origin => typeof origin === 'string' && ORIGIN_RE.test(origin) && !/[\r\n]/.test(origin);
function parsedOrigin(command) {
  const origin = /WE_GUARD_ORIGIN="([^"]*)"/.exec(command)?.[1];
  return validOrigin(origin) ? origin : null;
}
function isPinned(command) { return typeof command === 'string' && command.startsWith(WRAPPER_PREFIX); }

/** Marker identity survives renames; unmarked wrappers must invoke exactly this guard. */
export function isGuardHook(hook) {
  const cmd = typeof hook?.command === 'string' ? hook.command.trim() : '';
  if (cmd.includes(HOOK_MARKER) || LEGACY_COMMAND.test(cmd)) return true;
  if (!isPinned(cmd)) return false;
  const invocation = cmd.slice(WRAPPER_PREFIX.length).replace(/^WE_GUARD_ORIGIN="[^"]*" /, '');
  return invocation.startsWith(INVOCATION);
}

export function guardHookPath(command, home = homedir()) {
  if (isPinned(command)) return launcherPath(home);
  return String(command ?? '').replace(HOOK_MARKER, '').replace(/^\s*node\s+/, '').trim();
}

/** Origin characters cannot escape either shell's quoting. */
export function hookEntry(origin) {
  if (!validOrigin(origin)) throw new Error('a valid --origin=<url> is required');
  return { type: 'command', command: `${WRAPPER_PREFIX}WE_GUARD_ORIGIN="${origin}" ${INVOCATION}${SUFFIX} ${HOOK_MARKER}` };
}

/**
 * Add or repair the entry in a settings OBJECT, returning a new one. PURE — the caller does the io.
 *
 * Idempotent by identity, not by count: an entry this installer wrote is REPLACED rather than appended, so
 * re-running after the checkout moves — or after the guard is renamed — repairs the path instead of
 * registering a second, stale guard that fails open on every write.
 */
export function withGuardHook(settings, entry) {
  const next = JSON.parse(JSON.stringify(settings ?? {}));
  next.hooks = next.hooks ?? {};
  next.hooks.PreToolUse = Array.isArray(next.hooks.PreToolUse) ? next.hooks.PreToolUse : [];
  // Sweep EVERY block, not just the matcher's own: an entry installed under an earlier matcher (or moved by
  // hand) is still ours, and leaving it behind is the duplicate-guard state this function exists to prevent.
  for (const block of next.hooks.PreToolUse) {
    if (Array.isArray(block?.hooks)) block.hooks = block.hooks.filter((h) => !isGuardHook(h));
  }
  let block = next.hooks.PreToolUse.find((b) => b.matcher === MATCHER);
  if (!block) { block = { matcher: MATCHER, hooks: [] }; next.hooks.PreToolUse.push(block); }
  if (!Array.isArray(block.hooks)) block.hooks = [];
  block.hooks.push(entry);
  return next;
}

/** Remove every guard entry, wherever it sits. Pure. */
export function withoutGuardHook(settings) {
  const next = JSON.parse(JSON.stringify(settings ?? {}));
  for (const block of next.hooks?.PreToolUse ?? []) {
    if (Array.isArray(block.hooks)) block.hooks = block.hooks.filter((h) => !isGuardHook(h));
  }
  return next;
}

/** Which guard commands a settings object registers, and whether each resolves. Pure over an `exists` probe. */
export function guardStatus(settings, exists = existsSync, home = homedir()) {
  const found = [];
  for (const block of settings?.hooks?.PreToolUse ?? []) {
    for (const h of block?.hooks ?? []) {
      if (!isGuardHook(h)) continue;
      const path = guardHookPath(h.command, home);
      const origin = parsedOrigin(h.command);
      found.push({ matcher: block.matcher, path, resolves: exists(path), absolute: isAbsolute(path),
        pinned: isPinned(h.command), originPinned: origin !== null, origin });
    }
  }
  return found;
}

/** Injectable process boundary: tests never consult user settings or a live clone. */
export function main(argv, {
  home = homedir(), settingsPath = join(home, '.claude/settings.json'), run = spawnSync,
  cwd = process.cwd(), tmpRoot = tmpdir(), env = process.env,
  stdout = line => writeLineSync(1, line), stderr = line => writeLineSync(2, line),
} = {}) {
  const cmd = argv[0] || 'status';
  const readSettings = () => existsSync(settingsPath) ? JSON.parse(readFileSync(settingsPath, 'utf8')) : {};
  try {
    let entry;
    if (cmd === 'print' || cmd === 'install') entry = hookEntry(argv.find(a => a.startsWith('--origin='))?.slice(9));
    if (cmd === 'print') { stdout(JSON.stringify(entry, null, 2)); return 0; }
    if (cmd === 'status') {
      const settings = readSettings();
      const found = guardStatus(settings, existsSync, home);
      for (const f of found) stdout(`guard-lane: ${f.matcher} → ${f.path} ${f.pinned ? 'pinned' : 'UNPINNED — runs from a working checkout'} (${f.resolves ? 'resolves' : 'MISSING launcher'})`);
      const entries = (settings.hooks?.PreToolUse ?? []).flatMap(b => b.hooks ?? []).filter(isGuardHook);
      const f = found[0];
      if (found.length === 1 && f.matcher === MATCHER && f.pinned && f.originPinned && f.resolves
          && entries[0].type === 'command' && entries[0].command === hookEntry(f.origin).command) return 0;
      stdout('guard-lane: unhealthy registration — requires exactly one resolving, origin-pinned command under Edit|Write; run install --origin=<url>');
      return 1;
    }
    if (cmd === 'install' || cmd === 'uninstall') {
      const before = readSettings();
      if (cmd === 'install') {
        const options = { cwd, env: { ...env, HOME: home }, encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024 };
        const origin = parsedOrigin(entry.command);
        const remote = run('git', ['-C', join(home, 'workspace/.guard-main'), 'config', '--get-all', 'remote.origin.url'], {
          cwd: options.cwd, env: options.env, encoding: options.encoding,
          timeout: options.timeout, maxBuffer: options.maxBuffer,
        });
        if (remote.error || remote.status !== 0 || remote.stdout?.trim() !== origin) throw new Error('guard clone origin differs or is unreadable; repair the synced clone before installing');
        const probe = run('sh', ['-c', entry.command], { ...options, input: JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: join(tmpRoot, 'guard-lane-preflight-probe') } }) });
        if (probe.error || probe.status !== 0) throw new Error('pinned guard preflight failed; repair the synced clone before installing');
      }
      const after = cmd === 'install' ? withGuardHook(before, entry) : withoutGuardHook(before);
      if (existsSync(settingsPath)) copyFileSync(settingsPath, `${settingsPath}.bak`);
      writeFileSync(settingsPath, `${JSON.stringify(after, null, 2)}\n`, 'utf8');
      stdout(`guard-lane: ${cmd}ed in ${settingsPath} (previous saved to ${settingsPath}.bak)`);
      return 0;
    }
    stderr('usage: guard-lane-install.mjs print|status|install|uninstall [--origin=<url>]');
    return 2;
  } catch (error) {
    stderr(`guard-lane: ${error.message}`);
    return cmd === 'status' ? 1 : 2;
  }
}

// `process.exitCode =`, not `process.exit()` — #3061's exit-wraps-call shape discards the callee's flush.
if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = main(process.argv.slice(2));
