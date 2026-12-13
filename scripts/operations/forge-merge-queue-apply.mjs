/** Dry run by default. Apply requires an explicit profile, admin App token and an operator ruleset freeze.
 * The local lock serializes this CLI only: UI/admin edits between the final GET and PUT remain undetectable.
 * Rollback restores the committed grouping keys, preserving other live fields and reporting divergence.
 */
import { readFileSync, statSync, mkdirSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSyncThrottled } from '../lib/gh-throttle.mjs';
import { requireCapability } from '../lib/forge-adapter/capabilities.mjs';
import { githubCapabilities } from '../lib/forge-adapter/github/capabilities.mjs';
import { createGithubMergeQueueAdapter } from '../lib/forge-adapter/github/merge-queue.mjs';
import { createMergeQueuePort, canonicalJson, rulesetHash, rulesetDiff, validateTarget, refuse } from '../lib/forge-adapter/merge-queue.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export async function main({ argv = process.argv.slice(2), env = process.env,
  run = (args, opts) => execFileSyncThrottled('gh', args, opts), root = ROOT, tmpRoot = tmpdir(),
  stdout = text => process.stdout.write(`${text}\n`), capabilities = githubCapabilities } = {}) {
  let lock, success;
  try {
    if (argv.some(a => a !== '--apply' && !/^--profile=(baseline|trial)$/.test(a))
      || new Set(argv).size !== argv.length || argv.filter(a => a.startsWith('--profile=')).length > 1) refuse('invalid arguments');
    const apply = argv.includes('--apply'), explicit = argv.find(a => a.startsWith('--profile='))?.slice(10);
    if (apply && !explicit) refuse('--apply requires --profile=baseline|trial');
    if (apply && (typeof env.FORGE_RULESET_ADMIN_TOKEN !== 'string' || !env.FORGE_RULESET_ADMIN_TOKEN.trim())) refuse('FORGE_RULESET_ADMIN_TOKEN required');
    const guard = () => { const c = requireCapability(capabilities(), 'forge.merge-queue'); if (!c.ok) refuse('forge.merge-queue capability unsupported'); return c; };
    const capability = guard();
    const read = () => {
      try {
        const load = suffix => {
          const path = join(root, `scripts/rulesets/main-required-checks.merge-queue${suffix}.json`);
          if (!statSync(path).isFile() || statSync(path).size > 1024 * 1024) refuse('declaration bound exceeded');
          const text = readFileSync(path, 'utf8'); if (Buffer.byteLength(text) > 1024 * 1024) refuse('declaration bound exceeded');
          return JSON.parse(text);
        };
        return { committed: load(''), profiles: load('.profiles') };
      } catch { refuse('unknown local declarations or size bound exceeded'); }
    };
    let declarations = read(); validateTarget(declarations.profiles);
    if (apply) {
      const { owner, repo, rulesetId } = declarations.profiles;
      // GitHub owner and repository names identify the same target regardless of case.
      const path = join(tmpRoot, `forge-merge-queue-${rulesetHash({ owner: owner.toLowerCase(), repo: repo.toLowerCase(), rulesetId })}.lock`);
      try { mkdirSync(path); lock = path; } catch { refuse('apply lock unavailable; operator must resolve the existing holder'); }
      declarations = read();
      if (canonicalJson({ owner, repo, rulesetId }) !== canonicalJson(Object.fromEntries(['owner', 'repo', 'rulesetId'].map(k => [k, declarations.profiles[k]])))) refuse('target changed under lock');
    }
    const callEnv = apply ? { ...env, GH_TOKEN: env.FORGE_RULESET_ADMIN_TOKEN } : { ...env };
    const adapter = createGithubMergeQueueAdapter(run, { env: callEnv, cwd: root, tmpRoot });
    const port = createMergeQueuePort({ capability, adapter }), profile = explicit ?? declarations.profiles.active;
    const plan = await port.plan({ ...declarations, profile });
    stdout(`plan: ${plan.status} ${canonicalJson(plan.changes)}; profile: ${profile} (source: ${explicit ? 'flag' : 'profiles.active'})`);
    stdout(`observedHash: ${plan.observedHash}; bodyHash: ${plan.bodyHash}`);
    let writable = plan.writable;
    if (apply && plan.status !== 'no change') {
      guard();
      if (canonicalJson(read()) !== canonicalJson(declarations)) refuse('declarations changed under lock');
      const fresh = await adapter.readRuleset(declarations.profiles);
      if (fresh.observedHash !== plan.observedHash) refuse('observedHash changed before PUT');
      const readback = await adapter.writeRuleset(declarations.profiles, plan.writable);
      if (readback.bodyHash !== plan.bodyHash) refuse(`readback diff: ${rulesetDiff(plan.writable, readback.writable).join(', ')}; planned ${plan.bodyHash}, readback ${readback.bodyHash}`);
      success = `applied; observedHash: ${fresh.observedHash}; bodyHash: ${readback.bodyHash}`;
      writable = readback.writable;
    }
    const divergence = profile === 'baseline' ? rulesetDiff(declarations.committed, writable, true) : [];
    if (lock) { rmdirSync(lock); lock = null; }
    if (success) stdout(success);
    if (divergence.length) stdout(`divergence: ${divergence.join(', ').replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')}`);
    return 0;
  } catch (error) {
    stdout(`refused: ${String(error.message).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')}; operator inspection required`);
    return 1;
  } finally { if (lock) rmdirSync(lock); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await main();
