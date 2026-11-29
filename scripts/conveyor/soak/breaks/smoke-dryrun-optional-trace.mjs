/** The current dry-run harness must also run on candidates that predate diagnostics. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { probeDryRun } from './smoke-dryrun-resumes-real-session.mjs';

export const diagnosticVariants = {
  'missing trace module': { 'scripts/lib/rebuild-smoke-trace.mjs': new Error('module not found') },
  'old throttle exports': { 'scripts/lib/gh-throttle.mjs': {} },
  'missing diagnostic modules': { 'scripts/lib/rebuild-smoke-trace.mjs': new Error('module not found'),
    'scripts/lib/gh-throttle.mjs': new Error('module not found') },
  'trace initialization failure': { 'scripts/lib/rebuild-smoke-trace.mjs': { traceFromEnv() { throw new Error('trace init failed'); } } },
};

export default {
  id: 'smoke-dryrun-optional-trace',
  title: 'dispatch smoke runs every row on candidates without optional trace support',
  card: '7644',
  fixedBy: { sha: 'pending', where: 'lane/smoke-dryrun-duration-trace', paths: ['scripts/lib/daemon-live-smoke.mjs'] },
  fixPresent(root) {
    return readFileSync(join(root, 'scripts/lib/daemon-live-smoke.mjs'), 'utf8').includes('Optional diagnostics may be absent in older candidates');
  },
  async run() {
    const violations = [];
    const baseline = await probeDryRun(undefined, '');
    const shape = rows => rows.map(({ ms, ...row }) => row);
    for (const [name, modules] of Object.entries(diagnosticVariants)) {
      try {
        const actual = await probeDryRun(undefined, '', modules);
        if (JSON.stringify(shape(actual.rows)) !== JSON.stringify(shape(baseline.rows))) violations.push(`${name}: smoke rows changed`);
        if (actual.resumeAttempts.length) violations.push(`${name}: resumed a real session`);
      } catch (error) { violations.push(`${name}: ${error.message}`); }
    }
    return { violations };
  },
  judge: report => report.violations,
};
