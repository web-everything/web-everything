// The real command lines that pay an owed repair hand-back: a HOME of their own and a made-up gh; nothing asks GitHub.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultPendingRearm } from '../fix-run.mjs';

const script = path => fileURLToPath(new URL(path, import.meta.url));
const SHA = 'b'.repeat(40);
const slug = 'web-everything/web-everything';
const FAKE_GH = `#!${process.execPath}
const args = process.argv.slice(2);
const fields = args[args.indexOf('--json') + 1] ?? '';
if (args[0] === 'pr' && args[1] === 'view') {
  process.stdout.write(JSON.stringify({ headRefOid: '${SHA}', headRefName: 'lane/7-x', state: 'OPEN', isDraft: false,
    mergeable: 'MERGEABLE', statusCheckRollup: [], reviewDecision: '', labels: [], asked: fields }));
} else if (args[0] === 'api' && args[1] === 'graphql') {
  process.stdout.write(JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: 0 } } } } }));
} else if (args[0] !== 'api' || !args.includes('GET')) process.exit(1);
`;

describe('paying an owed hand-back from the command line', () => {
  let home, env, record;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'pay-cli-'));
    const bin = join(home, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'gh'), FAKE_GH);
    chmodSync(join(bin, 'gh'), 0o755);
    env = { HOME: home, PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`,
      WE_COORDINATION_ROOT: join(home, 'coordination'), WE_GH_THROTTLE_LOCK_ROOT: join(home, 'throttle'), WE_GH_THROTTLE_COST_HEADERS: '0' };
    record = join(home, '.claude', 'conveyor', 'fix-run-pending', 'we-7.json');
  });
  afterEach(() => rmSync(home, { recursive: true, force: true }));
  const owe = () => defaultPendingRearm(dirname(record)).write('we', '7', SHA, Date.now(), 'push',
    { previous: 'a'.repeat(40), review: null, repairKind: null, merge: false, sendBack: false, rearmed: true });
  const start = (file, args) => spawnSync(process.execPath, [script(file), ...args], { env, encoding: 'utf8', timeout: 90_000 });
  const answer = out => JSON.parse(out.stdout.trim().split('\n').at(-1));
  const payDebt = () => start('../fix-run.mjs', ['--pay-debt', '--pr=7', `--repo=${slug}`, '--who=fixture-fixer']);

  it('finds a record kept under the short key when asked by slug', () => {
    owe();
    const out = payDebt();
    expect([out.status, answer(out)]).toEqual([0, { paid: true, newJob: false }]);
    expect(existsSync(record)).toBe(false);
  }, 120_000);

  it('says nothing was paid when nothing is owed', () => {
    const out = payDebt();
    expect([out.status, answer(out)]).toEqual([0, { paid: null, newJob: false }]);
  }, 120_000);

  it('is asked for by fix-begin', () => {
    owe();
    const out = start('../../conveyor/fix-procedure.mjs', ['fix-begin', '7', `--repo=${slug}`, '--who=fixture-fixer']);
    expect([out.status, answer(out)]).toMatchObject([3, { ok: false, reason: 'earlier-repair-paid' }]);
    expect(existsSync(record)).toBe(false);
  }, 120_000);
});
