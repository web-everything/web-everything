/**
 * @file guard-lane-install.test.mjs — the lane guard is registered ONCE, at user level, with an absolute path
 *   to the pinned snapshot. IO uses temporary settings and injected subprocess runners.
 */
import { describe, it, expect, afterEach } from 'vitest';
import {
  withGuardHook, withoutGuardHook, guardStatus, hookEntry, primaryGuardPath, isGuardHook, guardHookPath,
  HOOK_MARKER, MATCHER,
} from '../guard-lane-install.mjs';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import * as installer from '../guard-lane-install.mjs';
import { findRawPushes } from '../lib/push-gate-lint.mjs';

it('pins the read-only origin preflight and refuses a same-site force-push substitution', () => {
  const filename = 'scripts/guard-lane-install.mjs';
  const source = readFileSync(filename, 'utf8');
  const { entries } = JSON.parse(readFileSync('scripts/push-gate-allowlist.json', 'utf8'));
  const allowance = entries[filename];
  expect(allowance.sites).toBe(1);
  expect(findRawPushes(source, filename, allowance.commands)).toHaveLength(allowance.sites);
  const forcePush = source.replace("'config', '--get-all', 'remote.origin.url'", "'push', '--force', 'origin', 'HEAD:main'");
  expect(forcePush).not.toBe(source);
  expect(findRawPushes(forcePush, filename)).toHaveLength(allowance.sites);
  expect(() => findRawPushes(forcePush, filename, allowance.commands)).toThrow(/not pinned/);
});
const main = (...args) => installer.main(...args);
const ORIGIN = 'git@example.test:team/we.git';
const legacyEntry = (path) => ({ type: 'command', command: `node ${path}` });

describe('primaryGuardPath', () => {
  // The first cut resolved relative to the SCRIPT, reproducing in the installer the exact bug the guard had:
  // run from a lane it registered the LANE's path. A lane is reset and recycled, and guard-lane fails OPEN, so
  // that installs a hook which silently stops guarding.
  it('always names the primary checkout, whatever directory it runs from', () => {
    const want = '/ws/webeverything/scripts/guard-lane.mjs';
    expect(primaryGuardPath('/ws/webeverything/scripts')).toBe(want);
    expect(primaryGuardPath('/ws/.lanes/web-everything/lane-9/scripts')).toBe(want);
    expect(primaryGuardPath('/ws/.lanes/plateau-app/lane-3/scripts')).toBe(want);
  });
});

describe('withGuardHook', () => {
  it('adds the entry under the Edit|Write matcher', () => {
    const out = withGuardHook({}, hookEntry(ORIGIN));
    const block = out.hooks.PreToolUse.find((b) => b.matcher === MATCHER);
    expect(block.hooks).toContainEqual(hookEntry(ORIGIN));
  });

  it('preserves hooks it does not own', () => {
    const before = { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'node other.mjs' }] }] } };
    const out = withGuardHook(before, hookEntry(ORIGIN));
    expect(out.hooks.PreToolUse.find((b) => b.matcher === 'Bash').hooks).toHaveLength(1);
  });

  // REPAIR, not append. Re-running after the checkout moves must replace the stale path — a second, stale
  // guard would fail open on every write while looking installed.
  it('replaces an existing guard entry rather than adding a second', () => {
    let s = withGuardHook({}, legacyEntry('/old/webeverything/scripts/guard-lane.mjs'));
    s = withGuardHook(s, hookEntry(ORIGIN));
    const found = guardStatus(s, () => true, '/fixture-home');
    expect(found).toHaveLength(1);
    expect(found[0].pinned).toBe(true);
  });

  it('does not mutate the settings it was given', () => {
    const before = { hooks: { PreToolUse: [] } };
    withGuardHook(before, hookEntry(ORIGIN));
    expect(before.hooks.PreToolUse).toHaveLength(0);
  });
});

describe('guardStatus', () => {
  it('reports a path that does not resolve, because that means NO guard', () => {
    const s = withGuardHook({}, hookEntry(ORIGIN));
    expect(guardStatus(s, () => false, '/fixture-home')[0].resolves).toBe(false);
  });

  it('flags a RELATIVE registration — the shape that only guarded one directory', () => {
    const s = { hooks: { PreToolUse: [{ matcher: MATCHER, hooks: [{ type: 'command', command: 'node scripts/guard-lane.mjs' }] }] } };
    expect(guardStatus(s, () => true, '/fixture-home')[0].absolute).toBe(false);
  });

  it('finds nothing in empty or hookless settings', () => {
    expect(guardStatus({})).toEqual([]);
    expect(guardStatus({ hooks: {} })).toEqual([]);
    expect(guardStatus(undefined)).toEqual([]);
  });
});

describe('withoutGuardHook', () => {
  it('removes the guard wherever it sits and leaves the rest', () => {
    const before = withGuardHook(
      { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'node other.mjs' }] }] } },
      hookEntry(ORIGIN),
    );
    const out = withoutGuardHook(before);
    expect(guardStatus(out, () => true, '/fixture-home')).toEqual([]);
    expect(out.hooks.PreToolUse.find((b) => b.matcher === 'Bash').hooks).toHaveLength(1);
  });
});

/**
 * #3198 — IDENTITY, not filename. The entry used to be recognised by "the command contains `guard-lane.mjs`",
 * and a filename is not an identity. It broke in both directions, neither of them exotic:
 *
 *   · rename or move the guard, and every hook already installed becomes invisible to the installer — a
 *     second entry is appended beside the stale one, uninstall leaves it, and status reports a clean slate.
 *     The guard fails OPEN, so a stale entry is not a noisy guard, it is NO guard on every write.
 *   · an unrelated hook that merely MENTIONS the name is deleted by a re-install.
 *
 * These are the pinning tests for both, plus the legacy shape, which must keep being recognised — machines
 * already carry it, and that is the entire reason the fallback exists.
 */
describe('#3198 — the entry is identified by its own marker', () => {
  const OLD = '/ws/webeverything/scripts/guard-lane.mjs';
  const legacyEntry = (path) => ({ type: 'command', command: `node ${path}` });

  it('the command before the marker is exactly the pinned wrapper; guardHookPath is the launcher under HOME', () => {
    const cmd = hookEntry(ORIGIN).command;
    expect(cmd).toContain(HOOK_MARKER);
    // Everything from `#` on is a comment, so the command still runs exactly the guard and nothing else.
    expect(cmd.slice(0, cmd.indexOf(HOOK_MARKER)).trim()).toBe(pinnedCommand(ORIGIN));
    expect(guardHookPath(cmd, '/fixture-home')).toBe('/fixture-home/workspace/.guard-main/scripts/hooks/run-pinned-guard.mjs');
  });

  // A historical working-checkout entry is replaced by one pinned command.
  it('replaces a legacy entry at any guard path with the single pinned entry', () => {
    let s = withGuardHook({}, legacyEntry(OLD));
    s = withGuardHook(s, hookEntry(ORIGIN));
    const found = guardStatus(s, () => true, '/fixture-home');
    expect(found).toHaveLength(1);
    expect(found[0].pinned).toBe(true);
  });

  // Counted from the RAW settings, not through `guardStatus`: an orphaned entry the identity check can no
  // longer see is invisible to `guardStatus` too, so asserting through it would pass on exactly the state
  // this is meant to catch.
  it('removes legacy and pinned entries together on uninstall', () => {
    const s = withGuardHook({}, hookEntry(ORIGIN));
    s.hooks.PreToolUse[0].hooks.push(legacyEntry(OLD), { type: 'command', command: `node /old/lane-guard.mjs ${HOOK_MARKER}` });
    const out = withoutGuardHook(s);
    expect(out.hooks.PreToolUse.flatMap((b) => b.hooks)).toEqual([]);
  });

  // THE CONVERSE, and just as bad: somebody else's hook that happens to name the file is not ours to delete.
  it('leaves an unrelated hook that merely MENTIONS the guard filename untouched', () => {
    const mention = { type: 'command', command: 'echo "about to run guard-lane.mjs" >> ~/hooks.log' };
    const before = { hooks: { PreToolUse: [{ matcher: MATCHER, hooks: [mention] }] } };
    expect(isGuardHook(mention)).toBe(false);
    expect(withGuardHook(before, hookEntry(ORIGIN)).hooks.PreToolUse[0].hooks).toContainEqual(mention);
    expect(withoutGuardHook(before).hooks.PreToolUse[0].hooks).toContainEqual(mention);
  });

  // The fallback is the whole reason this is a widening rather than a swap: every machine with the guard
  // installed today carries the pre-marker shape, and the FIRST thing the new code must do is recognise it.
  it('still recognises the pre-marker shape, absolute or relative', () => {
    for (const path of [OLD, 'scripts/guard-lane.mjs']) expect(isGuardHook(legacyEntry(path))).toBe(true);
  });

  it('repairs a legacy entry in place instead of adding a marked one beside it', () => {
    const before = { hooks: { PreToolUse: [{ matcher: MATCHER, hooks: [legacyEntry(OLD)] }] } };
    const found = guardStatus(withGuardHook(before, hookEntry(ORIGIN)), () => true, '/fixture-home');
    expect(found).toHaveLength(1);
    expect(found[0].pinned).toBe(true);
  });

  // An entry installed under a different matcher (an earlier version's, or a hand edit) is still OURS, and
  // leaving it behind while adding a new one is the duplicate-guard state this exists to prevent.
  it('sweeps a guard entry sitting under some OTHER matcher', () => {
    const before = { hooks: { PreToolUse: [{ matcher: 'Write', hooks: [legacyEntry(OLD)] }] } };
    const found = guardStatus(withGuardHook(before, hookEntry(ORIGIN)), () => true, '/fixture-home');
    expect(found).toHaveLength(1);
    expect(found[0].matcher).toBe(MATCHER);
  });

  it('is not fooled by a non-string or absent command', () => {
    for (const h of [undefined, null, {}, { command: 42 }, { command: '' }]) expect(isGuardHook(h)).toBe(false);
  });
});

// Literal shell contract, independent of the command producer.
function pinnedCommand(origin) {
  return `sh -c 'launcher="$HOME/workspace/.guard-main/scripts/hooks/run-pinned-guard.mjs"; [ -f "$launcher" ] || { echo "Pinned guard: dedicated clone launcher missing; run scripts/hooks/sync-guard-clone.mjs" >&2; exit 2; }; WE_GUARD_ORIGIN="${origin}" node "$launcher" scripts/guard-lane.mjs; code=$?; [ "$code" -eq 0 ] || exit 2'`;
}
const temps = [];
afterEach(() => { for (const t of temps.splice(0)) rmSync(t, { recursive: true, force: true }); });
function fixture() {
  const home = mkdtempSync(join(tmpdir(), 'guard installer spaces-')); temps.push(home);
  const settingsPath = join(home, 'settings.json');
  const previous = '{"keep":true}\n'; writeFileSync(settingsPath, previous);
  const launcher = join(home, 'workspace/.guard-main/scripts/hooks/run-pinned-guard.mjs');
  mkdirSync(join(home, 'workspace/.guard-main/scripts/hooks'), { recursive: true });
  writeFileSync(launcher, '');
  const calls = [], output = [];
  const ports = { home, settingsPath, cwd: home, tmpRoot: home, env: { HOME: home, PATH: process.env.PATH },
    stdout: line => output.push(line), stderr: line => output.push(line),
    run: (cmd, args, options) => { calls.push({ cmd, args, options }); return { status: 0, stdout: cmd === 'git' ? ORIGIN + '\n' : '' }; } };
  return { home, settingsPath, launcher, previous, calls, output, ports,
    run: (...args) => main(args, ports),
    unchanged() { expect(readFileSync(settingsPath, 'utf8')).toBe(previous); expect(existsSync(settingsPath + '.bak')).toBe(false); } };
}
describe('pinned installer CLI', () => {
  it('ignores an unrelated command naming both run-pinned-guard.mjs and guard-lane.mjs', () => {
    expect(isGuardHook({ command: 'echo run-pinned-guard.mjs scripts/guard-lane.mjs' })).toBe(false);
    expect(isGuardHook({ command: pinnedCommand(ORIGIN) })).toBe(true);
    expect(isGuardHook({ command: pinnedCommand(ORIGIN).replace('scripts/guard-lane.mjs;', 'scripts/other.mjs;') })).toBe(false);
  });
  it('print and install refuse a missing origin', () => {
    const f = fixture(); expect(f.run('print')).toBe(2); expect(f.run('install')).toBe(2); f.unchanged(); expect(f.calls).toEqual([]);
  });
  it.each(["'", '"', '$', ';', ' ', '\n'])('refuses an origin with shell metacharacters %j', char => {
    expect(() => hookEntry(ORIGIN + char)).toThrow();
    const f = fixture(); expect(f.run('install', '--origin=' + ORIGIN + char)).toBe(2); f.unchanged();
  });
  it('print emits the exact pinned entry', () => {
    const f = fixture(); expect(f.run('print', '--origin=' + ORIGIN)).toBe(0);
    expect(JSON.parse(f.output.join(''))).toEqual(hookEntry(ORIGIN)); expect(f.calls).toEqual([]);
  });
  it('install refuses on origin mismatch, leaves settings unchanged and writes no .bak', () => {
    const f = fixture(); f.ports.run = () => ({ status: 0, stdout: 'wrong' });
    expect(f.run('install', '--origin=' + ORIGIN)).toBe(2); f.unchanged();
  });
  it.each([{ status: 2 }, { status: null, error: { code: 'ETIMEDOUT' } }, { error: new Error('spawn') }])('install refuses nonzero, timeout or spawn error %j without writes', failure => {
    const f = fixture(); f.ports.run = cmd => cmd === 'git' ? { status: 0, stdout: ORIGIN } : failure;
    expect(f.run('install', '--origin=' + ORIGIN)).toBe(2); f.unchanged();
  });
  it('install refuses a thrown runner error without writes', () => {
    const f = fixture(); f.ports.run = () => { throw new Error('spawn'); };
    expect(f.run('install', '--origin=' + ORIGIN)).toBe(2); f.unchanged();
  });
  it('install writes the pinned entry and a .bak equal to the previous settings; repeated install is idempotent', () => {
    const f = fixture(); expect(f.run('install', '--origin=' + ORIGIN)).toBe(0);
    expect(readFileSync(f.settingsPath + '.bak', 'utf8')).toBe(f.previous);
    const after = readFileSync(f.settingsPath, 'utf8');
    expect(guardStatus(JSON.parse(after), () => true, f.home)).toEqual([{ matcher: MATCHER, path: f.launcher, resolves: true, absolute: true, pinned: true, originPinned: true, origin: ORIGIN }]);
    expect(f.calls[0]).toMatchObject({ cmd: 'git', args: ['-C', join(f.home, 'workspace/.guard-main'), 'config', '--get-all', 'remote.origin.url'] });
    expect(f.calls[1]).toMatchObject({ cmd: 'sh', args: ['-c', hookEntry(ORIGIN).command], options: { timeout: 30000, cwd: f.home } });
    expect(JSON.parse(f.calls[1].options.input)).toMatchObject({ tool_name: 'Edit', tool_input: { file_path: join(f.home, 'guard-lane-preflight-probe') } });
    expect(f.run('install', '--origin=' + ORIGIN)).toBe(0); expect(readFileSync(f.settingsPath, 'utf8')).toBe(after);
    expect(f.run('status')).toBe(0);
  });
  it('status exits 1 and prints UNPINNED for a legacy entry', () => {
    const f = fixture(); writeFileSync(f.settingsPath, JSON.stringify(withGuardHook({}, legacyEntry('/old/guard-lane.mjs'))));
    expect(f.run('status')).toBe(1); expect(f.output.join('')).toContain('UNPINNED — runs from a working checkout');
  });
  it.each(['matcher', 'type', 'suffix', 'duplicate', 'missing', 'origin'])('status fails closed for %s evidence', kind => {
    const f = fixture(), entry = hookEntry(ORIGIN);
    const settings = withGuardHook({}, entry), block = settings.hooks.PreToolUse[0];
    if (kind === 'matcher') block.matcher = 'Write';
    if (kind === 'type') block.hooks[0].type = 'prompt';
    if (kind === 'suffix') block.hooks[0].command = entry.command.replace('|| exit 2', '|| exit 0');
    if (kind === 'duplicate') block.hooks.push(entry);
    if (kind === 'missing') rmSync(f.launcher);
    if (kind === 'origin') block.hooks[0].command = entry.command.replace(ORIGIN, 'bad origin');
    writeFileSync(f.settingsPath, JSON.stringify(settings)); expect(f.run('status')).toBe(1); expect(f.output.length).toBeGreaterThan(0);
  });
});
describe('exact pinned shell wrapper', () => {
  function runStub(code, { missing = false, noNode = false } = {}) {
    const f = fixture();
    writeFileSync(f.launcher, `import {writeFileSync} from 'node:fs'; writeFileSync(${JSON.stringify(join(f.home, 'receipt'))}, JSON.stringify({args:process.argv.slice(2),origin:process.env.WE_GUARD_ORIGIN})); process.exitCode=${code};`);
    if (missing) rmSync(f.launcher);
    const bin = join(f.home, 'bin'); mkdirSync(bin);
    // Resolve node explicitly, independent of the invoking cwd and inherited PATH.
    symlinkSync('/bin/sh', join(bin, 'sh'));
    if (!noNode) symlinkSync(process.execPath, join(bin, 'node'));
    const result = spawnSync('/bin/sh', ['-c', hookEntry(ORIGIN).command], { cwd: f.home, env: { HOME: f.home, PATH: bin }, encoding: 'utf8', timeout: 5000, maxBuffer: 65536 });
    return { f, result };
  }
  it('wrapper passes through a successful launch and finds the launcher when HOME contains spaces', () => {
    const { f, result } = runStub(0); expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(readFileSync(join(f.home, 'receipt'), 'utf8'))).toEqual({ args: ['scripts/guard-lane.mjs'], origin: ORIGIN });
  });
  it('wrapper maps a launcher failure to deny', () => { expect(runStub(3).result.status).toBe(2); });
  it('wrapper denies when node is missing', () => { expect(runStub(0, { noNode: true }).result.status).toBe(2); });
  it('wrapper denies when the launcher is missing', () => {
    const { result } = runStub(0, { missing: true }); expect(result.status).toBe(2); expect(result.stderr).toContain('launcher missing');
  });
});
