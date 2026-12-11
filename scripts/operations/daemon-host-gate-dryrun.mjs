/** HGD-1: evidence only. All host IO is supplied by the runner; no sinks or signals. */
import { op } from './registry.mjs';
import { compute } from './step-kinds.mjs';
export const HOST_GATE_DRYRUN_OP = 'daemon-host-gate-dryrun';
const inspections = new WeakMap();
export function recordHostGateDryrunWarning(declaration, line) {
  const warnings = inspections.get(declaration)?.io.warnings;
  if (!warnings) throw new Error('dryrun: warning received for an unknown declaration');
  warnings.push(line);
}
export function hostGateDryrunOperation(io) {
  const state = { io: { ...io, warnings: [] }, report: null, candidates: null };
  const declaration = op(HOST_GATE_DRYRUN_OP, { input: { candidates: { type: 'string', required: false, default: 'bindings', enum: ['bindings', 'bindings,uuid'] } }, verdictFrom: 'read',
    read: compute({ reads: ['input.candidates'], fn: view => {
      if (!state.report || state.candidates !== view.input.candidates) throw new Error('dryrun: snapshot not prepared for these candidates; use the CLI diagnostic');
      return state.report;
    } }) });
  inspections.set(declaration, state);
  return declaration;
}
// Engine compute steps are synchronous. Await main's guards before entering the engine.
export async function prepareHostGateDryrun(declaration, input) {
  const state = inspections.get(declaration);
  if (!state) throw new Error('dryrun: unknown declaration; use the CLI diagnostic');
  state.report = null; state.candidates = null;
  state.report = await collectHostGateDryrun(state.io, input);
  state.candidates = input.candidates ?? 'bindings';
}
export function finishHostGateDryrun({ run, code, lines }) {
  const report = run?.verdict;
  return report && code === 0 ? { code: report.complete ? 0 : 2, lines: [JSON.stringify(report)] } : { code: run && !report ? 1 : code, lines };
}
export async function collectHostGateDryrun(io, { candidates = 'bindings', timeoutMs = 15000 } = {}) {
  if (!['bindings', 'bindings,uuid'].includes(candidates)) throw new Error('dryrun: unsupported candidates; use bindings or bindings,uuid');
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > 15000) throw new Error('dryrun: timeoutMs must be 1..15000');
  const { fs, path, exec, guard, home, repoRoot, env, uid, now } = io;
  const startedAt = now(), nonce = io.nonce(), caller = `${HOST_GATE_DRYRUN_OP}:${nonce}`;
  if (!Number.isSafeInteger(startedAt) || startedAt < 0) throw new Error('dryrun: clock unreadable; inspect the clock and retry');
  const errors = [], gates = [], forms = candidates.split(',');
  const add = (kind, label, detail) => errors.push({ kind, label, detail: String(detail?.message ?? detail) });
  const options = { encoding: 'utf8', timeout: 15000, maxBuffer: 1048576, stdio: ['ignore', 'pipe', 'pipe'], env };
  const call = (tool, args) => String(exec(tool, args, options));
  // Git can execute fsmonitor from checkout config, and inherited Git variables can
  // redirect the checkout, override config or write traces. Keep both reads literal
  // so the push gate pins their command identities independently of the site count.
  const gitEnv = Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith('GIT_')));
  Object.assign(gitEnv, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' });
  const mainSha = String(exec('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-C', repoRoot, 'rev-parse', 'HEAD'],
    { encoding: options.encoding, timeout: options.timeout, maxBuffer: options.maxBuffer, stdio: options.stdio, env: gitEnv, cwd: repoRoot })).trim();
  const mainDirty = String(exec('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-C', repoRoot, 'status', '--porcelain'],
    { encoding: options.encoding, timeout: options.timeout, maxBuffer: options.maxBuffer, stdio: options.stdio, env: gitEnv, cwd: repoRoot })).length > 0;
  if (!/^[a-f0-9]{40}$/.test(mainSha)) throw new Error('dryrun: git HEAD unreadable; inspect executing checkout');
  const unknown = reason => ({ decision: 'unknown', reason });
  const agents = path.join(home, 'Library', 'LaunchAgents');
  let files = [];
  try {
    files = fs.readdirSync(agents).filter(name => name.endsWith('.plist')).sort();
    if (files.length > 4096) throw new Error('inventory exceeds 4096 plists; inspect LaunchAgents manually');
  } catch (e) { add('launchagents-unreadable', null, e); files = []; }
  const missing = (e, key) => new RegExp(`No value at that key path or invalid key path: ${key}\\s*$`).test(String(e.stderr ?? ''));
  const ps = pid => {
    try {
      const text = call('ps', ['-o', 'pid=,ppid=,lstart=', '-p', String(pid)]).trim();
      const match = /^(\d+)\s+(\d+)\s+((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\s+\d{4})$/.exec(text);
      return match && Number(match[1]) === pid && Number.isSafeInteger(Number(match[2]))
        ? { start: match[3].replace(/\s+/g, ' ') } : { kind: 'ps-failed', detail: 'malformed ps identity' };
    } catch (e) { return { kind: e.status === 1 && !String(e.stdout ?? '').trim() ? 'gate-vanished' : 'ps-failed', detail: e }; }
  };
  for (const labelFile of files) {
    const file = path.join(agents, labelFile);
    let args, label;
    try { args = call('plutil', ['-extract', 'ProgramArguments', 'json', '-o', '-', file]); }
    catch (e) { if (!missing(e, 'ProgramArguments')) add('plist-unreadable', null, e); continue; }
    try {
      args = JSON.parse(args);
      if (!Array.isArray(args) || !args.every(arg => typeof arg === 'string')) throw new Error('ProgramArguments must be an array of strings');
    } catch (e) { add('plist-unparsable', null, e); continue; }
    if (!args.some(arg => path.basename(arg) === 'daemon-host-gate.mjs')) continue;
    try { label = call('plutil', ['-extract', 'Label', 'raw', '-o', '-', file]).trim(); }
    catch (e) { add(missing(e, 'Label') ? 'plist-unparsable' : 'plist-unreadable', null, e); continue; }
    if (!label || /[\s\x00-\x1f\x7f]/.test(label)) { add('plist-unparsable', null, 'invalid Label'); continue; }
    if (!/^com\.(we|plateau)\./.test(label)) continue;
    const gate = { label, labelFile, state: 'unknown', gatePid: null, childCount: null, live: {}, candidates: [] };
    gates.push(gate);
    let launch;
    try { launch = call('launchctl', ['print', `gui/${uid}/${label}`]); }
    catch (e) { if (e.status === 113) gate.state = 'not-loaded'; else add('launchctl-failed', label, e); continue; }
    const pidLines = launch.split('\n').filter(line => /^\s*pid\b/.test(line));
    if (!pidLines.length) {
      const lines = launch.trim().split('\n'), blocks = [], states = [];
      const outer = lines[0].trim() === `gui/${uid}/${label} = {`;
      let valid = !outer || lines.at(-1).trim() === '}';
      for (const raw of outer ? lines.slice(1, -1) : lines) {
        if (!valid) break;
        const line = raw.trim(), opening = /^([^{}]+?)\s*=\s*\{$/.exec(line);
        if (/^state\b/.test(line)) {
          if (!blocks.length) states.push(line);
          else if (blocks.length !== 1 || !['resource coalition', 'jetsam coalition'].includes(blocks[0])) { valid = false; break; }
        }
        if (opening) blocks.push(opening[1].trim());
        else if (line === '}') {
          if (!blocks.length) { valid = false; break; }
          blocks.pop();
        } else if (/[{}]/.test(line)) { valid = false; break; }
      }
      if (valid && !blocks.length && states.length === 1 && /^state = (?:waiting|not running)$/.test(states[0])) gate.state = 'loaded-idle';
      else add('launchctl-failed', label, 'unrecognized or ambiguous idle state; inspect launchctl output manually');
      continue;
    }
    const pidMatch = pidLines.length === 1 && /^\s*pid = ([1-9]\d*)\s*$/.exec(pidLines[0]);
    if (!pidMatch || !Number.isSafeInteger(Number(pidMatch[1]))) { add('launchctl-failed', label, 'malformed or ambiguous pid'); continue; }
    const pid = Number(pidMatch[1]); gate.gatePid = pid;
    const first = ps(pid);
    if (first.kind) { add(first.kind, label, first.detail); gate.state = first.kind === 'gate-vanished' ? 'vanished' : 'unknown'; continue; }
    let childCount = null;
    try {
      const children = call('pgrep', ['-P', String(pid)]).trim().split(/\s+/);
      if (!children.every(child => /^[1-9]\d*$/.test(child) && Number.isSafeInteger(Number(child))) || new Set(children).size !== children.length) throw new Error('malformed children');
      childCount = children.length;
    } catch (e) { if (e.status === 1 && !String(e.stdout ?? '').trim()) childCount = 0; else add('pgrep-failed', label, e); }
    const afterChildren = now(), second = ps(pid), elapsed = now() - afterChildren;
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > 2000 || second.kind === 'ps-failed') {
      add('ps-failed', label, second.detail ?? 'P2 exceeded 2 seconds; inspect gate again'); continue;
    }
    if (second.kind || second.start !== first.start) { add('gate-vanished', label, second.detail ?? 'pid reused'); gate.state = 'vanished'; continue; }
    if (childCount !== null) { gate.childCount = childCount; gate.state = childCount ? 'has-children' : 'no-children'; }
  }
  for (const gate of gates) if (gates.filter(other => other.label === gate.label).length > 1) {
    add('duplicate-label', gate.label, 'multiple plists share this Label; inspect LaunchAgents manually'); gate.state = 'unknown'; gate.childCount = null;
  }
  let thisHost = '', identityState;
  try {
    fs.lstatSync(path.join(home, '.claude', 'host-id'));
    thisHost = guard.getThisHost({ home, create: false }); identityState = thisHost ? 'ok' : 'invalid-or-unreadable';
  } catch (e) {
    identityState = e.code === 'ENOENT' ? 'unprovisioned' : 'host-id-lookup';
    if (identityState === 'host-id-lookup') add('host-id-lookup', null, e);
  }
  let pinned, pinnedHost = null;
  try {
    pinned = await io.loadPinned();
    if (!['getThisHost', 'readOwnerRemote', 'decideHostRole'].every(key => typeof pinned[key] === 'function')) throw new Error('pinned guard API unavailable');
    pinnedHost = pinned.getThisHost();
    if (typeof pinnedHost !== 'string' || !pinnedHost) throw new Error('pinned identity unavailable');
  } catch (e) { add('pinned-import', null, e); pinned = null; pinnedHost = null; }
  let raw;
  const response = guard.runGhApi(`repos/${io.slug}/contents/host?ref=daemon-host-owner`, { timeoutMs,
    execFile: (tool, args, opts) => {
      try {
        const bytes = String(exec(tool, args, { ...opts, env: { ...env, GH_HOST: 'github.com', GH_CALLER: caller,
          WE_GH_THROTTLE_RETRY_MAX_ATTEMPTS: '1', WE_GH_JSON_RETRIES: '0' } }));
        raw = { kind: 'returned', bytes }; return bytes;
      } catch (e) {
        raw = { kind: 'threw', code: e.code ?? null, signal: e.signal ?? null, status: e.status ?? null,
          stderrHead: Buffer.from(String(e.stderr ?? '')).subarray(0, 512).toString('utf8') }; throw e;
      }
    } });
  let ghError = null;
  const body = response.body;
  if (raw?.kind === 'threw') ghError = raw.code === 'ETIMEDOUT' || raw.signal === 'SIGKILL' ? 'gh-timeout' : response.status !== null ? 'gh-status' : 'gh-exec';
  else if (!raw || response.ok !== true || body?.type !== 'file' || body.encoding !== 'base64' || typeof body.content !== 'string' || body.content.length > 1024) ghError = 'gh-body';
  let encoded = null;
  if (!ghError) {
    encoded = body.content.replace(/[\r\n]/g, '');
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded) || Buffer.from(encoded, 'base64').toString('base64') !== encoded) ghError = 'gh-content';
    else if (typeof body.sha !== 'string' || body.sha.length !== 40 || !/^[a-f0-9]{40}$/.test(body.sha)) ghError = 'gh-sha';
  }
  if (ghError) add(ghError, null, 'ownership read unavailable; inspect gh evidence and retry before interpreting decisions');
  const replay = bytesB64 => async request => {
    if (request === `repos/${io.slug}/git/ref/heads/daemon-host-owner`) return { ok: true, status: 200, body: { object: { type: 'commit', sha: body.sha } } };
    if (request === `repos/${io.slug}/contents/host?ref=${body.sha}` || request === `repos/${io.slug}/contents/host?ref=daemon-host-owner`) return { ok: true, status: 200, body: { ...body, content: bytesB64 } };
    throw new Error('unexpected replay request');
  };
  const fix = forms.map(form => ({ form, bytesB64: thisHost ? Buffer.from(form === 'bindings' ? `studio\nstudio=${thisHost}` : thisHost).toString('base64') : null,
    requiresProvisioning: !thisHost, note: 'Evidence only; provisioning and redeploy require HOST-GATE-REDEPLOY. Bindings require HostName studio.' }));
  const evaluate = async bytesB64 => {
    const main = thisHost ? await guard.resolveHostRole({ thisHost, clock: now, source: guard.createGitHubOwnershipSource({ ghApi: replay(bytesB64) }) }) : null;
    let legacy = null, unreadable = false;
    if (pinned) {
      const owner = await pinned.readOwnerRemote({ ghApi: replay(bytesB64) });
      unreadable = owner.status === 'error'; const instant = now();
      legacy = pinned.decideHostRole({ thisHost: pinnedHost, owner: owner.status === 'unset' ? '' : owner.owner, ownerReadAt: instant, now: instant, atStart: true });
    }
    return { main, pinned: legacy, unreadable };
  };
  const live = ghError ? null : await evaluate(encoded);
  const predictions = !thisHost ? [] : ghError ? fix.map(fix => ({ form: fix.form })) : await Promise.all(fix.map(async fix => ({ form: fix.form, ...await evaluate(fix.bytesB64) })));
  const decision = (gate, prediction, column) => {
    if (gate.state === 'not-loaded') return { decision: 'no-gate', reason: 'not-loaded' };
    if (['vanished', 'unknown'].includes(gate.state)) return unknown(gate.state);
    if (ghError) return unknown(ghError);
    if (column === 'main' && !thisHost) return unknown(identityState);
    if (column === 'pinned' && !pinned) return unknown('pinned-import');
    const result = prediction[column];
    if (!result || !['active', 'standby'].includes(result.role)) return unknown('invalid-prediction');
    const value = result.role === 'active' ? 'owner' : gate.state !== 'has-children' ? 'standby' : column === 'main' ? 'revoke-possible'
      : prediction.unreadable ? 'revoke-possible-conditional-600s' : 'revoke-possible-next-poll';
    return { decision: value, reason: result.reason };
  };
  for (const gate of gates) {
    const columns = prediction => ({ main: decision(gate, prediction, 'main'), pinned: decision(gate, prediction, 'pinned') });
    gate.live = columns(live); gate.candidates = predictions.map(prediction => ({ form: prediction.form, ...columns(prediction) }));
  }
  const finishedAt = now(); let observed = null;
  if (!Number.isSafeInteger(finishedAt) || finishedAt < startedAt) throw new Error('dryrun: clock moved backwards or is unreadable; inspect the clock and retry');
  try {
    const ledger = io.ledgerPath(env), ledgerFilesRead = [];
    observed = { matchingLedgerLines: 0, byOutcome: {}, malformedLines: 0, ledgerFilesRead, cutoff: finishedAt };
    let rotated = false;
    try {
      const stat = fs.statSync(ledger + '.1'), stamps = [stat.mtimeMs, stat.ctimeMs];
      if (!stamps.every(Number.isFinite)) throw new Error('ledger rotation timestamps unavailable; inspect rotated ledger manually');
      rotated = stamps.some(stamp => Math.floor(stamp) >= startedAt && Math.floor(stamp) <= finishedAt);
    }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
    for (const file of rotated ? [ledger + '.1', ledger] : [ledger]) {
      if (fs.statSync(file).size > 16 * 1024 * 1024) throw new Error('ledger exceeds 16 MiB; inspect rotated ledger manually');
      const text = fs.readFileSync(file, 'utf8'); ledgerFilesRead.push(file);
      for (const line of text.split('\n').filter(Boolean)) {
        let row;
        try { row = JSON.parse(line); } catch { observed.malformedLines++; continue; }
        const ts = typeof row?.ts === 'number' ? row.ts : Date.parse(row?.ts);
        if (!Number.isFinite(ts) || typeof row.caller !== 'string' || typeof row.outcome !== 'string') { observed.malformedLines++; continue; }
        if (row.caller !== caller || ts < startedAt || ts > finishedAt) continue;
        observed.matchingLedgerLines++; Object.defineProperty(observed.byOutcome, row.outcome, { value: (Object.hasOwn(observed.byOutcome, row.outcome) ? observed.byOutcome[row.outcome] : 0) + 1, enumerable: true, configurable: true });
      }
    }
  } catch (e) { observed = null; add('ledger-unreadable', null, e); }
  return { schema: 1, nonce, startedAt, finishedAt, elapsedMs: finishedAt - startedAt,
    complete: errors.every(error => error.kind === 'ledger-unreadable'), errors, warnings: [...(io.warnings ?? [])], mainSha, mainDirty,
    hostId: { state: identityState }, pinnedHost,
    record: { blobSha: ghError ? null : body.sha, bytesB64: ghError ? null : encoded, version: ghError ? null : body.sha, versionSource: ghError ? null : 'synthesized-from-blob-sha' },
    gh: { raw }, gates, fix, observed, notPredicted: ['startup refusals', 'which child is the daemon', 'count of network attempts; ledger observation may omit late lines and double rotations'] };
}
