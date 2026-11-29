// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const roots = [];
const pr = 7451;
const now = '2026-11-29T12:00:00.000Z';
const owner = 'fixture-dispatcher:123';
let store, locks, coordination, repos;

beforeAll(async () => {
  // Load only the light fixture helpers here. In particular, never pre-import
  // fix-dispatch-claim or stand-down in the CLI child: that would hide the cycle.
  [store, locks, coordination, repos] = await Promise.all([
    import('../fix-claim-store.mjs'),
    import('../../readiness/file-locks.mjs'),
    import('../../operations/coordination-root.mjs'),
    import('../../lib/constellation-repos.mjs'),
  ]);
});

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempRoot() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'stand-down-cli-')));
  roots.push(root);
  return root;
}

function isolatedRun({ root, env, resolveRoot, seed, launch }) {
  const claimRoot = resolveRoot(env);
  const within = relative(root, resolve(claimRoot));
  if (!within || within === '..' || within.startsWith(`..${sep}`) || isAbsolute(within)) {
    throw new Error('claim-isolation-refused: resolved claim root is outside the fixture');
  }
  return launch(seed(claimRoot));
}

function fixture({ repo, who, fail = '', pendingImport = false, unhandledRejection = false, sourceRoot = repoRoot, root = tempRoot() } = {}) {
  const known = Object.entries(repos.CONSTELLATION_REPOS);
  const [key, meta] = known.find(([key]) => key === repos.DEFAULT_REPO_KEY);
  const [otherKey] = known.find(([other]) => other !== key);
  const session = store.fixDispatchSessionName({ repo: key, pr, kind: 'fix' });
  const home = join(root, 'home');
  const bin = join(root, 'bin');
  const callsFile = join(root, 'calls.jsonl');
  const env = {
    HOME: home, USERPROFILE: home, TMPDIR: root, PATH: bin,
    WE_COORDINATION_ROOT: join(root, 'coordination'), WE_TELEMETRY: '0',
    WE_CHILD_TIMEOUT_MS: '2000', WE_PLATFORM_PREFERENCES_FILE: join(root, 'platform.json'),
    FIXTURE_CALLS: callsFile, FIXTURE_FAIL: fail, FIXTURE_UNEXPECTED: join(root, 'unexpected.jsonl'),
  };
  return isolatedRun({
    root, env,
    resolveRoot: env => store.fixDispatchClaimRoot(coordination.resolveCoordinationRoot({ env, home })),
    seed: claimRoot => {
      mkdirSync(home);
      mkdirSync(bin);
      writeFileSync(env.WE_PLATFORM_PREFERENCES_FILE, '{}');
      writeFileSync(callsFile, '');
      writeFileSync(env.FIXTURE_UNEXPECTED, '');
      const seed = (repo, number, kind, claimOwner) => {
        const resource = store.fixDispatchResource({ repo, pr: number, kind });
        const entry = locks.makeLockEntry(claimOwner, resource, now, null, { repo, pr: number, kind });
        expect(locks.acquireLockDir(claimRoot, resource, entry)).toBe(true);
        const file = join(locks.lockDirFor(claimRoot, resource), 'lock.json');
        return { file, bytes: readFileSync(file) };
      };
      const claim = seed(key, pr, 'fix', owner);
      const others = [
        seed(key, pr + 1, 'fix', 'other-pr'),
        seed(otherKey, pr, 'fix', 'other-repo'),
        seed(key, pr, 'ci-heal', 'other-kind'),
      ];
      expect(store.fixDispatchSessionName({ repo: key, pr, kind: 'ci-heal' })).not.toBe(session);
      env.FIXTURE_CLAIM = claim.file;
      const fake = `#!${process.execPath}
const { appendFileSync, existsSync } = require('node:fs');
const args = process.argv.slice(2);
appendFileSync(process.env.FIXTURE_CALLS, JSON.stringify({ args, claimPresent: existsSync(process.env.FIXTURE_CLAIM) }) + '\\n');
const verb = args.slice(0, 2).join(' ');
if (!['pr comment', 'label create', 'pr edit'].includes(verb)) throw new Error('unexpected gh call: ' + verb);
if (verb === process.env.FIXTURE_FAIL) process.exit(9);
`;
      writeFileSync(join(bin, 'gh'), fake, { mode: 0o755 });
      for (const command of ['git', 'pgrep', 'ps', 'launchctl']) {
        writeFileSync(join(bin, command), `#!${process.execPath}
require('node:fs').appendFileSync(process.env.FIXTURE_UNEXPECTED, ${JSON.stringify(command)} + '\\n');
throw new Error('unexpected fixture command: ${command}');
`, { mode: 0o755 });
      }
      const clock = join(root, 'clock.mjs');
      let fault = '';
      if (pendingImport) {
        const loader = join(root, 'pending-import-loader.mjs');
        const target = pathToFileURL(join(sourceRoot, 'scripts/conveyor/fix-dispatch-claim.mjs')).href;
        writeFileSync(loader, `export function load(url, context, nextLoad) {
  if (url === ${JSON.stringify(target)}) return {
    format: 'module', shortCircuit: true,
    source: 'console.error("fixture pending dispatch import"); await new Promise(() => {});',
  };
  return nextLoad(url, context);
}\n`);
        fault = `import { register } from 'node:module';
register(${JSON.stringify(pathToFileURL(loader).href)}, import.meta.url);\n`;
      }
      if (unhandledRejection) {
        fault += `process.once('beforeExit', () => {
  Promise.reject(new Error('fixture unhandled rejection'));
});\n`;
      }
      writeFileSync(clock, `${fault}const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [${JSON.stringify(now)}])); }
  static now() { return RealDate.parse(${JSON.stringify(now)}); }
};\n`);
      return { claim, others, clock };
    },
    launch: ({ claim, others, clock }) => {
      const argv = ['--unhandled-rejections=strict', '--import', clock,
        join(sourceRoot, 'scripts/conveyor/stand-down.mjs'), String(pr),
        `--repo=${repo ?? meta.slug}`, `--who=${who ?? session}`, '--reason=needs-judgment',
        `--head=${'a'.repeat(40)}`, '--actor=fixture-agent'];
      const result = spawnSync(process.execPath, argv, {
        cwd: root, env, encoding: 'utf8', timeout: 20000, maxBuffer: 1048576,
      });
      expect(result.error, result.stderr).toBeUndefined();
      expect(result.signal, result.stderr).toBeNull();
      expect(typeof result.status, result.stderr).toBe('number');
      expect(readFileSync(env.FIXTURE_UNEXPECTED, 'utf8')).toBe('');
      const calls = readFileSync(callsFile, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
      return { ...result, calls, claim, others };
    },
  });
}

function success(result) {
  expect(result.status, result.stderr).toBe(0);
  expect(result.stderr).not.toMatch(/UnhandledPromiseRejectionWarning|PromiseRejectionHandledWarning/);
  const lines = result.stdout.trim().split('\n');
  expect(lines).toHaveLength(1);
  return JSON.parse(lines.at(-1));
}

function retained(claim) {
  expect(readFileSync(claim.file)).toEqual(claim.bytes);
}

function verbs(result) {
  return result.calls.map(({ args }) => args.slice(0, 2).join(' '));
}

describe('real stand-down CLI module graph', () => {
  let released;
  beforeAll(() => { released = fixture(); });

  it('real CLI with who labels and releases seeded claim', () => {
    expect(success(released)).toMatchObject({ labeled: true, dispatchClaimReleased: [{ kind: 'fix', owner }] });
    expect(verbs(released)).toEqual(['pr comment', 'label create', 'pr edit']);
    expect(released.calls.map(call => call.claimPresent)).toEqual([true, false, false]);
    expect(released.calls[2].args).toContain('--add-label');
    expect(existsSync(released.claim.file)).toBe(false);
  });

  it('release keeps other claims', () => {
    for (const claim of released.others) retained(claim);
  });

  it('exits 13 and retains claims when the dispatch import never settles', () => {
    const result = fixture({ pendingImport: true });
    expect(result.stderr).toContain('fixture pending dispatch import');
    expect(result.status, result.stderr).toBe(13);
    expect(result.stderr).toContain('stand-down: fatal: CLI did not complete before the event loop drained');
    expect(result.stdout).toBe('');
    expect(verbs(result)).toEqual(['pr comment']);
    retained(result.claim);
    for (const claim of result.others) retained(claim);
  });

  it('treats an unexpected asynchronous rejection as fatal even after producing success output', () => {
    const result = fixture({ unhandledRejection: true });
    expect(result.stderr).toContain('fixture unhandled rejection');
    expect(result.status, result.stderr).toBe(1);
    expect(JSON.parse(result.stdout)).toMatchObject({ ok: true, labeled: true });
    expect(verbs(result)).toEqual(['pr comment', 'label create', 'pr edit']);
    expect(existsSync(result.claim.file)).toBe(false);
    for (const claim of result.others) retained(claim);
  });

  it.each([
    ['unknown repo retains claims', { repo: 'fixture-unknown/unregistered' }],
    ['empty who retains claims', { who: '' }],
  ])('%s', (_name, options) => {
    const result = fixture(options);
    expect(success(result)).toMatchObject({ labeled: true, dispatchClaimReleased: [] });
    expect(result.stderr).toContain('dispatch claim retained');
    retained(result.claim);
  });

  it('comment failure retains claim', () => {
    const result = fixture({ fail: 'pr comment' });
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toContain('could not post stand-down comment');
    expect(verbs(result)).toEqual(['pr comment']);
    expect(result.stdout).toBe('');
    retained(result.claim);
  });

  it.each(['label create', 'pr edit'])('%s failure is best-effort', fail => {
    const result = fixture({ fail });
    expect(success(result)).toMatchObject({ labeled: false, dispatchClaimReleased: [{ kind: 'fix', owner }] });
    expect(result.stderr).toContain('label failed');
    expect(verbs(result)).toEqual(fail === 'label create' ? ['pr comment', 'label create'] : ['pr comment', 'label create', 'pr edit']);
    expect(existsSync(result.claim.file)).toBe(false);
  });

  it('claim isolation fails before seeding', () => {
    const root = tempRoot();
    const env = { WE_COORDINATION_ROOT: join(dirname(root), 'outside-claim-fixture') };
    const seed = vi.fn();
    const launch = vi.fn();
    expect(() => isolatedRun({ root, env, seed, launch,
      resolveRoot: env => store.fixDispatchClaimRoot(coordination.resolveCoordinationRoot({ env, home: join(root, 'home') })),
    })).toThrow('claim-isolation-refused');
    expect(seed).not.toHaveBeenCalled();
    expect(launch).not.toHaveBeenCalled();
  });
});
