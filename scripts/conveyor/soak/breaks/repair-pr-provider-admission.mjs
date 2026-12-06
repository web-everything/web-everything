/** PR #7747: CI-heal admission must precede probation, mechanical and policy fallback selection. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export default {
  id: 'repair-pr-provider-admission',
  title: 'closed and fixture repair PRs cannot launch through alternate dispatch providers',
  card: 'PR #7747',
  fixedBy: { sha: 'PR-7747-repair', where: 'lane/fixture-pr-reaches-live-dispatch-1', paths: ['scripts/operations/dispatch-lane-io.mjs'] },
  fixPresent(root) {
    return readFileSync(join(root, 'scripts/operations/dispatch-lane-io.mjs'), 'utf8').includes('assertRepairPrAdmission(payload');
  },
  async run() {
    const root = process.env.SOAK_TREE_ROOT || fileURLToPath(new URL('../../../../', import.meta.url));
    const io = await import(pathToFileURL(join(root, 'scripts/operations/dispatch-lane-io.mjs')).href);
    const { DISPATCH_EFFECT } = await import(pathToFileURL(join(root, 'scripts/operations/dispatch-lane.mjs')).href);
    const dir = mkdtempSync(join(tmpdir(), 'soak-repair-admission-'));
    const violations = [];
    try {
      for (const route of ['claude', 'probation', 'mechanical', 'codex-fallback']) {
        for (const state of ['closed', 'fixture', 'open']) {
          let starts = 0, reads = 0, released = 0, selected;
          const start = provider => { starts++; selected = provider; return 'pid:42'; };
          const sinks = io.createDispatchSinks({
            root: dir, repo: 'we', spawnEnv: {},
            readLivePr: () => { reads++; return state === 'closed' ? { open: false, refusal: 'pr-not-open' } : { open: true }; },
            resolveSmoke: () => ({ allowSentinel: false }),
            mintSessionId: () => 'fixture', sessionCwdFor: () => dir, ensureSessionCwd: cwd => cwd,
            reserveLane: () => ({ reserved: true, lane: 2 }), releaseLane: () => { released++; },
            resolveSettingsEnv: () => null, resolveLaneGrant: () => ({}), grantLanePermission: () => {},
            resolveWorktreeIsolation: () => ({}), ensureWorktreeIsolation: () => {},
            provider: request => io.routeDispatchProvider(request, {
              agent: () => start('claude'), probation: () => start('probation'),
              probationLaunch: 'on', scriptExists: () => true,
              modes: { 'ci-heal': route === 'mechanical' ? 'mechanical' : 'agent' },
              registry: { 'ci-heal': { provider: () => start('mechanical'), runScript: 'fixture.mjs' } },
              providerAvailable: provider => route !== 'codex-fallback' || provider !== 'codex',
              resolveCodexRoute: () => ({ model: 'gpt-5.3-codex', effort: 'high', retry: [] }),
            }),
          });
          let refusal;
          try {
            await sinks[DISPATCH_EFFECT]({
              prompt: 'Repair CI', launchKind: 'ci-heal', pr: state === 'fixture' ? 999998 : 42,
              sessionSlug: 'ci-heal-42',
              ...(route === 'probation' ? { probationWorker: { id: 'fixture', taskType: 'ci-heal', provider: 'codex', model: 'gpt-5.3-codex' } } : {}),
              ...(route === 'codex-fallback' ? { routing: { policyRoute: { provider: 'codex', model: 'gpt-5.3-codex', effort: 'high', fallback: [{ provider: 'claude', model: 'claude-sonnet-5-5', effort: 'high' }] } } } : {}),
            });
          } catch (error) { refusal = error; }
          if (state === 'open') {
            if (refusal || starts !== 1 || reads !== 1 || released !== 0
              || selected !== (route === 'codex-fallback' ? 'claude' : route)) {
              violations.push(`${route}: open PR did not launch the intended provider exactly once with one read`);
            }
          } else if (starts !== 0 || !refusal?.notApplied || refusal.code !== 'WORKER_LAUNCH_REFUSED'
            || refusal.refusal !== (state === 'fixture' ? 'smoke-sentinel' : 'pr-not-open') || released !== 1
            || reads !== (state === 'fixture' ? 0 : 1)) {
            violations.push(`${route}: ${state} PR crossed admission (starts=${starts}, reads=${reads}, released=${released})`);
          }
        }
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
    return { violations };
  },
  judge: report => report.violations,
};
