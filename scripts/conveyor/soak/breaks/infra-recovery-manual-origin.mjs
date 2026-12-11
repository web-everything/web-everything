/** Manual origin is an explicit proof, confined to unrestricted infra recovery. */
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cliRetryInfraBlocked } from '../../../../skills-src/conveyor/build-dispatch-daemon.mjs';
import * as infra from '../../infra-blocked.mjs';
import * as runtime from '../../../lib/runtime-admission.mjs';

export async function replay() {
  const root = mkdtempSync(join(tmpdir(), 'soak-manual-origin-')), path = join(root, 'infra.json');
  const now = Date.parse('2026-12-10T20:00:00Z'), sha = 'a'.repeat(40);
  const entry = { num: 'soak-manual', ref: 'lane/soak-manual', sha, origin: 'manual', groupMembers: [],
    attempt: 1, refusals: 0, nextRetryAt: new Date(now - 1).toISOString() };
  const violations = [];
  try {
    for (const scenario of ['lift', 'only', 'unmarked']) {
      const row = { ...entry };
      if (scenario === 'unmarked') { delete row.origin; delete row.groupMembers; }
      const before = JSON.stringify([row]); writeFileSync(path, before);
      const settings = scenario === 'only' ? { only: true, ids: [row.num] } : { mode: 'lift' };
      const readIdentity = card => runtime.readRuntimeRecoveryIdentity(card, { root });
      let published = 0, child, childReport;
      const report = await runtime.withRuntimeAdmissionTick(() => settings, () => cliRetryInfraBlocked({
        env: { CONVEYOR_INFRA_FILE: path }, home: root, now: () => 0, readIdentity,
        markRefused: (num, reason, options) => infra.markManualRefusalUnderLock(num, reason, { ...options, path, now }),
        exec: () => {
          child = infra.runInfraBlocked(['retry', '--max-auto-rearms=0'], {
            path, cwd: root, now: () => now, admission: runtime, readIdentity, readSettings: () => settings,
            fetchStatus: async () => ({ reachable: true, indicator: 'none' }), readLocalSlug: () => null,
            exec: command => { if (command === 'node') published++; return command === 'git' ? sha : '{"pr":77}'; },
            writeReport: text => { childReport = JSON.parse(text); },
          });
          return '{}';
        },
      }));
      if (child) await child;
      if (scenario === 'lift' && (!childReport?.resumed?.length || !published || JSON.parse(readFileSync(path, 'utf8')).length)) violations.push('manual-origin record stranded');
      if (scenario === 'only') {
        if (published || report.resumed.length) violations.push('manual-origin admitted in only');
        if (JSON.parse(readFileSync(path, 'utf8'))[0]?.refusals !== 1) violations.push('manual-origin refusal uncounted');
      }
      if (scenario === 'unmarked' && (published || readFileSync(path, 'utf8') !== before)) violations.push('unmarked record guessed');
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
  return { violations };
}
export default {
  id: 'infra-recovery-manual-origin', title: 'manual origin recovers only under unrestricted settings',
  card: 'INFRA-RECOVERY-MANUAL-ORIGIN.R4',
  fixedBy: { sha: 'HEAD', where: 'manual-origin recovery gates', paths: [
    'scripts/pr-land.mjs', 'scripts/conveyor/infra-blocked.mjs', 'scripts/lib/runtime-admission.mjs',
    'scripts/lib/build-queue.mjs', 'skills-src/conveyor/build-dispatch-daemon.mjs',
  ] },
  fixPresent: { marker: 'infraRecordOrigin' }, run: replay, judge: report => report.violations,
};
