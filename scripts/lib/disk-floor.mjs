/**
 * @file scripts/lib/disk-floor.mjs
 * @description DISK FLOOR: below `diskFloor.minFreeGib` free on the work volume no daemon starts a new review, fix round,
 *   verify run, build or lane clone; starts resume at `diskFloor.resumeFreeGib`. Only NEW starts ask it. Running work
 *   is never stopped, and nothing on the merge path asks it (merging frees space).
 *
 * ONE reading, ONE decision: {@link diskFloorAdmission} is asked by `gateHost` (builds, main-red heal), by
 *   `cutoverDecision` (fixes, CI heal, light prepares, runner builds), by the review daemon's host admission, by
 *   `runVerifyDispatch` and by `lane-pool.mjs` pool growth. The background housekeeping check (`hostLoadAdmission`) does
 *   not ask it on purpose: lane cleanup frees space.
 *
 * OFF BY DEFAULT. A host opts in with `{"diskFloor":{"enabled":true}}` in its own platform preferences file (or
 *   `WE_DISK_FLOOR=on`), so CI runners and other people's machines keep today's behaviour. Under CI and under test only
 *   the explicit env switch turns it on.
 *
 * NEVER OFF UNNOTICED. A host that runs the health watch with the floor off gets an open `disk-space` smell.
 *   Dry look, writes nothing: `node scripts/lib/disk-floor.mjs`.
 *
 * AN UNREADABLE DISK HOLDS: when `df` fails, or does not answer within five seconds, new starts wait. There is no second
 *   way to read it: an in-process `statfs` on a hung volume would freeze the daemon. A full disk needs a person, a held
 *   start only waits and is tried again by itself. The hold is never silent: each gate returns the reason, this module
 *   logs it, the state file carries it and the `disk-space` health smell opens.
 *
 * KNOWN LIMIT, no lock on purpose: the state file only remembers the resume band, and the last writer wins. A process with
 *   a slightly older reading at or above the floor can clear a newer hold, so starts may happen between the floor and the
 *   resume number. Below the floor every start still waits, because each process decides on its own reading.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, realpathSync, renameSync, statfsSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostStateRoot } from './host-overload-settings.mjs';
import { cascadePolicy, readPlatformPreferences } from './policy-cascade.mjs';
import { isUnderTest } from './under-test.mjs';

export const DISK_FLOOR_STANDARD = Object.freeze({ enabled: false, minFreeGib: 60, resumeFreeGib: 65 });
/** The longest one free-space reading may take; then `df` is killed and the disk counts as unreadable. */
export const DISK_READ_TIMEOUT_MS = 5000;
/** One process reuses a reading this long, so several starts in one pass cost one `df`. A failed reading is kept longer. */
export const DISK_READ_CACHE_MS = 10_000;
export const DISK_READ_FAILED_CACHE_MS = 60_000;
/** An unchanged state is rewritten, and an unchanged hold is logged again, at most this often. */
export const DISK_STATE_REFRESH_MS = 60_000;
export const DISK_HOLD_LOG_MS = 10 * 60_000;
const TOOL_PATH = join(dirname(fileURLToPath(import.meta.url)), '../settings/disk-floor.json');

const firstLine = (e) => String(e?.message ?? e).split('\n')[0];
const positive = (v) => Number.isFinite(v) && v > 0;
const VALID = { enabled: (v) => typeof v === 'boolean', minFreeGib: positive, resumeFreeGib: positive };

/** The writable volume the lanes and scratch folders live on. */
export const workVolume = (platform = process.platform) => (platform === 'darwin' ? '/System/Volumes/Data' : '/');

/** THE free-space reading: available blocks only, so space the OS could purge is not counted. GiB = 1024^3 bytes. */
export function probeDiskSpace({ path = process.cwd(), statfs = statfsSync, floor = false, admission = diskFloorAdmission } = {}) {
  const read = () => { const stat = statfs(path); return Number(stat.bavail) * Number(stat.bsize) / 1024 ** 3; };
  if (!floor) return { freeGb: read() };
  // The health watch also reports the floor. A floor hold must still be reported when this reading fails.
  const held = admission({ gate: 'health-watch', kind: 'report' });
  let freeGb = null;
  // An unreadable volume is not read again here: this read is in-process, and a hung volume would freeze the watch.
  if (!held.unreadable) { try { freeGb = read(); } catch (e) { if (held.admit) throw e; } }
  if (held.ignored) return { freeGb };
  return { freeGb, floor: held.enabled ? { held: !held.admit, unreadable: held.unreadable === true, why: held.why ?? null } : { held: false, unreadable: false, off: true, why: held.why } };
}

/** `df` as a bounded, killable `statfs`. */
export function dfStatfs(path, { exec = execFileSync, timeoutMs = DISK_READ_TIMEOUT_MS } = {}) {
  const out = String(exec('/bin/df', ['-Pk', path], { encoding: 'utf8', timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 64 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'], env: { LC_ALL: 'C', PATH: '/usr/bin:/bin' } }));
  // POSIX columns: filesystem, blocks, used, available, capacity, mount point. Names may hold spaces, so anchor on the numbers.
  const m = /\s(\d+)\s+(\d+)\s+(-?\d+)\s+\d+%\s/.exec(out.trim().split('\n').slice(1).join('\n'));
  if (!m) throw Error('df gave no available-space column');
  return { bavail: Math.max(0, Number(m[3])), bsize: 1024 };
}

/** Free GiB of the work volume, or a throw when `df` failed or did not answer in time. */
export function readFreeGib({ path = workVolume(), df = dfStatfs } = {}) {
  const value = probeDiskSpace({ path, statfs: df }).freeGb;
  if (!Number.isFinite(value) || value < 0) throw Error('the free-space reading is not a number');
  return value;
}

/** standard -> platform preferences -> tool file -> env. `errors` names an unreadable layer. */
export function loadDiskFloorSettings({ env = process.env, ambient = process.env, platform, tool } = {}) {
  const errors = [];
  let prefs = platform;
  if (prefs === undefined) {
    const read = readPlatformPreferences({ env });
    prefs = read.prefs.diskFloor ?? null;
    errors.push(...read.errors);
  }
  if (tool === undefined) {
    try { tool = JSON.parse(readFileSync(TOOL_PATH, 'utf8')).diskFloor; } catch (e) { if (e?.code !== 'ENOENT') errors.push(`disk-floor.json: ${firstLine(e)}`); }
  }
  const number = (v) => (v === undefined || v === '' ? undefined : Number(v));
  const raw = String(env.WE_DISK_FLOOR ?? '').trim().toLowerCase();
  const switched = ['on', '1', 'true'].includes(raw) ? true : ['off', '0', 'false'].includes(raw) ? false : undefined;
  const r = cascadePolicy('diskFloor', tool, { standard: DISK_FLOOR_STANDARD, platform: prefs, valid: VALID, env,
    envValues: { enabled: switched, minFreeGib: number(env.WE_DISK_FLOOR_MIN_FREE_GIB), resumeFreeGib: number(env.WE_DISK_FLOOR_RESUME_GIB) } });
  const value = { ...DISK_FLOOR_STANDARD, ...r.value };
  // Someone who wrote a malformed switch meant to configure this host: a typo must not quietly turn the floor off.
  if (switched === undefined && r.invalid.some((s) => /\.enabled=/.test(s))) value.enabled = true;
  // `ignored`: a CI or test process neither follows nor touches this host's floor (its settings, its state file).
  if (switched !== true && (env.CI || ambient.CI || isUnderTest(env) || isUnderTest(ambient))) return { enabled: false, ignored: true, errors: [], invalid: [] };
  return { enabled: value.enabled, minFreeGib: value.minFreeGib, resumeFreeGib: Math.max(value.resumeFreeGib, value.minFreeGib), errors, invalid: r.invalid };
}

/** PURE: the floor with its resume band. `free === null` means the disk could not be read. */
export function decideDiskFloor({ free, minFreeGib, resumeFreeGib, wasLow = false }) {
  // `low` is the band's memory. An unreadable disk holds too, but does not change it.
  const low = free === null ? wasLow : free < minFreeGib || (wasLow && free < resumeFreeGib);
  return { low, unreadable: free === null, held: low || free === null };
}

const stateFile = (env) => join(String(env.WE_DISK_FLOOR_STATE_DIR ?? '').trim() || hostStateRoot(), 'disk-floor.json');
function readState(path) {
  try { const s = JSON.parse(readFileSync(path, 'utf8')); return s && typeof s === 'object' && typeof s.held === 'boolean' ? s : null; } catch { return null; }
}
function writeState(path, state) {
  const tmp = `${path}.${process.pid}.tmp`;
  try { mkdirSync(dirname(path), { recursive: true }); writeFileSync(tmp, `${JSON.stringify(state)}\n`); renameSync(tmp, path); return true; }
  catch { try { unlinkSync(tmp); } catch { /* nothing to remove */ } return false; }
}

/** What this process remembers between calls: the last reading, and the last state for when the disk is too full to save it. */
export const createDiskFloorMemory = () => ({ reading: null, state: null, unsaved: false, loggedAt: 0, loggedKey: null, settingsNote: null });
const processMemory = createDiskFloorMemory();

/**
 * May a NEW start go ahead? Never throws.
 * @returns {{admit:boolean, enabled:boolean, freeGib?:number|null, unreadable?:boolean, kind?:'host-load', signal?:'disk-floor', why?:string}}
 *   A refusal has the shape of the host-load refusal, so every caller already treats it as "wait, retry next pass".
 */
export function diskFloorAdmission({ gate = 'start', kind = 'start', env = process.env, settings = loadDiskFloorSettings, read = readFreeGib,
  nowMs = Date.now(), memory = processMemory, log = (line) => process.stderr.write(line) } = {}) {
  const say = (line) => { try { log(`disk-floor: ${line}\n`); } catch { /* logging never changes a gate */ } };
  let s;
  try { s = settings({ env }); } catch (e) { s = { enabled: false, errors: [firstLine(e)] }; }
  if (s.ignored) return { admit: true, enabled: false, ignored: true };
  const path = stateFile(env);
  const saved = readState(path);
  const prev = memory.unsaved ? memory.state : saved ?? memory.state;
  const envSwitch = env.WE_DISK_FLOOR !== undefined;
  const switchedOff = ['off', '0', 'false'].includes(String(env.WE_DISK_FLOOR ?? '').trim().toLowerCase());
  if (!switchedOff && s.errors?.length && positive(prev?.minFreeGib) && positive(prev?.resumeFreeGib)) {
    // An enable switch can survive a settings read failure while its thresholds fall back: keep the last known numbers.
    const note = `settings unreadable (${s.errors.join('; ')}); keeping the last known floor ${prev.minFreeGib}/${prev.resumeFreeGib} GiB`;
    if (memory.settingsNote !== note) { memory.settingsNote = note; say(note); }
    s = { enabled: true, minFreeGib: prev.minFreeGib, resumeFreeGib: prev.resumeFreeGib };
  }
  if (!s.enabled) {
    // A floor switched off in the host's settings leaves no old numbers behind. One process's env switch touches nothing.
    if (!envSwitch && !s.errors?.length) {
      if (saved) { try { unlinkSync(path); } catch { /* next call */ } }
      memory.state = null;
      memory.unsaved = false;
    }
    return { admit: true, enabled: false, why: s.errors?.length ? `settings unreadable: ${s.errors.join('; ')}` : 'not switched on in its settings' };
  }

  const age = memory.reading ? nowMs - memory.reading.at : Infinity;
  if (!(age >= 0 && age < (memory.reading?.error ? DISK_READ_FAILED_CACHE_MS : DISK_READ_CACHE_MS))) {
    let free = null; let error = null;
    try { free = read(); if (!Number.isFinite(free)) { free = null; error = 'the reading is not a number'; } } catch (e) { error = firstLine(e); }
    memory.reading = { at: nowMs, free, error };
  }
  const { free, error } = memory.reading;
  const { held, low, unreadable } = decideDiskFloor({ free, minFreeGib: s.minFreeGib, resumeFreeGib: s.resumeFreeGib, wasLow: prev?.low === true });
  const at = new Date(nowMs).toISOString();
  const state = { held, low, freeGib: free === null ? null : Math.round(free * 10) / 10, minFreeGib: s.minFreeGib, resumeFreeGib: s.resumeFreeGib,
    since: prev?.held === held && prev.since ? prev.since : at, unreadableSince: unreadable ? prev?.unreadableSince ?? at : null,
    ...(unreadable ? { error } : {}), at };
  const changed = !prev || ['held', 'low', 'minFreeGib', 'resumeFreeGib', 'unreadableSince'].some((k) => prev[k] !== state[k]);
  if (changed || memory.unsaved || !(nowMs - Date.parse(prev.at) < DISK_STATE_REFRESH_MS)) memory.unsaved = !writeState(path, state);
  memory.state = state;

  if (!held) {
    if (memory.loggedKey) { memory.loggedKey = null; say(`starts resume: ${free.toFixed(1)} GiB free (floor ${s.minFreeGib}, resume ${s.resumeFreeGib})`); }
    return { admit: true, enabled: true, freeGib: free };
  }
  const why = unreadable
    ? `disk-floor: free space unreadable since ${state.unreadableSince} (${error}); new starts wait, running work and merges go on`
    : `disk-floor: ${free.toFixed(1)} GiB free, ${free < s.minFreeGib ? `below the ${s.minFreeGib} GiB floor` : 'still recovering'}; new starts wait until ${s.resumeFreeGib} GiB, running work and merges go on`;
  const key = unreadable ? 'unreadable' : 'low';
  if (memory.loggedKey !== key || nowMs - memory.loggedAt >= DISK_HOLD_LOG_MS) {
    memory.loggedKey = key; memory.loggedAt = nowMs;
    say(`HOLD gate=${gate} kind=${kind} ${why.slice('disk-floor: '.length)}`);
  }
  return { admit: false, enabled: true, freeGib: free, unreadable, kind: 'host-load', signal: 'disk-floor', why };
}

/** The dry look: the free space, the settings this checkout sees, and what a start would be told now. Writes nothing. */
export function diskFloorReport({ env = process.env, settings = loadDiskFloorSettings, path = workVolume(), df = dfStatfs } = {}) {
  let free = null; let readError;
  try { free = readFreeGib({ path, df }); } catch (e) { readError = firstLine(e); }
  const { enabled, errors, minFreeGib = DISK_FLOOR_STANDARD.minFreeGib, resumeFreeGib = DISK_FLOOR_STANDARD.resumeFreeGib } = settings({ env });
  const saved = readState(stateFile(env));
  const { held } = decideDiskFloor({ free, minFreeGib, resumeFreeGib, wasLow: saved?.low === true });
  return { floor: enabled ? 'ON' : 'OFF', newStarts: !enabled ? `allowed (floor off; ${held ? 'would wait' : 'would also be allowed'} with it on)` : held ? 'wait' : 'allowed',
    volume: path, freeGib: free, ...(readError ? { readError } : {}), minFreeGib, resumeFreeGib, ...(errors.length ? { settingsErrors: errors } : {}), savedState: saved };
}

// An importer's first argument may be a plain word: resolving it must never break the import.
const isMain = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (isMain()) console.log(JSON.stringify(diskFloorReport(), null, 2));
