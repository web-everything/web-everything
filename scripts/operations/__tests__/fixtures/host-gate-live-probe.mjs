/** Isolated CLI proof: private HOME, GitHub shim, marker identities and process groups. */
import * as fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { OWNER_CACHE_TTL_MS as TTL } from '../../../lib/daemon-host-owner-cache.mjs';
const HOST = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222';
const POLL_SLACK_MS = 5_000;
/** Live probe shared-phase evidence: first read within TTL + slack of A;
 * later gaps and the tail to F within 2 * TTL + slack, at most one read/window.
 * In-step polls can reuse a just-under-TTL entry, leaving one healthy empty window.
 * Four TTLs ensure a lone timely read cannot pass the tail limit. */
export function assessProbe(p, n) {
  const errors = [];
  if (p.participants.length !== n || p.participants.some((v) => !v.aliveAtA || !v.aliveBeforeF)) errors.push('missing-participant');
  if (new Set(p.participants.map((v) => v.identity)).size !== n || new Set(p.participants.map((v) => v.marker)).size !== n) errors.push('duplicate-identity');
  if (p.startup.ref !== n || p.startup.contents !== n) errors.push('startup-reads');
  const reads = Array.isArray(p.sharedRefAt) ? [...p.sharedRefAt] : [];
  const valid = Number.isSafeInteger(p.A) && Number.isSafeInteger(p.F) && reads.length > 0
    && reads.every((at) => Number.isSafeInteger(at) && at >= p.A && at < p.F);
  if (valid) reads.sort((a, b) => a - b);
  if (!valid || reads[0] - p.A > TTL + POLL_SLACK_MS
    || reads.some((at, i) => i > 0 && at - reads[i - 1] > 2 * TTL + POLL_SLACK_MS)
    || p.F - reads.at(-1) > 2 * TTL + POLL_SLACK_MS) errors.push('shared-polling-gap');
  if (valid && new Set(reads.map((at) => Math.floor(at / TTL))).size < reads.length) errors.push('shared-budget');
  if (p.participants.some((v) => !Number.isFinite(v.revokedAt) || v.revokedAt < p.F || v.revokedAt - p.F >= p.bound
    || !v.groupGone || v.groupGoneUnaided !== true || v.gateGroupGoneUnaided !== true || v.cleanupFoundLive !== false)) errors.push('revocation-or-group');
  if (!p.sentinelAlive || !p.gateGroupsGone) errors.push('process-isolation');
  if (!p.allPinned) errors.push('github-host');
  return errors;
}
export async function runLiveProbe({ gate, gates = 3, gateBuild = 'main', tempRoot,
  wallNow = Date.now, clock = () => performance.now(), pause = delay, spawnProcess = spawn,
  signal = (pid, sig) => process.kill(pid, sig), node = process.execPath, sleepCommand = '/bin/sleep' } = {}) {
  if (!gate || !tempRoot || !Number.isSafeInteger(gates) || gates < 1 || gates > 18 || !['main', 'pinned'].includes(gateBuild)) throw new Error('invalid-probe-input');
  const home = await fs.mkdtemp(join(tempRoot, 'host-gate-probe-'));
  const processes = [], participants = [], statePath = join(home, 'owner.json'), callsPath = join(home, 'calls.jsonl');
  const state = { sha: 'a'.repeat(40), owners: { ['a'.repeat(40)]: HOST, ['b'.repeat(40)]: OTHER } };
  const alive = (pid) => { try { signal(-pid, 0); return true; } catch (e) { if (e.code === 'ESRCH') return false; throw e; } };
  const childAlive = (pid) => { try { signal(pid, 0); return true; } catch (e) { if (e.code === 'ESRCH') return false; throw e; } };
  const stop = (pid, sig) => {
    // Sample before every fixture signal. Later cleanup never changes unaided evidence.
    const owners = participants.filter((p) => p.pgid === pid || p.gatePid === pid);
    if (owners.length && alive(pid)) for (const p of owners) p.cleanupFoundLive = true;
    try { signal(-pid, sig); } catch (e) { if (e.code !== 'ESRCH') throw e; }
  };
  const until = async (test, ms, reason) => {
    const end = clock() + ms;
    for (let i = 0; i <= Math.ceil(ms / 100); i++) {
      if (await test()) return;
      if (clock() >= end) break;
      await pause(Math.min(100, Math.max(0, end - clock())));
    }
    throw Object.assign(new Error(reason), { code: reason });
  };
  const readMarker = async (p) => {
    try {
      if (gateBuild === 'pinned') {
        p.childPid = Number((await fs.readFile(p.childFile, 'utf8')).trim());
        if (!Number.isSafeInteger(p.childPid) || p.childPid <= 1) throw new Error('invalid-probe-child');
        p.pgid = p.gatePid; return;
      }
      const m = JSON.parse(await fs.readFile(p.marker, 'utf8'));
      if (Number.isSafeInteger(m.pgid) && m.pgid > 1) { p.pgid = m.pgid; p.childPid = m.pgid; }
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  };
  let result, sentinel, primaryError;
  const cleanupErrors = [];
  const attempt = async (fn) => { try { await fn(); } catch (error) { cleanupErrors.push(error); } };
  try {
    const bin = join(home, 'bin'); await fs.mkdir(bin);
    await fs.mkdir(join(home, '.claude'), { mode: 0o700 });
    await fs.writeFile(join(home, '.claude', 'host-id'), HOST + '\n', { mode: 0o600 });
    await fs.writeFile(join(home, 'preferences.json'), '{}');
    await fs.writeFile(statePath, JSON.stringify(state)); await fs.writeFile(callsPath, '');
    const shim = `#!${node}
const fs = require('node:fs');
const args = process.argv.slice(2), s = JSON.parse(fs.readFileSync(process.env.PROBE_OWNER, 'utf8'));
if (args[0] !== 'api' || args[1] !== '--hostname' || args[2] !== 'github.com' || process.env.GH_HOST !== 'github.com') process.exit(2);
const path = args[3], ref = path.includes('/git/ref/heads/daemon-host-owner');
fs.appendFileSync(process.env.PROBE_CALLS, JSON.stringify({at: Date.now(), ref, args, host: process.env.GH_HOST}) + '\n');
if (ref) console.log(JSON.stringify({ object: { type: 'commit', sha: s.sha } }));
else { const sha = path.split('?ref=')[1]; if (!s.owners[sha]) process.exit(3);
console.log(JSON.stringify({type:'file',encoding:'base64',content:Buffer.from(s.owners[sha]+'\n').toString('base64')})); }
`;
    const childScript = join(home, 'probe-child.sh');
    await fs.writeFile(childScript, `printf '%s\\n' "$$" > "$1"
exec "$2" 3600
`);
    // Escape newlines inside the generated JavaScript string literals.
    await fs.writeFile(join(bin, 'gh'), shim.replace("+ '\n');", "+ '\\n');").replace("+'\n').", "+'\\n')."), { mode: 0o700 });
    const env = { ...process.env, HOME: home, PATH: [bin, dirname(node), '/usr/bin', '/bin'].join(':'),
      PROBE_OWNER: statePath, PROBE_CALLS: callsPath, WE_PLATFORM_PREFERENCES_FILE: join(home, 'preferences.json') };
    // Refuse early on hosts where an exited private group cannot be proven ESRCH.
    const permissionProbe = spawnProcess(sleepCommand, ['0'], { cwd: home, detached: true, stdio: 'ignore', env });
    processes.push(permissionProbe); permissionProbe.on('error', (error) => { primaryError = error; });
    await until(() => permissionProbe.exitCode !== null || permissionProbe.signalCode !== null || primaryError, 5000, 'group-probe-exit-timeout');
    if (primaryError) throw primaryError;
    try { if (alive(permissionProbe.pid)) throw new Error('group-probe-still-alive'); }
    catch (error) { throw new Error(`group-death-probe-refused:${error.code ?? error.message}`); }
    sentinel = spawnProcess(sleepCommand, ['3600'], { cwd: home, detached: true, stdio: 'ignore', env }); processes.push(sentinel);
    sentinel.on('error', (error) => { primaryError = error; });
    for (let i = 0; i < gates; i++) {
      const identity = `probe-${i}`, key = createHash('sha256').update(JSON.stringify([identity])).digest('hex');
      const marker = join(home, '.web-everything', 'daemon-host-gate', key + '.json');
      const p = { identity, marker, pgid: null, aliveAtA: false, aliveBeforeF: false, revokedAt: null, groupGone: false,
        groupGoneUnaided: false, groupGoneUnaidedAt: null, gateGroupGoneUnaided: false, gateGroupGoneUnaidedAt: null,
        cleanupFoundLive: false, output: '' };
      p.childFile = join(home, identity + '.pid');
      const child = spawnProcess(node, [gate, ...(gateBuild === 'main' ? [`--daemon=${identity}`] : []), '--', '/bin/sh', childScript, p.childFile, sleepCommand], { cwd: home, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env });
      p.gatePid = child.pid; p.child = child; participants.push(p); processes.push(child);
      child.on('error', (error) => { p.error = error.message; });
      for (const stream of [child.stdout, child.stderr]) stream.on('data', (bytes) => { p.output = (p.output + bytes).slice(-65536); });
    }
    await until(async () => {
      for (const p of participants) {
        if (p.error || p.child.exitCode !== null || p.child.signalCode !== null) throw new Error(`missing-participant:${p.identity}:${p.error ?? p.output}`);
        await readMarker(p);
      }
      return participants.every((p) => p.childPid && childAlive(p.childPid));
    }, 60_000, 'missing-participant');
    const A = wallNow(); for (const p of participants) p.aliveAtA = childAlive(p.childPid);
    const target = Math.ceil((A + 4 * TTL) / TTL) * TTL;
    await until(() => wallNow() >= target, target - A + 1000, 'shared-phase-deadline');
    for (const p of participants) p.aliveBeforeF = childAlive(p.childPid);
    state.sha = 'b'.repeat(40); const temporary = statePath + '.tmp'; await fs.writeFile(temporary, JSON.stringify(state)); await fs.rename(temporary, statePath);
    const F = wallNow();
    await until(() => {
      for (const p of participants) if (p.revokedAt === null && !childAlive(p.childPid)) p.revokedAt = wallNow();
      return participants.every((p) => p.revokedAt !== null);
    }, 84_000, 'revocation-bound');
    // Only signal 0 is allowed until both groups have disappeared unaided, or
    // the gate's 30 s grace plus 30 s death-confirmation budget has expired.
    try {
      await until(() => {
        for (const p of participants) {
          if (!p.groupGoneUnaided && !alive(p.pgid)) {
            p.groupGoneUnaided = true; p.groupGoneUnaidedAt = wallNow();
          }
          if (!p.gateGroupGoneUnaided && !alive(p.gatePid)) {
            p.gateGroupGoneUnaided = true; p.gateGroupGoneUnaidedAt = wallNow();
          }
        }
        return participants.every((p) => p.groupGoneUnaided && p.gateGroupGoneUnaided);
      }, 60_000, 'unaided-group-death-timeout');
    } catch (error) {
      if (error.code !== 'unaided-group-death-timeout') throw error;
      // Retain the failed evidence for assessProbe; cleanup still runs below.
    }
    const calls = (await fs.readFile(callsPath, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
    const startup = { ref: 0, contents: 0 }, sharedRefByWindow = {}, sharedRefAt = calls.filter((c) => c.ref && c.at >= A && c.at < F).map((c) => c.at).sort((a, b) => a - b);
    for (const c of calls) {
      if (c.at < A) startup[c.ref ? 'ref' : 'contents']++;
    }
    for (const at of sharedRefAt) { const w = Math.floor(at / TTL); sharedRefByWindow[w] = (sharedRefByWindow[w] ?? 0) + 1; }
    result = { A, F, bound: 84_000, participants, startup, sharedRefByWindow, sharedRefAt, sentinelAlive: alive(sentinel.pid),
      allPinned: calls.length > 0 && calls.every((c) => c.host === 'github.com' && c.args[1] === '--hostname' && c.args[2] === 'github.com') };
  } catch (error) { primaryError = error; }
  finally {
    try {
      for (const p of participants) {
        await attempt(() => readMarker(p));
        if (p.pgid) await attempt(() => stop(p.pgid, 'SIGKILL'));
      }
      for (const child of processes) if (child.pid) await attempt(() => stop(child.pid, 'SIGTERM'));
      await attempt(() => until(() => processes.every((p) => !p.pid || !alive(p.pid)), 5000, 'probe-cleanup'));
      for (const p of participants) await attempt(() => { p.groupGone = p.pgid !== null && !alive(p.pgid); });
      if (result) await attempt(() => { result.gateGroupsGone = processes.every((p) => !p.pid || !alive(p.pid)); });
    } finally {
      for (const p of participants) if (p.pgid) await attempt(() => stop(p.pgid, 'SIGKILL'));
      for (const child of processes) if (child.pid) {
        await attempt(() => stop(child.pid, 'SIGKILL'));
        // Direct-child cleanup can succeed when a sandbox denies group signals; it never counts as proof.
        if (child.exitCode === null && child.signalCode === null) await attempt(() => { if (!child.kill('SIGKILL')) throw new Error('probe-direct-cleanup-failed'); });
      }
      await attempt(() => fs.rm(home, { recursive: true, force: true }));
    }
  }
  if (primaryError || cleanupErrors.length) throw new AggregateError([primaryError, ...cleanupErrors].filter(Boolean), `probe-refused:${primaryError?.message ?? cleanupErrors[0]?.message}`);
  return { ...result, participants: participants.map(({ child, output, ...p }) => p) };
}
export async function main(argv, { out = console.log } = {}) {
  const args = {};
  for (let i = 0; i < argv.length; i++) { const key = argv[i]; if (!['--gate', '--gate-build', '--gates', '--out', '--temp-root'].includes(key) || !argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error('invalid-probe-flag'); args[key.slice(2)] = argv[++i]; }
  const probe = await runLiveProbe({ gate: args.gate, gateBuild: args['gate-build'], gates: Number(args.gates), tempRoot: args['temp-root'] ?? process.env.TMPDIR });
  if (args.out) await fs.writeFile(args.out, JSON.stringify(probe, null, 2) + '\n');
  const errors = assessProbe(probe, Number(args.gates)); out(JSON.stringify({ errors, probe })); return errors.length ? 1 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).then((code) => { process.exitCode = code; }).catch((error) => { console.error(error.message); process.exitCode = 1; });
