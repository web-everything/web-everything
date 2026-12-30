// @vitest-environment node
import { describe, expect, it } from 'vitest';
import yaml from 'js-yaml';
import workflowText from '../../../.github/workflows/ci.yml?raw';

const { jobs } = yaml.load(workflowText);
const fuiJobs = ['standards', 'test-shard', 'integration-part', 'smoke', 'spec-tests'];
const lightGuard = "needs.changes.outputs.light != 'true'";
const smokeGuard = "needs.changes.outputs.light != 'true' || needs.changes.outputs.tier == 'spec' || needs.changes.outputs.tier == 'standards'";
const integrationGuard = "steps.gate.outputs.run == 'true'";
const paths = (value) => String(value ?? '').split('\n').map((line) => line.trim()).filter(Boolean);

function step(name, predicate) {
  const matches = jobs[name].steps.filter(predicate);
  expect(matches, `${name}: exactly one matching step`).toHaveLength(1);
  return matches[0];
}

describe('ci.yml caches beyond the npm download cache', () => {
  it('never publishes private FUI code or Vite transforms to fork-readable caches', () => {
    for (const [name, job] of Object.entries(jobs)) {
      for (const cache of (job.steps ?? []).filter((s) => s.uses?.startsWith('actions/cache'))) {
        for (const path of paths(cache.with?.path)) {
          expect(path, `${name}: private source, dependencies and transforms must stay on the runner`)
            .not.toMatch(/frontierui|(?:^|\/)\.vite(?:\/|$)/);
        }
      }
    }
  });

  describe.each(fuiJobs)('%s private FUI tools', (name) => {
    it('installs and builds from the authenticated checkout on every eligible run', () => {
      const checkout = step(name, (s) => s.name === 'Checkout FUI (sibling)');
      const build = step(name, (s) => s.name === 'Install + build FUI tools');
      const install = step(name, (s) => s.name === 'Install');
      expect(checkout.with.repository).toBe('frontier-ui/frontierui');
      expect(checkout.with.token).toBe('${{ secrets.FUI_READ_TOKEN }}');
      expect(checkout.with['persist-credentials']).toBe(false);
      expect(jobs[name].steps.indexOf(build)).toBeGreaterThan(jobs[name].steps.indexOf(checkout));
      expect(jobs[name].steps.indexOf(build)).toBeLessThan(jobs[name].steps.indexOf(install));
      expect(build['working-directory']).toBe('frontierui');
      expect(build.run.trim()).toBe('npm ci\nnpm run build:tools');
      const guard = ['standards', 'spec-tests'].includes(name) ? undefined
        : name === 'integration-part' ? integrationGuard : name === 'smoke' ? smokeGuard : lightGuard;
      expect(build.if?.replace(/^\$\{\{\s*|\s*\}\}$/g, '').trim()).toBe(guard);
      expect(build.if).toBe(checkout.if);
    });

    it('retains the npm download cache without caching the private checkout or build output', () => {
      const setup = step(name, (s) => s.uses === 'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020');
      expect(setup.with['node-version']).toBe(22);
      expect(setup.with.cache).toBe('npm');
      expect(paths(setup.with['cache-dependency-path'])).toEqual([
        'web-everything/package-lock.json', 'frontierui/package-lock.json',
      ]);
    });
  });

  it.each(fuiJobs)('%s still runs the WE npm ci install regardless of cache hits', (name) => {
    const install = step(name, (s) => s.name === 'Install');
    expect(install['working-directory']).toBe('web-everything');
    expect(install.run.trim()).toBe('npm ci');
    const guard = ['standards', 'spec-tests'].includes(name) ? undefined
      : name === 'integration-part' ? integrationGuard : name === 'smoke' ? smokeGuard : lightGuard;
    expect(install.if?.replace(/^\$\{\{\s*|\s*\}\}$/g, '').trim()).toBe(guard);
  });

  it('fails closed on missing or unreviewed cache paths, including broad parent directories and globs', () => {
    for (const [name, job] of Object.entries(jobs)) {
      for (const cache of (job.steps ?? []).filter((s) => s.uses?.startsWith('actions/cache'))) {
        const cachedPaths = paths(cache.with?.path);
        expect(cachedPaths.length, `${name}: cache paths must be explicit`).toBeGreaterThan(0);
        for (const path of cachedPaths) {
          // The browser bundle is the only reviewed public payload. An allowlist also rejects
          // renamed private directories, workspace parents, expressions and wildcard paths.
          expect(path, `${name}: unreviewed cache payload`).toBe('~/.cache/ms-playwright');
        }
      }
    }
  });

  it('smoke no longer caches Playwright browsers: the pinned container ships them', () => {
    const steps = jobs.smoke.steps;
    expect(steps.filter((s) => s.name === 'Cache Playwright browsers')).toHaveLength(0);
    expect(steps.filter((s) => s.name === 'Install Playwright chromium')).toHaveLength(0);
    expect(jobs.smoke.container.image).toMatch(/^mcr\.microsoft\.com\/playwright:v\d+\.\d+\.\d+-jammy@sha256:[0-9a-f]{64}$/);
  });

  it('never suppresses cache failures with continue-on-error', () => {
    for (const [name, job] of Object.entries(jobs)) {
      for (const cache of (job.steps ?? []).filter((s) => s.uses?.startsWith('actions/cache'))) {
        expect(cache, `${name}: cache failures must remain visible`).not.toHaveProperty('continue-on-error');
      }
    }
  });
});
