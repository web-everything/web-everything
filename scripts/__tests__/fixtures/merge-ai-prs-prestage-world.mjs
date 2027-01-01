import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { daemonAppEnv } from './daemon-app-env.mjs';
import { expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const sha = 'a'.repeat(40);
import { fakeGh, fakeGit } from './merge-ai-prs-fake-ports.mjs';

export function createPrestageWorld(runCommand) {
  return async function world(fn, { slug = 'fixture/prestage', overlapYield = false, tempRoot = tmpdir() } = {}) {
    const root = mkdtempSync(join(tempRoot, 'prestage-cli-'));
    const dir = join(root, 'local');
    try {
      mkdirSync(dir);
      // These local-repo tests do not use siblings. Existing non-repository paths
      // keep startup fail-closed without cloning or probing a shared temp parent.
      for (const name of ['frontierui', 'plateau-app']) mkdirSync(join(root, name));
      const bin = join(dir, 'bin'); mkdirSync(bin);
      mkdirSync(join(dir, 'backlog'));
      for (const [name, body] of [['gh', fakeGh], ['git', fakeGit]]) writeFileSync(join(bin, name), body, { mode: 0o755 });
      const fixture = join(dir, 'pr.json'), log = join(dir, 'calls.jsonl'), settings = join(dir, 'settings.json'), coord = join(dir, 'coord'), ledger = join(dir, 'ledger');
      writeFileSync(settings, JSON.stringify({ mergeDelivery: { strategy: 'github-merge-queue' } }));
      const preferences = join(dir,'preferences.json');
      writeFileSync(preferences,'{}');
      mkdirSync(join(dir, 'scripts'));
      writeFileSync(join(dir, 'scripts', 'drain-overlap-yield-config.json'), JSON.stringify({ enabled:true, windowMinutes:45 }));
      const pr = { number: 42, id: 'PR_NODE', title: 'Update readme', body: 'Update the readme.', state: 'OPEN', isDraft: false,
        headRefOid: sha, headRefName: 'lane/readme', baseRefName: 'main', baseRefOid: 'b'.repeat(40), mergeable: 'MERGEABLE', mergeStateStatus: 'BLOCKED',
        labels: [{name:'review:accepted'},{name:'ready-to-merge'}], files: [{path:'README.md',changeType:'MODIFIED'}],
        commits: [{oid:sha,messageHeadline:'Update readme',authors:[{name:'Claude',email:'noreply@anthropic.com'}]}],
        statusCheckRollup: [{name:'test',status:'IN_PROGRESS',conclusion:null,head_sha:sha}],
        comments: [{author:{login:'chalbert', ...gqlAccount('chalbert')},body:'<!-- reviewed-sha: '+sha+' -->',createdAt:new Date().toISOString()}], reviews: [] };
      const run = async (green = false, { rebaseDrop = false, numbering = false, thisRepo = true, redMainFreeze = false, args = [], shadowMode = 'off', defaultBranch = 'main', failDefaultBranch = false, mainOnlyEnv, ghRepo } = {}) => {
        writeFileSync(fixture, JSON.stringify(pr)); writeFileSync(log, '');
        const r = await runCommand([ ...(thisRepo ? ['--this-repo'] : []),'--label=ready-to-merge',...(!overlapYield ? ['--only=42'] : []), '--json', ...args,
          '--no-drain-lease',...(!redMainFreeze ? ['--no-red-main-freeze'] : []),...(!rebaseDrop ? ['--no-rebase-drop'] : []),'--no-heal-collision',...(overlapYield ? ['--overlap-yield','--overlap-yield-window=45'] : ['--no-overlap-yield']),
          ...(green ? ['--from-green-event'] : [])], { cwd:dir,encoding:'utf8',timeout:120_000, // a loaded host can push one real drain run past 30s
          // Settings that reach only the env `main` is given, not the process environment.
          ...(mainOnlyEnv ? { mainOnly: mainOnlyEnv } : {}),
          env: { ...process.env, ...daemonAppEnv(dir), ...(ghRepo ? { GH_REPO:ghRepo } : {}), PATH:bin+':'+process.env.PATH, PRESTAGE_PR:fixture,PRESTAGE_LOG:log, PRESTAGE_REPO:slug,
            ...(overlapYield ? { WE_PLATFORM_PREFERENCES_FILE:preferences } : {}),
            PRESTAGE_DEFAULT_BRANCH:defaultBranch, PRESTAGE_FAIL_BRANCH:failDefaultBranch ? '1' : '0',
            ...(failDefaultBranch ? { WE_GH_THROTTLE_RETRY_MAX_ATTEMPTS:'1' } : {}),
            WE_COORDINATION_ROOT:coord, WE_ASYNC_DRAIN:shadowMode, LANE_POOL_ROOT:dir, WE_MERGE_DELIVERY_SETTINGS_FILE:settings,
            WE_DRAIN_WAIT_FOR_RED_TEAM_BEFORE_ENQUEUE:'off',WE_MQ_NUMBER_CARDS_BEFORE_ENQUEUE:numbering ? 'on' : 'off',
            WE_DRAIN_WORKFLOW_EDIT_HUMAN:'off',WE_REVIEW_LEDGER_MODE:'off',WE_DRAIN_UNKNOWN_MERGEABLE_RETRIES:'0',
            WE_VERDICT_LEDGER_DIR:ledger, WE_VERDICT_LEDGER_STORE:'home' } });
        expect(r.status, r.stderr + r.stdout).toBe(0);
        return { report:JSON.parse(r.stdout), stdout:r.stdout, calls:readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse), stderr:r.stderr };
      };
      await fn({pr,run,coord,ledger,slug,dir});
    } finally { rmSync(root,{recursive:true,force:true}); }
  };
}
