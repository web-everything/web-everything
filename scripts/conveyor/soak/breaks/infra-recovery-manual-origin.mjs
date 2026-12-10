/** Manual recovery runs only under unrestricted settings; refusals retain a bounded budget. */
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { cliRetryInfraBlocked } from '../../../../skills-src/conveyor/build-dispatch-daemon.mjs';
import { withRuntimeAdmissionTick, readRuntimeRecoveryIdentity } from '../../../lib/runtime-admission.mjs';

const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
export async function replay() {
  const root = mkdtempSync(join(tmpdir(), 'soak-manual-origin-'));
  const path = join(root, 'infra.json'), now = Date.parse('2026-12-10T18:00:00Z'), sha = 'a'.repeat(40);
  const entry = { num: 'soak-manual', ref: 'lane/soak-manual', sha, origin: 'manual', groupMembers: [],
    attempt: 1, refusals: 0, cause: 'network', nextRetryAt: new Date(now - 1).toISOString() };
  const violations = [];
  try {
    let settings = { mode: 'lift' }, published = 0;
    const child = join(root, 'child.mjs');
    writeFileSync(child, `import {runInfraBlocked} from ${JSON.stringify(pathToFileURL(join(sourceRoot, 'scripts/conveyor/infra-blocked.mjs')).href)};
      import * as runtime from ${JSON.stringify(pathToFileURL(join(sourceRoot, 'scripts/lib/runtime-admission.mjs')).href)};
      Date.now=()=>${now}; await runInfraBlocked(['retry','--num=soak-manual'], {path:${JSON.stringify(path)},cwd:${JSON.stringify(root)},env:{},now:()=>${now},
        admission:runtime,readSettings:()=>JSON.parse(process.argv[2]),readIdentity:c=>runtime.readRuntimeRecoveryIdentity(c,{root:${JSON.stringify(root)}}),
        fetchStatus:async()=>({reachable:false}),readLocalSlug:()=>null,exec:cmd=>cmd==='git'?${JSON.stringify(sha)}:'{"pr":77}'});`);
    const tick = () => withRuntimeAdmissionTick(() => settings, () => cliRetryInfraBlocked({
      env: { CONVEYOR_INFRA_FILE: path, WE_MANUAL_BUILD: '1' }, home: root, cwd: root, now: () => 0, wallNow: () => now,
      readEntries: () => JSON.parse(readFileSync(path, 'utf8')), readContext: () => null,
      readIdentity: card => readRuntimeRecoveryIdentity(card, { root }),
      exec: () => {
        published++;
        const result = spawnSync(process.execPath, [child, JSON.stringify(settings)], {
          cwd: root, env: { HOME: root, TMPDIR: root, PATH: '/usr/bin:/bin' }, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024,
        });
        if (result.error || result.status !== 0) throw result.error ?? Error(result.stderr);
        return result.stdout;
      },
    }));
    writeFileSync(path, JSON.stringify([entry]));
    const resumed = await tick();
    if (resumed.resumed?.[0]?.pr !== 77 || JSON.parse(readFileSync(path, 'utf8')).length) violations.push('manual-origin record stranded');
    settings = { only: true, ids: [entry.num] }; published = 0;
    writeFileSync(path, JSON.stringify([entry]));
    const held = await tick();
    if (published || held.resumed?.length) violations.push('manual-origin admitted in only');
    if (JSON.parse(readFileSync(path, 'utf8'))[0]?.refusals !== 1) violations.push('manual-origin refusal uncounted');
    settings = { mode: 'lift' }; published = 0;
    const { origin, groupMembers, ...old } = entry;
    const original = JSON.stringify([old]); writeFileSync(path, original);
    await tick();
    if (published || readFileSync(path, 'utf8') !== original) violations.push('unmarked record guessed');
  } finally { rmSync(root, { recursive: true, force: true }); }
  return { violations };
}

export default {
  id: 'infra-recovery-manual-origin', title: 'manual infra recovery requires proven origin and unrestricted settings',
  card: 'INFRA-RECOVERY-MANUAL-ORIGIN.R2',
  fixedBy: { sha: 'HEAD', where: 'manual origin recovery', paths: [
    'scripts/pr-land.mjs', 'scripts/conveyor/infra-blocked.mjs', 'scripts/lib/runtime-admission.mjs',
    'scripts/lib/build-queue.mjs', 'skills-src/conveyor/build-dispatch-daemon.mjs',
  ] },
  fixPresent: { marker: 'infraRecordOrigin' }, run: replay, judge: report => report.violations,
};
