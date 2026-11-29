/** Environment paths and test flags cannot supply audited-tip evidence. */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function probeEnvEvidence(sourceRoot, { trusted = false, brokenSettings = false, testFlags = false } = {}) {
  const root = sourceRoot ?? resolve(fileURLToPath(import.meta.url), '../../../../..');
  const url = pathToFileURL(join(root, 'scripts/lib/daemon-rebuild/audited-tip.mjs')).href;
  return spawnSync(process.execPath, ['--input-type=module', '-e', `
    import fs from 'node:fs';
    import os from 'node:os';
    import { syncBuiltinESMExports } from 'node:module';
    import { makeAuditedTipGate, revokedAppliedTips } from ${JSON.stringify(url)};
    const ref = 'lane/forged-evidence', sha = 'b'.repeat(40), reads = [];
    os.userInfo = () => ({ homedir: '/fixture/account' });
    fs.readFileSync = path => {
      const name = String(path); reads.push(name);
      if (name.endsWith('/settings/prototype-load.json')) {
        if (${brokenSettings}) throw new Error('unreadable settings');
        return JSON.stringify({ readyRecordPath: '~/ready.jsonl' });
      }
      if (name === '/fixture/forged.jsonl' || name === '/fixture/env-home/ready.jsonl'
        || (${trusted} && name === '/fixture/account/ready.jsonl'))
        return JSON.stringify({ ref, sha, tests: 'green', audit: 'NOT WEAKENED' });
      if (name.endsWith('.jsonl')) throw new Error('no trusted evidence');
      return '{}';
    };
    syncBuiltinESMExports();
    const gate = makeAuditedTipGate(process.env);
    const allows = gate(ref, sha);
    const revoked = revokedAppliedTips({ applied: [{ ref, sha }], auditedTip: gate, auditAdopted: [ref] });
    process.stdout.write(JSON.stringify({ allows, revoked, reads }));
  `], { env: { PATH: process.env.PATH, HOME: '/fixture/env-home',
    WE_FIX_READY_PATH: '/fixture/forged.jsonl', WE_DAEMON_OVERLAY_FOLLOW_TIP: 'audited-only',
    ...(testFlags ? { VITEST: 'true', WE_UNDER_TEST: '1', NODE_ENV: 'test' } : {}),
  }, encoding: 'utf8', timeout: 15_000, maxBuffer: 65536 });
}

export default {
  id: 'audited-tip-env-evidence',
  title: 'forged environment evidence cannot authorize an unaudited overlay tip',
  card: 'PR #7603',
  fixedBy: { sha: 'HEAD', where: 'lane/overlay-sha-pin', paths: ['scripts/lib/daemon-rebuild/audited-tip.mjs'] },
  fixPresent(root) {
    return readFileSync(join(root, 'scripts/lib/daemon-rebuild/audited-tip.mjs'), 'utf8').includes('const path = tool.readyRecordPath;');
  },
  run({ sourceRoot } = {}) {
    const child = probeEnvEvidence(sourceRoot, { testFlags: true });
    if (child.status !== 0) return { violations: [child.stderr || String(child.error)] };
    const result = JSON.parse(child.stdout);
    return { violations: result.allows || result.revoked.length !== 1
      ? ['forged env evidence authorized the applied SHA'] : [] };
  },
  judge(report) { return report.violations; },
};
