/** PR #7604: the session supervisor was Opus while both mandatory reviewers stayed Sonnet. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Keep Node filesystem paths out of Vite's browser asset URL transform.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const DISPATCH = 'scripts/operations/review-dispatch.mjs';
const BRIEF = 'skills-src/review/review-agent-brief.md';

export default {
  id: 'session-review-floor-lost-at-loop',
  title: 'session review carries its tier through the real brief to both mandatory reviewers',
  card: 'PR #7604 red-team send-back item 1',
  fixedBy: { sha: 'HEAD', where: 'lane/direct-exec-review-gate', paths: [DISPATCH, BRIEF] },
  fixPresent(root) {
    return readFileSync(join(root, BRIEF), 'utf8').includes('--model={{JUDGE_MODEL}}')
      && readFileSync(join(root, DISPATCH), 'utf8').includes('JUDGE_MODEL: tierDecision.tier');
  },
  async run({ log, sourceRoot = process.env.SOAK_TREE_ROOT || ROOT } = {}) {
    const imp = rel => import(pathToFileURL(join(sourceRoot, rel)).href);
    const { ghRepoSlug } = await imp('scripts/lib/constellation-repos.mjs');
    const { dispatchReview } = await imp(DISPATCH);
    const { createDefaultJudge, parseOperationArgv } = await imp('scripts/operations/cli-adapter.mjs');
    const { buildReviewJudgeRequest, reviewPrOperation, DEFAULT_LENS, SECURITY_LENS } = await imp('scripts/operations/review-pr.mjs');
    const root = mkdtempSync(join(tmpdir(), 'soak-session-review-floor-'));
    const violations = [], observations = [];
    try {
      const trusted = { author: { login: 'chalbert' }, body: '<!-- dispatch requires-review: true -->' };
      for (const wrapReview of [false, true]) {
        for (const [name, readThread, expected] of [
          ['marked', () => [trusted], 'opus'],
          ['unreadable', () => { throw Error('comments unavailable'); }, 'opus'],
          ['ordinary', () => [], 'sonnet'],
        ]) {
          let argv;
          const head = 'a'.repeat(40);
          dispatchReview({ pr: 42, repo: 'we', root, home: root, env: {}, careLevel: 'none',
            scopePaths: ['src/ordinary.js'], expectedHead: head, io: { liveHead: () => head }, readThread, readOwner: () => 'ours',
            ciGate: () => ({ allowed: true, headSha: head }), checkStaleness: () => ({ fresh: true }),
            readBrief: () => readFileSync(join(sourceRoot, BRIEF), 'utf8'),
            resolveSettingsEnv: () => null, mintSessionId: () => 'fixture-session',
            sessionCwdFor: () => root, ensureSessionCwd: d => d, isolateSession: () => ({ worktreeSettings: null }),
            wrapReview, resolveRoute: () => ({ provider: 'claude', model: 'sonnet' }),
            spawnAgent: args => { argv = args; return 'backgrounded · abc12345 · review-42\n'; },
            launchWrapped: spec => { argv = spec.bgArgv; return { handle: 'pid:987' }; },
          });
          const prompt = argv.at(-1);
          const command = prompt.split('\n').find(line => line.startsWith('node scripts/operations/review-loop-cli.mjs '));
          if (!command) throw Error('review-loop command missing');
          // Only fixed control flags are parsed: never execute shell text from the brief.
          const flags = command.split(/\s+/).filter(arg => /^--(?:pr|repo|model|provider)=/.test(arg));
          const parsed = parseOperationArgv(reviewPrOperation({ readPr: () => { throw Error('unexpected PR read'); } }), flags);
          if (parsed.errors.length) throw Error(parsed.errors.join('; '));
          for (const lens of [DEFAULT_LENS, SECURITY_LENS]) {
            let actual;
            const stop = Error('provider request recorded');
            const judge = createDefaultJudge({ model: parsed.control.model || null,
              providerName: parsed.control.provider, provider: request => { actual = request.model; throw stop; } });
            try {
              await judge(buildReviewJudgeRequest({ lens, read: { repo: ghRepoSlug('we'), pr: 42,
                title: 'fixture', body: '', netChangedFiles: ['src/ordinary.js'], diffText: 'diff' } }));
            } catch (error) { if (error !== stop) throw error; }
            observations.push(`${name} wrapped=${wrapReview} ${lens}: ${actual}`);
            if (actual !== expected) violations.push(`${name} wrapped=${wrapReview} ${lens}: expected ${expected}, got ${actual}`);
          }
        }
      }
      log?.(observations.join('\n'));
      return { violations, observations };
    } finally { rmSync(root, { recursive: true, force: true }); }
  },
  judge: report => report.violations,
};
