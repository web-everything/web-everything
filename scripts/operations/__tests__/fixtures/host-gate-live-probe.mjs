/** Isolated production CLI proof. No host services, credentials, process listing or remote IO. */
import * as fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { OWNER_CACHE_TTL_MS as TTL } from '../../../lib/daemon-host-owner-cache.mjs';
const HOST = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const sha = 'a'.repeat(40);
const otherSha = 'b'.repeat(40);
const alive = (pid) => {
  try { process.kill(pid, 0); return true; }
  catch (e) { if (e.code === 'ESRCH') return false; throw e; }
};
const waitFor = async (predicate, timeout, reason) => {
  const end = performance.now() + timeout;
  for (let n = 0; n <= Math.ceil(timeout / 50); n++) {
    if (predicate()) return;
    if (performance.now() >= end) break;
    await sleep(Math.min(50, end - performance.now()));
  }
  throw new Error(reason);
};
const rows = (path) => {
  try { return fs.readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map((s) => JSON.parse(s)); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
};
export async function runProbe({ root, gate, gates = 3, gateBuild = 'main', now = Date.now } = {}) {
  if (!root || !gate || !Number.isSafeInteger(gates) || gates < 1 || gates > 18 || gateBuild !== 'main') throw new Error('invalid-probe-input; this fixture proves the main gate');
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const home = join(root, 'home'), bin = join(root, 'bin');
  fs.mkdirSync(join(home, '.claude'), { recursive: true, mode: 0o700 }); fs.mkdirSync(bin);
  fs.writeFileSync(join(home, '.claude', 'host-id'), HOST + '\n', { mode: 0o600 });
  const preferences = join(root, 'preferences.json'); fs.writeFileSync(preferences, '{}');
  const owner = join(root, 'owner'), calls = join(root, 'calls.jsonl'), signals = join(root, 'signals.jsonl');
  const state = (host) => { const tmp = owner + '.tmp'; fs.writeFileSync(tmp, host); fs.renameSync(tmp, owner); };
  state(HOST);
  // Paths enter the shim as environment values; argv is never interpolated into a shell.
  fs.writeFileSync(join(bin, 'gh'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const at = args.indexOf('--hostname');
if (args[0] !== 'api' || at < 0 || args[at + 1] !== 'github.com' || process.env.GH_HOST !== 'github.com') process.exit(3);
const path = args.at(-1);
const kind = path.endsWith('/git/ref/heads/daemon-host-owner') ? 'ref' : (path.endsWith('/contents/host?ref=${sha}') || path.endsWith('/contents/host?ref=${otherSha}')) ? 'contents' : 'invalid';
fs.appendFileSync(process.env.PROBE_CALLS, JSON.stringify({at:Date.now(),args,host:process.env.GH_HOST,kind})+'\\n');
if (kind === 'invalid') process.exit(4);
const current = fs.readFileSync(process.env.PROBE_OWNER,'utf8');
const owner = kind === 'ref' ? current : path.endsWith('${sha}') ? '${HOST}' : '${OTHER}';
const body = kind === 'ref' ? {object:{type:'commit',sha:current === '${HOST}' ? '${sha}' : '${otherSha}'}} : {type:'file',encoding:'base64',content:Buffer.from(owner+'\\n').toString('base64')};
process.stdout.write(JSON.stringify(body));
`, { mode: 0o700 });
  const tracer = join(root, 'trace.mjs');
  fs.writeFileSync(tracer, `import {appendFileSync} from 'node:fs';
const kill=process.kill.bind(process);
process.kill=(pid,signal)=>{appendFileSync(process.env.PROBE_SIGNALS,JSON.stringify({pid,signal,at:Date.now()})+'\\n');return kill(pid,signal);};\n`);
  const env = { HOME: home, TMPDIR: root, PATH: [bin, dirname(process.execPath), '/usr/bin', '/bin'].join(':'),
    WE_PLATFORM_PREFERENCES_FILE: preferences, PROBE_OWNER: owner, PROBE_CALLS: calls, PROBE_SIGNALS: signals };
  const processes = [], children = [], identities = [], markers = [];
  let sentinel;
  const failures = []; const output = [];
  const stop = async (p) => {
    if (p.exitCode !== null || p.signalCode !== null) return;
    p.kill('SIGTERM');
    await waitFor(() => p.exitCode !== null || p.signalCode !== null, 5000, 'probe-process-stop-timeout').catch(async (e) => {
      failures.push(e.message); p.kill('SIGKILL');
      await waitFor(() => p.exitCode !== null || p.signalCode !== null, 5000, 'probe-process-kill-timeout');
    });
  };
  let report;
  try {
    sentinel = spawn('/bin/sleep', ['3600'], { cwd: root, env, detached: true, stdio: 'ignore' });
    sentinel.on('error', (e) => failures.push(e.message));
    for (let i = 0; i < gates; i++) {
      const identity = `probe-${i}`; identities.push(identity);
      const key = createHash('sha256').update(JSON.stringify([identity])).digest('hex');
      markers.push(join(home, '.web-everything', 'daemon-host-gate', key + '.json'));
      const p = spawn(process.execPath, ['--import', tracer, gate, `--daemon=${identity}`, '--', '/bin/sleep', '3600'],
        { cwd: root, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
      p.on('error', (e) => failures.push(e.message));
      let bytes = 0;
      for (const stream of [p.stdout, p.stderr]) stream.on('data', (s) => {
        bytes += s.length; if (bytes <= 64 * 1024) output.push(String(s)); if (bytes > 64 * 1024) { failures.push('probe-output-bound'); p.kill('SIGTERM'); }
      });
      processes.push(p);
    }
    await waitFor(() => {
      if (failures.length || processes.some((p) => p.exitCode !== null || p.signalCode !== null)) throw new Error('missing participant: gate exited before startup');
      children.length = 0;
      for (const path of markers) {
        let record;
        try { record = JSON.parse(fs.readFileSync(path, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return false; throw e; }
        if (!Number.isSafeInteger(record.pgid) || record.pgid <= 0 || !alive(record.pgid)) return false;
        children.push(record.pgid);
      }
      return children.length === gates;
    }, 60_000, 'missing participant: startup deadline');
    const aliveAtA = children.map((pid) => alive(pid));
    const A = now(); const startupCalls = rows(calls).filter((v) => v.at < A);
    const startup = { ref: startupCalls.filter((v) => v.kind === 'ref').length, contents: startupCalls.filter((v) => v.kind === 'contents').length };
    if (startup.ref !== gates || startup.contents !== gates || new Set(children).size !== gates) throw new Error('missing participant or invalid startup read counts');
    const plannedFlip = Math.ceil((A + 3 * TTL) / TTL) * TTL;
    await sleep(plannedFlip - now());
    if (children.some((pid) => !alive(pid)) || processes.some((p) => p.exitCode !== null || p.signalCode !== null)) throw new Error('missing participant: child exited before flip; ' + output.join(''));
    const aliveBeforeF = children.map((pid) => alive(pid));
    state(OTHER); const F = now();
    const deaths = new Map();
    await waitFor(() => {
      for (const pid of children) if (!deaths.has(pid) && !alive(-pid)) deaths.set(pid, now());
      return deaths.size === gates;
    }, 90_000 + 60_000, 'revocation deadline');
    const allCalls = rows(calls); const byWindow = new Map();
    for (const call of allCalls.filter((v) => v.at >= A && v.at < F && v.kind === 'ref')) {
      const w = Math.floor(call.at / TTL); byWindow.set(w, (byWindow.get(w) ?? 0) + 1);
    }
    const trace = rows(signals); const terms = children.map((pid) => ({ pid, goneAt: deaths.get(pid),
      at: trace.find((v) => v.pid === -pid && v.signal === 'SIGTERM')?.at }));
    const onlyProbeSignals = trace.every((v) => children.includes(-v.pid));
    const shared = [...byWindow].map(([window, ref]) => ({ window, ref }));
    const sentinelAlive = alive(sentinel.pid);
    const bound = TTL + 31_000 + 31_000;
    report = { ok: shared.length > 0 && shared.every((v) => v.ref <= 1) && terms.every((v) => v.at >= F && v.at - F <= bound && v.goneAt - v.at <= 30_000)
      && allCalls.every((v) => v.host === 'github.com' && v.args.includes('--hostname')) && onlyProbeSignals && sentinelAlive,
    participants: children.length, identities, children, aliveAtA, aliveBeforeF, A, F, startup, shared, terms, onlyProbeSignals, sentinelAlive, groupsGone: false };
  } finally {
    for (const p of processes) await stop(p);
    // Children were created by this fixture and recorded from its private markers only.
    for (const pid of children) if (alive(-pid)) process.kill(-pid, 'SIGKILL');
    if (sentinel) await stop(sentinel);
    await waitFor(() => processes.every((p) => !alive(-p.pid)) && children.every((pid) => !alive(-pid))
      && (!sentinel || !alive(-sentinel.pid)), 5000, 'probe-groups-not-ESRCH');
  }
  report.groupsGone = true; report.ok &&= failures.length === 0;
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = Object.fromEntries(Array.from({ length: Math.floor((process.argv.length - 2) / 2) }, (_, i) => [process.argv[2 + 2 * i], process.argv[3 + 2 * i]]));
  const out = args['--out'];
  if (!out) throw new Error('probe requires --out');
  const root = fs.mkdtempSync(join(process.env.TMPDIR, 'host-gate-proof-'));
  try {
    const result = await runProbe({ root, gate: args['--gate'], gateBuild: args['--gate-build'], gates: Number(args['--gates'] ?? 3) });
    fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n'); process.exitCode = result.ok ? 0 : 1;
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
