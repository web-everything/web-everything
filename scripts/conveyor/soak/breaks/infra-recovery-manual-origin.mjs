/** Manual-origin recovery: both gates, pinned resume and counted refusals, with fixture IO only. */
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cliRetryInfraBlocked } from '../../../../skills-src/conveyor/build-dispatch-daemon.mjs';
import { withRuntimeAdmissionTick, readRuntimeRecoveryIdentity } from '../../../lib/runtime-admission.mjs';
import { readInfraStore } from '../../infra-blocked.mjs';

export async function replay() {
  const root = mkdtempSync(join(tmpdir(), 'soak-manual-origin-')), file = join(root, 'infra.json');
  const sha = 'a'.repeat(40), violations = [], calls = [], trace = join(root, 'argv.json');
  const entry = { num: 'manual-lane', ref: 'lane/manual-lane', sha, origin: 'manual', groupMembers: [],
    cause: 'network', attempt: 1, refusals: 0, nextRetryAt: '2020-01-01T00:00:00Z' };
  const moduleUrl = relative => pathToFileURL(resolve(dirname(fileURLToPath(import.meta.url)), relative)).href;
  const childCode = `import {runInfraBlocked} from ${JSON.stringify(moduleUrl('../../infra-blocked.mjs'))};
    import * as runtime from ${JSON.stringify(moduleUrl('../../../lib/runtime-admission.mjs'))};
    import {writeFileSync} from 'node:fs';
    await runInfraBlocked(['retry'], {admission: runtime, readSettings:()=>({mode:'lift'}),
      readIdentity:card=>runtime.readRuntimeRecoveryIdentity(card,{root:process.env.HOME}), readContext:()=>null,
      fetchStatus:async()=>({reachable:true,indicator:'none'}), readLocalSlug:()=>null,
      exec:(cmd,args)=>{if(cmd==='git') return ${JSON.stringify(sha)};
        writeFileSync(${JSON.stringify(trace)}, JSON.stringify(args)); return '{"pr":77}';}});`;
  const env = { PATH: process.env.PATH, HOME: root, TMPDIR: root, CONVEYOR_INFRA_FILE: file, WE_MANUAL_BUILD: '1',
    WE_COORDINATION_ROOT: join(root, 'coord'), WE_GH_THROTTLE_LOCK_ROOT: join(root, 'throttle'), WE_POLICY_CASCADE_LOG: '0' };
  const run = settings => withRuntimeAdmissionTick(() => settings, () => cliRetryInfraBlocked({
    env, home: root, now: () => 0, readEntries: () => readInfraStore(file),
    readIdentity: card => readRuntimeRecoveryIdentity(card, { root }), readContext: () => null,
    exec: (_cmd, _args, options) => {
      calls.push(options.env);
      const child = spawnSync(process.execPath, ['--input-type=module', '-e', childCode], {
        cwd: root, env: { ...env, ...options.env }, encoding: 'utf8', timeout: 15_000, maxBuffer: 1024 * 1024,
      });
      if (child.status !== 0) throw new Error(`fixture recovery child: ${child.stderr}`);
      return child.stdout;
    },
  }));
  try {
    writeFileSync(file, JSON.stringify([entry]));
    const lifted = await run({ mode: 'lift' });
    if (lifted.resumed?.[0]?.pr !== 77 || readInfraStore(file).length) violations.push('manual-origin record stranded');
    let args = [];
    try { args = JSON.parse(readFileSync(trace, 'utf8')); } catch { violations.push('manual-origin pinned resume missing'); }
    if (!args.includes('--sha=' + sha) || !args.includes('--no-require-verified')) violations.push('manual-origin resume lost sha pin');
    if (calls.some(childEnv => Object.hasOwn(childEnv, 'WE_MANUAL_BUILD'))) violations.push('daemon retained manual build flag');
    writeFileSync(file, JSON.stringify([entry])); const count = calls.length;
    const held = await run({ only: true, ids: [entry.num] });
    if (calls.length !== count || held.resumed?.length) violations.push('manual-origin admitted in only');
    if (readInfraStore(file)[0]?.refusals !== 1) violations.push('manual-origin refusal uncounted');
    const unmarked = { ...entry }; delete unmarked.origin; delete unmarked.groupMembers;
    const before = JSON.stringify([unmarked]); writeFileSync(file, before);
    const unknown = await run({ mode: 'lift' });
    if (unknown.resumed?.length || readFileSync(file, 'utf8') !== before) violations.push('unmarked record guessed');
    return { violations };
  } finally { rmSync(root, { recursive: true, force: true }); }
}

export default {
  id: 'infra-recovery-manual-origin', title: 'manual-origin infra recovery requires unrestricted settings and counts refusals',
  card: 'INFRA-RECOVERY-MANUAL-ORIGIN.R3', fixedBy: { sha: 'HEAD', where: 'manual origin R3', paths: [
    'scripts/pr-land.mjs', 'scripts/conveyor/infra-blocked.mjs', 'scripts/lib/runtime-admission.mjs',
    'scripts/lib/build-queue.mjs', 'skills-src/conveyor/build-dispatch-daemon.mjs',
  ] }, fixPresent: { marker: 'infraRecordOrigin' }, run: replay, judge: report => report.violations,
};
