/**
 * A service's `gh` is the generated shim. When the real gh below it is ended before it answered, a merge call may
 * have arrived: the shim says so with one exit code, and `sendMergeCall` hands that on as "no clear answer".
 * Everything here runs a made-up gh; nothing reaches GitHub.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderGhShimScript } from '../gh-app-shim.mjs';
import { sendMergeCall } from '../merge-owner-check.mjs';
import { keepAliveScript } from '../test-keepalive.mjs';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const THROTTLE = join(REPO_ROOT, 'scripts', 'lib', 'gh-throttle.mjs');

let controlWas;
// The shim imports the throttle only from the checkout it resolves as its own: make that this one.
beforeAll(() => { controlWas = process.env.WE_CONTROL_CLONE; process.env.WE_CONTROL_CLONE = REPO_ROOT; });
afterAll(() => {
  if (controlWas === undefined) delete process.env.WE_CONTROL_CLONE;
  else process.env.WE_CONTROL_CLONE = controlWas;
});

/** The three ways the shim reaches the real gh. */
const ROUTES = [
  ['the throttle in the shim\'s own process', () => THROTTLE],
  // Another path to the same module is not the canonical one to the shim, so it runs the throttle as a child.
  ['the throttle as a child process', dir => {
    const relay = join(dir, 'relay.mjs');
    writeFileSync(relay, `import { spawnSync } from 'node:child_process';
const r = spawnSync(process.execPath, [${JSON.stringify(THROTTLE)}, ...process.argv.slice(2)], { stdio: 'inherit' });
process.exitCode = r.status ?? 1;
`);
    return relay;
  }],
  ['the direct call, with no throttle', dir => join(dir, 'no-such-throttle.mjs')],
];

/** A `gh` on PATH that is the shim, over a made-up real gh that notes the call and then runs `body`. */
function withShim(throttlePath, body, run) {
  const dir = mkdtempSync(join(tmpdir(), 'we-gh-unanswered-'));
  try {
    const real = join(dir, 'real-gh');
    const sent = join(dir, 'sent');
    writeFileSync(real, `#!${process.execPath}\nrequire('node:fs').appendFileSync(${JSON.stringify(sent)}, 'sent\\n');\n${body}\n`);
    chmodSync(real, 0o755);
    const shim = join(dir, 'gh');
    writeFileSync(shim, renderGhShimScript({ realGhPath: real, cachePath: join(dir, 'cache.json'), ghThrottleCliPath: throttlePath(dir) }));
    chmodSync(shim, 0o755);
    const env = {
      PATH: `${dir}${delimiter}${dirname(process.execPath)}${delimiter}${process.env.PATH}`,
      HOME: dir, WE_GH_THROTTLE_LOCK_ROOT: join(dir, 'locks'),
    };
    return run({ env, sends: () => (existsSync(sent) ? readFileSync(sent, 'utf8').trim().split('\n').length : 0) });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** The merge call as a service asked about makes it: plain `gh` from PATH, through `sendMergeCall`. */
function mergeThrough(env) {
  try {
    sendMergeCall({ owner: { allowed: true, asked: true },file: 'gh', args: ['pr', 'merge', '5', '--repo', 'web-everything/web-everything', '--merge'],
      options: { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env }, limitMs: 20_000 });
  } catch (e) { return e; }
  return null;
}

const ENDED_AFTER_SEND = `process.kill(process.pid, 'SIGKILL');`;
const REFUSED = `process.stderr.write('GraphQL: Pull Request is not mergeable\\n'); process.exitCode = 1;`;

describe.each(ROUTES)('a merge call through the shim: %s', (_name, throttlePath) => {
  it('the real gh ended by a signal after the send is no clear answer', () => {
    withShim(throttlePath, ENDED_AFTER_SEND, ({ env, sends }) => {
      const error = mergeThrough(env);
      expect(sends()).toBe(1);
      expect(error).toMatchObject({ status: 124, endedAtLimit: true });
    });
  }, 60_000);

  it('a refusal by GitHub stays an ordinary failure', () => {
    withShim(throttlePath, REFUSED, ({ env, sends }) => {
      const error = mergeThrough(env);
      expect(sends()).toBe(1);
      expect(error.status).toBe(1);
      expect(error.endedAtLimit).toBeUndefined();
    });
  }, 60_000);
});

describe('a merge call through the shim: the throttle ends the real gh at its time limit', () => {
  it.each(ROUTES.slice(0, 2))('is no clear answer (%s)', (_name, throttlePath) => {
    withShim(throttlePath, keepAliveScript({ maxLifetimeMs: 60_000 }), ({ env }) => {
      const error = mergeThrough({ ...env, WE_GH_THROTTLE_OUTER_INV: 'outer', WE_GH_THROTTLE_OUTER_TIMEOUT_MS: '2000' });
      expect(error).toMatchObject({ status: 124, endedAtLimit: true });
    });
  }, 60_000);
});
