// @repo-scanning-test scope=files
import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import * as routes from '../lib/drain-mq-failure-recovery-io.mjs';
import { scanScope } from '../lib/repo-scan-tests.mjs';
import drainSource from '../merge-ai-prs.mjs?raw';
import adapterSource from '../lib/drain-mq-failure-recovery-io.mjs?raw';

const repo = 'fixture/routes', head = 'a'.repeat(40);
const offer = pr => ({ repo, pr, head, dryRun: false,
  guard: { hold: true, cause: 'head-failed', routeShape: true }, authorize: () => true });
const makeQueue = options => routes.createMqFailureRouteQueue(options);

describe('drain first-failure route queue', () => {
  it('complete runs at most three routes per pass and the rest stay eligible', async () => {
    const reads = [], claims = new Set(), selected = [];
    const route = vi.fn(async identity => {
      selected.push(identity.pr); reads.push(identity.pr);
      if (claims.has(identity.pr)) return { routed: false, reason: 'Already routed this head' };
      claims.add(identity.pr); return { routed: true };
    });
    const log = vi.fn(), queue = makeQueue({ route, log });
    queue.reset();
    for (const pr of [42, 43, 44, 45]) queue.add(offer(pr));
    await queue.complete();
    expect(selected).toEqual([42, 43, 44]);
    expect(reads.filter(pr => pr === 45)).toEqual([]);
    expect(claims.has(45)).toBe(false);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('route cap reached; retry next pass'));
    queue.reset();
    for (const pr of [42, 43, 44, 45]) queue.add(offer(pr));
    await queue.complete();
    expect(selected).toEqual([42, 43, 44, 45, 42, 43]);
    expect(claims.has(45)).toBe(true);
  });
  it('non-route-shape holds never enter the route queue', async () => {
    const route = vi.fn(), queue = makeQueue({ route });
    for (const patch of [{ dryRun: true }, { dryRun: undefined }, { authorize: undefined }, { authorize: true },
      { guard: { hold: false, cause: 'head-failed', routeShape: true } },
      { guard: { hold: true, cause: 'unknown', routeShape: true } },
      { guard: { hold: true, cause: 'head-failed', routeShape: false } },
      { guard: { hold: true, cause: 'head-failed' } }]) {
      expect(queue.add({ ...offer(42), ...patch })).toBe(false);
    }
    await queue.complete();
    expect(route).not.toHaveBeenCalled();
  });
  it('deduplicates synchronously and never mutates offered holds or outcomes', async () => {
    const row = Object.freeze(offer(42)), route = vi.fn(async () => ({ routed: false }));
    Object.freeze(row.guard);
    const queue = makeQueue({ route });
    expect(queue.add(row)).toBe(true);
    expect(queue.add(row)).toBe(false);
    await queue.complete(); await queue.complete();
    expect(route).toHaveBeenCalledTimes(1);
    expect(row.guard).toEqual({ hold: true, cause: 'head-failed', routeShape: true });
  });
  it('reset clears pass entries and retains a cursor whose missing identity resumes at its sorted successor', async () => {
    const selected = [];
    const queue = makeQueue({ route: async row => { selected.push(row.pr); return { routed: false }; } });
    for (const pr of [5, 1, 3]) queue.add(offer(pr));
    await queue.complete();
    queue.add(offer(99)); queue.reset();
    for (const pr of [8, 2, 6, 4]) queue.add(offer(pr));
    await queue.complete();
    expect(selected).toEqual([1, 3, 5, 6, 8, 2]);
  });
});

// Source is a bundled test input, copied into an injected temp root; no host checkout is read at runtime.
const sources = { 'scripts/merge-ai-prs.mjs': drainSource,
  'scripts/lib/drain-mq-failure-recovery-io.mjs': adapterSource };
function scan(env, check) {
  const root = mkdtempSync(join(tmpdir(), 'mq-route-contract-'));
  try {
    const scope = scanScope(env);
    for (const [file, source] of Object.entries(sources)) {
      if (scope && !scope.has(file)) continue;
      mkdirSync(join(root, file, '..'), { recursive: true });
      writeFileSync(join(root, file), source);
    }
    for (const name of readdirSync(join(root))) {
      expect(name).toBe('scripts');
    }
    for (const file of Object.keys(sources)) {
      if (!scope || scope.has(file)) check(file, readFileSync(join(root, file), 'utf8'));
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
}
describe('production route wiring contract', () => {
  it('reset is first in sweepOnce and completion precedes both pass exits', () => scan(process.env, (file, source) => {
    if (file !== 'scripts/merge-ai-prs.mjs') return;
    expect(source).toMatch(/const sweepOnce = async \(\) => \{\s*mqFailureRoutes\.reset\(\);/);
    expect(source.match(/await mqFailureRoutes\.complete\(\)/g)).toHaveLength(2);
    const body = source.slice(source.indexOf('  function enqueueWithSameHeadGuard('), source.indexOf('  // xym8nt4 — post-approval'));
    expect(body).toContain('routeFirstFailure: true');
    expect(body).toMatch(/authorize: \(\) => refresh\.allow\(\) === true/);
    expect(body.indexOf('mqFailureRoutes.add(')).toBeLessThan(body.indexOf('if (guard.hold) return {'));
    expect(body.slice(body.indexOf('sameHeadAdmission:'))).not.toContain('routeFirstFailure');
    const shortcut = source.slice(source.indexOf('    if (!fast.fallback) {'), source.indexOf("    process.stderr.write('drain-prestage: cache miss"));
    expect(shortcut).toMatch(/await mqFailureRoutes\.complete\(\);[\s\S]*return \{ result/);
    expect(source.lastIndexOf('await mqFailureRoutes.complete()')).toBeLessThan(source.indexOf('const skipReasons = buildSkipReasons('));
  }));
  it("route requests use main's bounded request with no deadline layer", () => scan(process.env, (file, source) => {
    if (file !== 'scripts/lib/drain-mq-failure-recovery-io.mjs') return;
    expect(source).toMatch(/if \(\+\+calls > limit\) throw new Error/);
    expect(source).toContain('timeout: 30000');
    expect(source).toContain('throttle: { maxAttempts: 1 }');
    expect(source).not.toMatch(/\bdeadline\b|\bonExpiry\b/);
  }));
});
