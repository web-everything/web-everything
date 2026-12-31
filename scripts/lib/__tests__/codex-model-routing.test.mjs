/**
 * @file codex-model-routing.test.mjs — #3635 ("#x8wbivt")'s ratified Codex routing constants, and the
 * REPO-WIDE invariant its Fork 1 actually ruled.
 *
 * WHY A REPO-WIDE TEST AND NOT JUST PER-FILE ONES. Fork 1's ruling is a quantified statement about the whole
 * codebase — *"**Every** Codex invocation names its model explicitly — never the CLI's own implicit
 * default"* — not a property of one file. It was ratified while only ONE Codex call site existed on `main`,
 * and the two built afterwards show exactly what an unenforced universal decays into: the judge seat
 * (`codex-judge-spawn.mjs`) shipped with `if (model !== undefined)` and no caller ever supplying one, so it
 * silently rode the CLI default the rule exists to forbid; the delivery provider
 * (`codex-delivery-provider.mjs`) got the behaviour right but hand-copied the ratified literal, so a
 * re-ratification would have landed on one copy and missed the other two.
 *
 * Per-file argv tests would not have caught either, because each file was individually self-consistent. The
 * roster below is therefore DISCOVERED from the source tree, never hand-typed: a fourth Codex call site that
 * follows the repo's own `export const CODEX_CLI = 'codex'` convention is picked up automatically and must
 * satisfy the same rule before this suite goes green.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

import {
  CODEX_EFFORT_MAP, CODEX_MODEL, CODEX_TIER_EFFORT, assertCodexModel, resolveCodexEffort, codexStartEnv, pinnedBotLoginsEnv,
  CODEX_MODEL_CATALOGUE, CODEX_TASK_KINDS, CODEX_MODEL_BY_TASK_DEFAULT, CODEX_USAGE_BUCKETS,
  classifyCodexTask, codexModelSupportsEffort, formatCodexRouteLine, logCodexRoute, parseRolloutUsageBucket,
} from '../codex-model-routing.mjs';
import { resolveCodexTaskRoute } from '../codex-task-route.mjs';
import { defaultCodexSpawnEnv } from '../codex-judge-spawn.mjs';
import { readBotLogins } from '../github-app-identity.mjs';

describe('a child never trusts more bots than a parent pinned to no role Apps', () => {
  // Off for this process, so that each made-up environment below says by itself whether it is pinned.
  beforeEach(() => vi.stubEnv('WE_DELIVERY_IDENTITY', ''));
  afterEach(() => vi.unstubAllEnvs());
  /** The logins a process takes as automation (the one list when set, else the bot list), from this repository's settings. */
  const trusted = (env) => {
    const bots = readBotLogins({ env });
    const list = env.WE_AUTOMATION_LOGINS ? env.WE_AUTOMATION_LOGINS.split(',') : bots;
    // `-nobody` stands for an empty list: no account can have it.
    const real = (logins) => logins.map((s) => s.trim().toLowerCase()).filter((s) => s && s !== '-nobody');
    return { automation: real(list), bots: real(bots) };
  };

  it('an unpinned process reads role bots a pinned one does not', () => {
    expect(trusted({}).bots).toContain('plateau-worker');
    expect(trusted({ WE_DELIVERY_IDENTITY: 'none' }).bots).not.toContain('plateau-worker');
  });
  const DELIVERY = [undefined, '', ' , ', 'web-everything', 'made-up-bot', 'plateau-worker[bot],made-up-bot'];
  const AUTOMATION = [undefined, '', 'made-up-bot', 'web-everything,made-up-bot'];
  const rows = DELIVERY.flatMap((delivery) => AUTOMATION.map((automation) => [delivery, automation]));
  const starts = [
    ['a start', (env) => codexStartEnv(env)],
    ['a judge start', (env) => defaultCodexSpawnEnv(env)],
  ];

  describe.each(starts)('%s', (_kind, start) => {
    it.each(rows)('delivery list %j, automation list %j', (delivery, automation) => {
      const parent = { PATH: '/usr/bin:/bin', WE_DELIVERY_IDENTITY: ' None ' };
      if (delivery !== undefined) parent.WE_DELIVERY_BOT_LOGINS = delivery;
      if (automation !== undefined) parent.WE_AUTOMATION_LOGINS = automation;
      const child = start(parent);
      expect(child).not.toHaveProperty('WE_DELIVERY_IDENTITY');
      // Exactly the parent's own of our bots stay: none more, and none lost.
      const ours = /^(web-everything|plateau-(worker|reviewer|ledger|observer|merger))(\[bot\])?$/;
      for (const list of ['automation', 'bots']) {
        expect([...trusted(child)[list]].sort(), list).toEqual(trusted(parent)[list].filter((l) => ours.test(l)).sort());
      }
    });

    it('a pin only the process has: the child gets the pinned list', () => {
      vi.stubEnv('WE_DELIVERY_IDENTITY', 'none');
      const child = start({ PATH: '/usr/bin:/bin' });
      expect(child.WE_DELIVERY_BOT_LOGINS).toBe('web-everything,web-everything[bot]');
    });
  });

  it.each([
    ['one of our role bots', ['plateau-worker']],
    ['ours and another account', ['plateau-worker', 'made-up-bot']],
    ['only another account', ['made-up-bot']],
    ['an empty list', []],
  ])('a pinned parent with a configured bot list hands on that list, cut to our bots: %s', (_what, botLogins) => {
    const read = () => ({ delivery: { botLogins, identity: { worker: { botLogin: 'plateau-ledger[bot]' } } } });
    const parent = { PATH: '/usr/bin:/bin', WE_DELIVERY_IDENTITY: 'none' };
    const child = pinnedBotLoginsEnv(parent, { read });
    const ours = readBotLogins({ env: parent, read }).filter((login) => !login.startsWith('made-up'));
    const seen = readBotLogins({ env: child, read }).filter((login) => !login.startsWith('-'));
    expect(seen.sort()).toEqual(ours.sort());
    expect(seen).not.toContain('plateau-ledger');
  });

  // A list from the settings can hold an entry that is no login. Joined, the child would split it into ones that are.
  it.each([
    ['a comma between ours and another', ['plateau-worker,made-up-bot'], '-nobody'],
    ['a comma between two of ours', ['plateau-worker,plateau-reviewer'], '-nobody'],
    ['a comma beside a plain entry', ['made-up-bot,plateau-worker', 'plateau-reviewer'], 'plateau-reviewer'],
    ['a comma before the [bot] ending', ['made-up-bot,plateau-worker[bot]'], '-nobody'],
    ['a space', ['plateau-worker made-up-bot', 'web-everything'], 'web-everything'],
    ['empty and blank entries', ['', '  ', 'plateau-merger'], 'plateau-merger'],
  ])('an entry that is not one plain login is left out, never split: %s', (_what, botLogins, handed) => {
    const read = () => ({ delivery: { botLogins } });
    const child = pinnedBotLoginsEnv({ WE_DELIVERY_IDENTITY: 'none' }, { read });
    expect(child).toEqual({ WE_DELIVERY_BOT_LOGINS: handed });
    const real = (logins) => logins.filter((login) => !login.startsWith('-')).sort();
    const ours = readBotLogins({ env: { WE_DELIVERY_IDENTITY: 'none' }, read }).filter((l) => handed.split(',').includes(l));
    expect(real(readBotLogins({ env: child, read }))).toEqual(ours.sort());
  });

  it('a pin only the process has: a configured list is cut and handed on just the same', () => {
    vi.stubEnv('WE_DELIVERY_IDENTITY', 'none');
    const read = () => ({ delivery: { botLogins: ['plateau-worker[bot]', 'made-up-bot', 'web-everything,made-up-bot'] } });
    expect(pinnedBotLoginsEnv({}, { read })).toEqual({ WE_DELIVERY_BOT_LOGINS: 'plateau-worker,plateau-worker[bot]' });
  });

  it('the pin itself is not handed on when asked for by name', () => {
    const child = codexStartEnv({ WE_DELIVERY_IDENTITY: 'none', WE_CODEX_PASS_ENV: 'WE_DELIVERY_IDENTITY' });
    expect(child).not.toHaveProperty('WE_DELIVERY_IDENTITY');
  });
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS_ROOT = join(HERE, '..', '..');

/**
 * Strip block and line comments so a content assertion reads CODE, not prose about code. Deliberately crude
 * (it does not model strings or regex literals) — that is fine for the two narrow patterns checked below,
 * both of which are statement shapes no string literal in these files contains.
 */
function codeOf(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/** Every `.mjs` under `scripts/`, excluding test files and `node_modules`. */
function sourceFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '__tests__') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (entry.endsWith('.mjs')) out.push(full);
  }
  return out;
}

/**
 * The Codex call sites, DISCOVERED by the repo's own naming convention. All three real sites declare
 * `export const CODEX_CLI = 'codex'` and their headers explicitly cite each other for doing so ("Named once,
 * exactly like `codex-judge-spawn.mjs#CODEX_CLI` is"), which makes it a reliable marker rather than a guess.
 */
const CODEX_CALL_SITES = sourceFiles(SCRIPTS_ROOT)
  .filter((f) => /export const CODEX_CLI\s*=\s*'codex'/.test(readFileSync(f, 'utf8')))
  .map((f) => relative(SCRIPTS_ROOT, f))
  .sort();

describe('#3635 Fork 1 — the repo-wide rule, enforced across every discovered Codex call site', () => {
  it('finds the real call sites — a guard on the discovery itself, so this suite cannot pass vacuously', () => {
    // If this ever reads `[]`, every assertion below would trivially pass over an empty roster.
    expect(CODEX_CALL_SITES.length).toBeGreaterThanOrEqual(3);
    expect(CODEX_CALL_SITES).toEqual(expect.arrayContaining([
      'codex-direct-task.mjs',
      join('lib', 'codex-judge-spawn.mjs'),
      join('operations', 'codex-delivery-provider.mjs'),
    ]));
  });

  for (const site of CODEX_CALL_SITES) {
    const src = () => readFileSync(join(SCRIPTS_ROOT, site), 'utf8');

    it(`${site} takes its model from the ONE ratified source, not a local literal`, () => {
      const text = src();
      expect(text, 'must import from `lib/codex-model-routing.mjs`').toMatch(/codex-model-routing\.mjs/);
      // The literal may appear in PROSE (a header citing the measurement), but never as a fresh declaration.
      // `codex-model-routing.mjs` itself is excluded — it IS the declaration.
      const declarations = codeOf(text).match(/^\s*(?:export\s+)?const\s+\w*MODEL\w*\s*=\s*'gpt-[^']+'/gm) ?? [];
      expect(declarations, `${site} re-declares the pinned model instead of importing it`).toEqual([]);
    });

    it(`${site} has no conditional that can skip -m`, () => {
      // The EXACT defect shape found in `codex-judge-spawn.mjs`: `if (model !== undefined) { … push('-m') }`.
      // A model-guarded branch is how "always passes a model" quietly became "passes one when asked to".
      // CODE ONLY — the same phrase legitimately appears in the headers that explain why it was removed, and
      // a check that cannot tell code from a comment about code would forbid documenting the fix.
      expect(codeOf(src()), `${site} still guards its model on a conditional`)
        .not.toMatch(/if\s*\(\s*model\s*!==\s*undefined\s*\)/);
    });
  }

  it('the routing module is the only place the pinned literal is declared', () => {
    const declaring = sourceFiles(SCRIPTS_ROOT)
      .filter((f) => /^\s*(?:export\s+)?const\s+\w*MODEL\w*\s*=\s*'gpt-[^']+'/m.test(codeOf(readFileSync(f, 'utf8'))))
      .map((f) => relative(SCRIPTS_ROOT, f));
    expect(declaring).toEqual([join('lib', 'codex-model-routing.mjs')]);
  });

  it('every call site emits -m in its ACTUAL argv — the static checks above are not the whole proof', async () => {
    const judge = await import('../codex-judge-spawn.mjs');
    const direct = await import('../../codex-direct-task.mjs');
    const delivery = await import('../../operations/codex-delivery-provider.mjs');

    const argvs = [
      ['codex-judge-spawn', judge.buildCodexJudgeArgv({
        schemaFile: '/tmp/s.json', outputLastMessageFile: '/tmp/l.txt', cwd: '/tmp/scratch',
      })],
      ['codex-direct-task', direct.buildCodexDirectTaskArgv({ cwd: '/tmp/lane' })],
      ['codex-delivery-provider', delivery.buildCodexDeliveryArgv({
        prompt: 'P', cwd: '/tmp/lane', denyPaths: ['/tmp/deny'],
      })],
    ];

    for (const [name, argv] of argvs) {
      const at = argv.indexOf('-m');
      expect(at, `${name} omitted -m`).toBeGreaterThan(-1);
      expect(argv[at + 1], `${name} passed the wrong model`).toBe(name === 'codex-delivery-provider' ? CODEX_MODEL : 'gpt-6.1-sol');
    }
  });
});

describe('the ratified constants themselves', () => {
  it('pins the model Fork 3 actually ruled', () => {
    expect(CODEX_MODEL).toBe('gpt-6-astra');
  });

  it('CODEX_EFFORT_MAP is an IDENTITY over all six real levels — no clamp, no omission', () => {
    expect(Object.keys(CODEX_EFFORT_MAP)).toEqual(['low', 'medium', 'high', 'xhigh', 'max', 'ultra']);
    for (const [k, v] of Object.entries(CODEX_EFFORT_MAP)) expect(v, k).toBe(k);
  });

  it('the three rungs are Fork 2\'s ratified effort ladder, and stop at high', () => {
    expect(CODEX_TIER_EFFORT).toEqual({ haiku: 'low', sonnet: 'medium', opus: 'high' });
    // Deliberate: no probe exercised xhigh/max/ultra, so no rung maps onto one.
    expect(Object.values(CODEX_TIER_EFFORT)).not.toContain('ultra');
  });

  it('Fork 2 gives every ROLE the same model — the ladder moves effort, never model', async () => {
    // The judge seat, the delivery agent and the personal task tool are three different roles; the ratified
    // ruling is one model for all of them. This is the assertion that would go red if someone introduced
    // per-role model routing without a new decision.
    const direct = await import('../../codex-direct-task.mjs');
    const delivery = await import('../../operations/codex-delivery-provider.mjs');
    const judge = await import('../codex-judge-spawn.mjs');
    expect(new Set([direct.CODEX_MODEL, delivery.CODEX_DELIVERY_MODEL, judge.CODEX_MODEL]).size).toBe(1);
  });
});

describe('resolveCodexEffort', () => {
  it('an explicit effort wins over a tier', () => {
    expect(resolveCodexEffort({ tier: 'haiku', effort: 'ultra' })).toBe('ultra');
  });

  it('a tier resolves through the ratified ladder', () => {
    expect(resolveCodexEffort({ tier: 'haiku' })).toBe('low');
    expect(resolveCodexEffort({ tier: 'sonnet' })).toBe('medium');
    expect(resolveCodexEffort({ tier: 'opus' })).toBe('high');
  });

  it('naming NEITHER pins the sonnet rung rather than leaving Codex to infer one', () => {
    expect(resolveCodexEffort()).toBe('medium');
    expect(resolveCodexEffort({})).toBe('medium');
  });

  it('validates both inputs, and is not fooled by inherited Object properties', () => {
    expect(() => resolveCodexEffort({ tier: 'fable' })).toThrow(/`tier` must be one of/);
    expect(() => resolveCodexEffort({ effort: 'ludicrous' })).toThrow(/`effort` must be one of/);
    expect(() => resolveCodexEffort({ tier: 'constructor' })).toThrow(/`tier` must be one of/);
    expect(() => resolveCodexEffort({ effort: 'toString' })).toThrow(/`effort` must be one of/);
  });
});

describe('assertCodexModel', () => {
  it('returns the trimmed name for a usable model', () => {
    expect(assertCodexModel('  gpt-5.6-sol ')).toBe('gpt-5.6-sol');
  });

  it('refuses a flag-shaped model — it would be parsed as a flag, not as -m\'s operand', () => {
    expect(() => assertCodexModel('-x')).toThrow(/plain non-empty string/);
    expect(() => assertCodexModel('--evil')).toThrow(/plain non-empty string/);
  });

  it('refuses empty and non-string input', () => {
    for (const bad of ['', '   ', null, undefined, 42, {}, []]) {
      expect(() => assertCodexModel(bad), JSON.stringify(bad)).toThrow(/plain non-empty string/);
    }
  });

  it('names the calling module in its error, so a failure points at the call site', () => {
    expect(() => assertCodexModel('-x', 'codex-judge-spawn')).toThrow(/^codex-judge-spawn:/);
  });
});


describe('gpt-6.3-astra catalogue addition (CLI 0.177.4)', () => {
  const efforts = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'];

  it('T1 lists exactly the six supported efforts for gpt-6.3-astra', () => {
    expect(Object.hasOwn(CODEX_MODEL_CATALOGUE, 'gpt-6.3-astra')).toBe(true);
    expect(CODEX_MODEL_CATALOGUE['gpt-6.3-astra']).toEqual(efforts);
  });

  it('T2 supports each listed effort and refuses deferred persistent and unknown efforts', () => {
    for (const effort of efforts) {
      expect(codexModelSupportsEffort('gpt-6.3-astra', effort), effort).toBe(true);
    }
    expect(codexModelSupportsEffort('gpt-6.3-astra', 'persistent')).toBe(false);
    expect(codexModelSupportsEffort('gpt-6.3-astra', 'turbo')).toBe(false);
  });

  it('T3 preserves the model identity and both preparation defaults', () => {
    expect(CODEX_MODEL).toBe('gpt-6-astra');
    expect(CODEX_MODEL_BY_TASK_DEFAULT.prepare).toEqual({ model: 'gpt-6-astra', effort: 'medium' });
    expect(CODEX_MODEL_BY_TASK_DEFAULT['prepare-complex']).toEqual({ model: 'gpt-6-astra', effort: 'high' });
  });

  it('T4 leaves the unknown gpt-6.3-astra-x id outside the catalogue', () => {
    expect(Object.hasOwn(CODEX_MODEL_CATALOGUE, 'gpt-6.3-astra-x')).toBe(false);
  });
});

describe('per-task model AND effort routing (2026-10-12)', () => {
  const route = (opts = {}) => resolveCodexTaskRoute({ tool: {}, platform: {}, env: {}, log: false, ...opts });
  const defaults = [
    ['prepare', 'gpt-6-astra', 'medium'], ['prepare-complex', 'gpt-6-astra', 'high'],
    ['takeover', 'gpt-6-astra', 'high'], ['design', 'gpt-6-astra', 'high'],
    ...['fix', 'ci-heal'].map(k => [k, 'gpt-6.1-sol', 'high']),
    ...['build', 'worker', 'review', 'doc-fix', 'prevention-card', 'prepare-card'].map(k => [k, 'gpt-6.1-sol', 'medium']),
    ['trivial', 'gpt-6-luna', 'low'], ['review-mandatory', 'gpt-6-astra', 'high'],
  ];
  it.each(defaults)('%s names both defaults', (kind, model, effort) => {
    expect(CODEX_MODEL_BY_TASK_DEFAULT[kind]).toEqual({ model, effort, ...(['fix', 'ci-heal'].includes(kind) ? { retry: [{ model: 'gpt-6-astra', effort: 'high' }] } : {}) });
    expect(route({ kind })).toEqual({ kind, model, effort, ...(['fix', 'ci-heal'].includes(kind) ? { retry: [{ model: 'gpt-6-astra', effort: 'high' }] } : {}), sources: { model: 'standard', effort: 'standard', ...(['fix', 'ci-heal'].includes(kind) ? { retry: 'standard' } : {}) }, bucket: 'codex' });
    expect(Object.isFrozen(CODEX_MODEL_BY_TASK_DEFAULT[kind])).toBe(true);
  });
  it('freezes the vocabulary and catalogue, preserving the strong identity', () => {
    expect([...CODEX_TASK_KINDS].sort()).toEqual(defaults.map(x => x[0]).sort());
    for (const value of [CODEX_TASK_KINDS, CODEX_MODEL_CATALOGUE, CODEX_MODEL_BY_TASK_DEFAULT, CODEX_USAGE_BUCKETS, ...Object.values(CODEX_MODEL_CATALOGUE)]) expect(Object.isFrozen(value)).toBe(true);
    expect(CODEX_MODEL).toBe('gpt-6-astra');
  });
  it.each([{ size: 8 }, { size: 13 }, { epic: true }, { decision: true }, { care: 'elevated' }, { care: 'high' }])('classifies complex preparation %j', inputs => {
    expect(classifyCodexTask({ kind: 'prepare', ...inputs })).toBe('prepare-complex');
  });
  it('keeps ordinary prepare and upgrades only mandatory elevated reviews', () => {
    expect(classifyCodexTask()).toBe('worker');
    expect(classifyCodexTask({ kind: 'prepare', size: 5 })).toBe('prepare');
    expect(classifyCodexTask({ kind: 'review', mandatoryLens: true, care: 'elevated' })).toBe('review-mandatory');
    expect(classifyCodexTask({ kind: 'review', mandatoryLens: true, care: 'high' })).toBe('review-mandatory');
    expect(classifyCodexTask({ kind: 'review', care: 'high' })).toBe('review');
    expect(classifyCodexTask({ kind: 'review', mandatoryLens: true, care: 'normal' })).toBe('review');
    expect(() => classifyCodexTask({ kind: 'oops' })).toThrow(/allowed.*prepare.*review-mandatory/i);
    expect(() => classifyCodexTask({ kind: 'constructor' })).toThrow(TypeError);
  });
  it.each([['stronger','takeover'], ['stronger-model','takeover'], ...['card','card-filing'].map(k => [k,'prevention-card']), ...['card-rename','conflict'].map(k => [k,'trivial']), ['delivery','build'], ['heal','ci-heal']])('aliases %s', (kind, expected) => expect(classifyCodexTask({ kind })).toBe(expected));
  it('resolves platform, tool, and partial env per leaf with provenance', () => {
    expect(route({ kind: 'fix', platform: { fix: { model: 'gpt-6-astra', effort: 'high' } }, tool: { fix: { model: 'gpt-6-luna' } }, env: { WE_CODEX_MODEL_BY_TASK: '{"fix":{"effort":"low"}}' } })).toMatchObject({ model: 'gpt-6-luna', effort: 'low', sources: { model: 'tool', effort: 'env' } });
    expect(route({ kind: 'fix', platform: { fix: { effort: 'high' } } }).sources.effort).toBe('platform');
    expect(resolveCodexTaskRoute({ kind: 'fix', env: {}, platform: {}, log: false }).sources).toEqual({ model: 'tool', effort: 'tool', retry: 'tool' });
  });
  it('ignores invalid leaves without discarding valid siblings and names invalid JSON', () => {
    expect(route({ kind: 'fix', tool: { fix: { model: 'unknown', effort: 'high' } }, env: { WE_CODEX_MODEL_BY_TASK: '{"fix":{"effort":"bogus"}}' } })).toMatchObject({ model: 'gpt-6.1-sol', effort: 'high', sources: { model: 'standard', effort: 'tool' } });
    const lines = [];
    expect(route({ env: { WE_CODEX_MODEL_BY_TASK: '{oops' }, log: l => lines.push(l) }).model).toBe('gpt-6.1-sol');
    expect(lines.join(' ')).toMatch(/invalid.*WE_CODEX_MODEL_BY_TASK/);
  });
  it('explicit unknown models remain allowed, with vocabulary and final pair validation', () => {
    expect(route({ model: 'x', effort: 'max' })).toMatchObject({ model: 'x', effort: 'max', sources: { model: 'explicit', effort: 'explicit' }, bucket: null });
    expect(() => route({ kind: 'trivial', effort: 'ultra' })).toThrow(/gpt-6-luna.*ultra.*low.*max/);
    expect(() => route({ model: 'x', effort: 'bogus' })).toThrow(TypeError);
    expect(route({ model: 'constructor' }).bucket).toBeNull();
    expect(codexModelSupportsEffort('x', 'high')).toBe(true);
    expect(codexModelSupportsEffort('x', 'bogus')).toBe(false);
    expect(codexModelSupportsEffort('gpt-5.5', 'max')).toBe(false);
    // R140 trial: gpt-6.1-terra is catalogued with every effort the CLI (0.162.1 `codex debug models`) lists.
    expect(CODEX_MODEL_CATALOGUE['gpt-6.1-terra']).toEqual(Object.keys(CODEX_EFFORT_MAP));
    for (const effort of Object.keys(CODEX_EFFORT_MAP)) expect(codexModelSupportsEffort('gpt-6.1-terra', effort)).toBe(true);
    expect(codexModelSupportsEffort('gpt-6.1-terra', 'turbo')).toBe(false);
  });
  it('logs every route, exactly formatted, and logging never throws', () => {
    const r = route({ kind: 'fix' });
    const expected = 'codex-route · kind=fix model=gpt-6.1-sol (standard) effort=high (standard) bucket=codex';
    expect(formatCodexRouteLine(r)).toBe(expected);
    const lines = [];
    for (let i = 0; i < 2; i++) logCodexRoute(r, { log: l => lines.push(l) });
    expect(lines).toEqual([expected, expected]);
    expect(() => logCodexRoute(r, { log: () => { throw Error('sink failed'); } })).not.toThrow();
  });
  it('reads the last token_count bucket, tolerating malformed and unrelated lines', () => {
    const event = (id, used) => JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', rate_limits: { limit_id: id, primary: { used_percent: used } } } });
    expect(parseRolloutUsageBucket(event('old', 1) + '\ninvalid\n' + event('codex', 12))).toEqual({ limit_id: 'codex', used_percent: 12 });
    expect(parseRolloutUsageBucket('{}\ninvalid')).toBeNull();
  });
});

it('cascades retry arrays as a validated leaf with provenance', () => {
  const resolve = opts => resolveCodexTaskRoute({ kind: 'fix', platform: {}, tool: {}, env: {}, log: false, ...opts });
  expect(resolve().retry).toEqual([{ model: 'gpt-6-astra', effort: 'high' }]);
  const logs = [];
  const r = resolve({ tool: { fix: { retry: [] } }, env: { WE_POLICY_CASCADE_LOG: '1', WE_CODEX_MODEL_BY_TASK: JSON.stringify({ fix: { retry: [{ model: 'gpt-6-luna', effort: 'max' }] } }) }, log: l => logs.push(l) });
  expect(r.retry).toEqual([{ model: 'gpt-6-luna', effort: 'max' }]);
  expect(r.sources.retry).toBe('env');
  expect(logs.join(' ')).toMatch(/retry=.*env/);
  for (const retry of [null, {}, [{ model: 'gpt-6-luna', effort: 'ultra' }], [{ model: 'unknown', effort: 'high' }], [{ model: 'gpt-6-astra' }], [{ model: 'gpt-6-astra', effort: 'high', extra: true }]]) {
    expect(resolve({ tool: { fix: { retry: [] } }, env: { WE_CODEX_MODEL_BY_TASK: JSON.stringify({ fix: { retry } }) } })).toMatchObject({ retry: [], sources: { retry: 'tool' } });
  }
  expect(resolve({ platform: { fix: { retry: [] } } })).toMatchObject({ retry: [], sources: { retry: 'platform' } });
});
