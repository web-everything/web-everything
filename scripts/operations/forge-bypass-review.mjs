/** Read-only bypass review composition root. Unknown observations require an operator to re-read. */
import { spawn } from 'node:child_process';
import { isUtf8 } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateManifest, reviewBypass } from '../lib/forge-adapter/bypass-review.mjs';
import { readLive } from '../lib/forge-adapter/github/bypass-review.mjs';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
export function createRunner({ binary = process.execPath, prefix = [join(ROOT, 'scripts/lib/gh-throttle.mjs')],
  cwd = ROOT, timeoutMs = 30000, spawnChild = spawn } = {}) {
  return (argv, options) => new Promise(resolve => {
    let child, timer, bytes = 0, reason, settled = false;
    const chunks = [];
    const finish = status => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      const raw = Buffer.concat(chunks), valid = isUtf8(raw);
      if (!reason && !valid) reason = 'invalid-utf8';
      resolve({ status, stdout: valid ? raw.toString('utf8') : raw, ...(reason ? { reason, timedOut: reason === 'timeout' } : {}) });
    };
    const kill = why => {
      if (reason) return;
      reason = why;
      try { process.kill(-child.pid, 'SIGKILL'); }
      catch { reason = 'termination-failed'; finish(null); }
    };
    try { child = spawnChild(binary, [...prefix, ...argv.slice(1)], { cwd, env: options.env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch { reason = 'spawn-error'; finish(null); return; }
    timer = setTimeout(() => kill('timeout'), Math.min(timeoutMs, options.timeoutMs));
    child.on('error', () => { reason = 'spawn-error'; finish(null); });
    child.stdout.on('data', data => { bytes += data.length; if (bytes > 1048576) kill('output-limit'); else chunks.push(Buffer.from(data)); });
    child.stderr.on('data', data => { bytes += data.length; if (bytes > 1048576) kill('output-limit'); });
    child.on('close', (status, signal) => { if (signal && !reason) reason = 'signal'; finish(status); });
  });
}
export async function main({ argv = process.argv.slice(2), env = process.env, run, cwd = ROOT,
  manifestPath = join(ROOT, 'scripts/rulesets/main-bypass-set.json'), now = () => new Date().toISOString(),
  read = readFileSync, stdout = text => process.stdout.write(text), stderr = text => process.stderr.write(text), runnerOptions } = {}) {
  if (!Array.isArray(argv) || argv.length > 1 || argv.some(a => typeof a !== 'string' || !/^--manifest=.+$/.test(a))) {
    stderr('bypass-review: bad-argv; use [--manifest=<path>]\n'); return 2;
  }
  let manifest, manifestBytes;
  try { manifestBytes = read(argv.length ? argv[0].slice('--manifest='.length) : manifestPath);
    manifest = JSON.parse(manifestBytes.toString()); validateManifest(manifest); }
  catch { stderr('bypass-review: bad-manifest; operator must supply a readable, valid manifest\n'); return 2; }
  const at = now(), live = await readLive({ ...manifest, committedIds: manifest.rulesets.map(r => r.id).sort((a, b) => a - b), env, at, now },
    run ?? createRunner({ cwd, ...runnerOptions }));
  const record = reviewBypass({ manifest, manifestBytes, live, at }); stdout(`${JSON.stringify(record)}\n`);
  if (record.outcome === 'unknown') stderr('bypass-review: unknown; operator must inspect the complete ruleset inventory and re-run with readable evidence\n');
  return { match: 0, diverged: 10, unknown: 20 }[record.outcome];
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(code => { process.exitCode = code; }).catch(() => { process.stderr.write('bypass-review: run-error; operator must re-read\n'); process.exitCode = 20; });
}
