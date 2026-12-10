/** Manual recovery proves its lane identity and remains held/countable in only mode. */
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { cliRetryInfraBlocked } from '../../../../skills-src/conveyor/build-dispatch-daemon.mjs';
import { runInfraBlocked, markManualRefusalUnderLock } from '../../infra-blocked.mjs';
import { assertRuntimeAdmitted, withRuntimeAdmission, withRuntimeAdmissionTick, readRuntimeRecoveryIdentity } from '../../../lib/runtime-admission.mjs';

/** A real retry child with only Git and pr-land effects replaced; never inherits host state. */
export function retryChild({ root, path, now, settings, sha, trace }) {
  const base = pathToFileURL(import.meta.filename);
  const source = `import {runInfraBlocked} from ${JSON.stringify(new URL('../../infra-blocked.mjs', base).href)};
    import {assertRuntimeAdmitted,withRuntimeAdmission,readRuntimeRecoveryIdentity} from ${JSON.stringify(new URL('../../../lib/runtime-admission.mjs', base).href)};
    import {appendFileSync} from 'node:fs'; const o=JSON.parse(process.argv[1]); Date.now=()=>o.now;
    await runInfraBlocked(['retry'], {path:o.path,cwd:o.root,now:()=>o.now,admission:{assertRuntimeAdmitted,withRuntimeAdmission},
      readContext:()=>null,readIdentity:c=>readRuntimeRecoveryIdentity(c,{root:o.root}),readSettings:()=>o.settings,
      readLocalSlug:()=> 'fixture/repo',fetchStatus:async()=>({reachable:true,indicator:'none'}),
      exec:(cmd,args,opts)=>{if(o.trace) appendFileSync(o.trace,JSON.stringify({cmd,args,cwd:opts.cwd})+'\\n');return cmd==='git'?o.sha:'{"pr":77}';}});`;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', source, JSON.stringify({ root, path, now, settings, sha, trace })], {
    cwd: root, env: { HOME: root, TMPDIR: root, PATH: process.env.PATH, WE_POLICY_CASCADE_LOG: '0' },
    encoding: 'utf8', timeout: 15_000, maxBuffer: 1024 * 1024,
  });
  if (child.error || child.status !== 0) throw new Error(`retry child failed: ${child.error?.message || child.stderr}`);
  return child.stdout;
}

export async function replay() {
  const root = mkdtempSync(join(tmpdir(), 'soak-manual-origin-')), path = join(root, 'infra.json');
  const now = Date.parse('2026-12-10T16:00:00Z'), sha = 'a'.repeat(40), violations = [];
  const entry = { num: 'manual-soak', ref: 'lane/manual-soak', sha, origin: 'manual', groupMembers: [],
    cause: 'network', attempt: 1, refusals: 0, nextRetryAt: new Date(now).toISOString() };
  const readIdentity = card => readRuntimeRecoveryIdentity(card, { root });
  try {
    for (const mode of ['lift', 'only', 'unmarked']) {
      const stored = mode === 'unmarked' ? { ...entry, origin: undefined, groupMembers: undefined } : entry;
      const before = JSON.stringify([stored]); writeFileSync(path, before);
      const settings = mode === 'only' ? { only: true, ids: [] } : { mode: 'lift' };
      let child;
      await runInfraBlocked(['retry'], { path, cwd: root, now: () => now, admission: { assertRuntimeAdmitted, withRuntimeAdmission }, readIdentity,
        readSettings: () => settings, readContext: () => null, readLocalSlug: () => 'fixture/repo', fetchStatus: async () => ({ reachable: true, indicator: 'none' }),
        exec: cmd => cmd === 'git' ? sha : '{"pr":77}', writeReport: text => { child = JSON.parse(text); } });
      const childRows = readFileSync(path, 'utf8'); writeFileSync(path, before);
      let published = false;
      const parent = await withRuntimeAdmissionTick(() => settings, () => cliRetryInfraBlocked({
        env: { CONVEYOR_INFRA_FILE: path }, home: root, cwd: root, now: () => 0,
        readEntries: () => [stored], readContext: () => null, readIdentity,
        markRefused: (num, reason, opts) => markManualRefusalUnderLock(num, reason, { ...opts, path, now }),
        exec: () => { published = true; return retryChild({ root, path, now, settings, sha }); },
      }));
      if (mode === 'lift' && (!parent.resumed?.length || !child.resumed?.length)) violations.push('manual-origin record stranded');
      if (mode === 'only') {
        if (published || child.resumed.length) violations.push('manual-origin admitted in only');
        if (JSON.parse(readFileSync(path, 'utf8'))[0]?.refusals !== 1 || JSON.parse(childRows)[0]?.refusals !== 1)
          violations.push('manual-origin refusal uncounted');
      }
      if (mode === 'unmarked' && (published || child.resumed.length || childRows !== before || readFileSync(path, 'utf8') !== before))
        violations.push('unmarked record guessed');
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
  return { violations };
}

export default {
  id: 'infra-recovery-manual-origin', title: 'manual infra recovery is lane-bound, unrestricted and refusal-capped',
  card: 'INFRA-RECOVERY-MANUAL-ORIGIN',
  fixedBy: { sha: 'HEAD', where: 'manual origin recovery', paths: [
    'scripts/pr-land.mjs', 'scripts/conveyor/infra-blocked.mjs', 'scripts/lib/runtime-admission.mjs',
    'scripts/lib/build-queue.mjs', 'skills-src/conveyor/build-dispatch-daemon.mjs',
  ] },
  fixPresent: { marker: 'infraRecordOrigin' }, run: replay, judge: report => report.violations,
};
