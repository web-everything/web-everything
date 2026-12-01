// @vitest-environment node
import { afterAll, describe, it, expect } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { heapCapArgs } from '../../../scripts/lib/node-heap-cap.mjs';
import { loadAllowlist, scanText } from '../../../scripts/lib/privacy-terms.mjs';
import { scanRoot, scopedScanFiles } from '../../../scripts/lib/repo-scan-tests.mjs';
import committedPrivacyPolicy from '../../../scripts/settings/privacy-terms-allowlist.json';

// @repo-scanning-test scope=files — placeholder scans honour the injected root and changed-file scope.
const repoRoot = scanRoot(resolve(dirname(fileURLToPath(import.meta.url)), '../../..'));
const root = join(repoRoot, 'skills-src/conveyor');
const templates = ['', 'launchd'].flatMap((dir) =>
  readdirSync(join(root, dir)).filter((name) => /^com\.we\..*\.plist\.example$/.test(name))
    .map((name) => ({ name, file: relative(repoRoot, join(root, dir, name)), text: readFileSync(join(root, dir, name), 'utf8') })));
const environment = (text) => text.match(/<key>EnvironmentVariables<\/key>\s*<dict>([\s\S]*?)<\/dict>/)?.[1] ?? '';
const envFor = (name) => environment(templates.find((template) => template.name === name)?.text ?? '');

describe('launchd templates', () => {
  it('pins the restart interval in every daemon environment', () => {
    expect(templates.length).toBeGreaterThanOrEqual(10);
    for (const { name, text } of templates) {
      expect(environment(text), name).toMatch(/<key>WE_DAEMON_RESTART_MIN_INTERVAL_MS<\/key>\s*<string>120000<\/string>/);
    }
  });

  it('turns self-sync on for every pass daemon (R365)', () => {
    const passDaemons = templates.filter(({ name }) => /^com\.we\.(conveyor-pass-daemon\..*|health-watch)\.plist\.example$/.test(name));
    expect(passDaemons.length).toBeGreaterThanOrEqual(7);
    for (const { name, text } of passDaemons) {
      expect(environment(text), name).toMatch(/<key>PASS_DAEMON_SELF_SYNC<\/key>\s*<string>1<\/string>/);
    }
  });

  it('launches the PR postmortem watcher with portable placeholders', () => {
    const template = templates.find(({name}) => name === 'com.we.conveyor-pass-daemon.pr-postmortem.plist.example')?.text ?? '';
    expect(template).toContain('INSTALL');
    expect(template).toContain('scripts/conveyor/pass-daemons/pr-postmortem-pass.mjs');
    expect(template).toContain('--repo='); expect(template).toContain('--watch');
    expect(template).toContain('&lt;app-id&gt;'); expect(template).toContain('&lt;installation-id&gt;');
    expect(template).not.toMatch(/\/(?:Users|home)\//);
  });

  it('pins the load-flake reverify settings', () => {
    const env = envFor('com.we.conveyor-pass-daemon.load-flake-reverify.plist.example');
    expect(env).toMatch(/<key>WE_LOAD_FLAKE_REVERIFY_MAX_LOAD_PER_CORE<\/key>\s*<string>1\.25<\/string>/);
    expect(env).toMatch(/<key>WE_LOAD_FLAKE_REVERIFY_MODE<\/key>\s*<string>ci<\/string>/);
  });

  it('keeps verify defaults in the settings file and only distinct overrides in the template', () => {
    const template = templates.find(({ name }) => name === 'com.we.verify-daemon.plist.example').text;
    const env = envFor('com.we.verify-daemon.plist.example');
    expect(template).not.toContain('WE_VERIFY_RELATED');
    expect(template).not.toContain('WE_VERIFY_TEST_TIMEOUT_FACTOR');
    expect(template).toContain('scripts/verify-settings.json');
    expect(env).not.toContain('WE_VERIFY_STANDARDS');
    const settings = JSON.parse(readFileSync(join(root, '../../scripts/verify-settings.json'), 'utf8'));
    const keys = { relatedMode: 'WE_VERIFY_RELATED', testTimeoutFactor: 'WE_VERIFY_TEST_TIMEOUT_FACTOR',
      standards: 'WE_VERIFY_STANDARDS', phaseAdmission: 'WE_VERIFY_PHASE_ADMISSION', fastTargets: 'WE_VERIFY_FAST_TARGETS',
      matchRequestVariants: 'WE_VERIFY_MATCH_REQUEST_VARIANTS', supersede: 'WE_VERIFY_SUPERSEDE', restartInFlight: 'WE_VERIFY_RESTART_IN_FLIGHT',
      runAllPhases: 'WE_VERIFY_RUN_ALL_PHASES', isolatedRetry: 'WE_VERIFY_ISOLATED_RETRY', retryFailed: 'WE_VERIFY_RETRY_FAILED',
      relatedMaxTests: 'WE_VERIFY_RELATED_MAX_TESTS', relatedDepth: 'WE_VERIFY_RELATED_DEPTH', alwaysRunTests: 'WE_VERIFY_ALWAYS_RUN_TESTS',
      skipLocalForCardOnly: 'WE_VERIFY_SKIP_LOCAL_FOR_CARD_ONLY', revertRed: 'WE_VERIFY_REVERT_RED',
      revertRedSince: 'WE_VERIFY_REVERT_RED_SINCE', revertRedMaxFiles: 'WE_VERIFY_REVERT_RED_MAX_FILES',
      selection: 'WE_VERIFY_SELECTION', phaseTimeoutMs: 'WE_VERIFY_PHASE_TIMEOUT_MS', slotHeartbeatMs: 'WE_VERIFY_SLOT_HEARTBEAT_MS' };
    const overrides = Object.fromEntries([...env.matchAll(/<key>([^<]+)<\/key>\s*<string>([^<]*)<\/string>/g)]
      .map(([, key, value]) => [key, value]));
    for (const [key, value] of Object.entries(settings)) {
      expect(keys[key], `unmapped setting ${key}`).toBeDefined();
      const serialized = typeof value === 'boolean' ? (value ? '1' : '0') : Array.isArray(value) ? value.join(',') : String(value);
      expect(overrides[keys[key]], key).not.toBe(serialized);
    }
  });

  it.each([['review-daemon', 4608, 'review-daemon.mjs'], ['fix-daemon', 4096, 'reconcile-fix-dispatch-daemon.mjs']])(
    'launches the %s with the configured V8 heap cap right after the node binary', (key, cap, script) => {
      const file = key === 'fix-daemon' ? 'com.we.fix-dispatch-daemon.plist.example' : 'com.we.review-daemon.plist.example';
      const text = templates.find(({ name }) => name === file)?.text ?? '';
      const args = [...(text.match(/<key>ProgramArguments<\/key>\s*<array>([\s\S]*?)<\/array>/)?.[1] ?? '')
        .matchAll(/<string>([^<]*)<\/string>/g)].map(([, v]) => v);
      expect(heapCapArgs(key)).toEqual([`--max-old-space-size=${cap}`]);
      expect(args.length).toBe(3);
      expect(args[0]).toMatch(/\/node$/);
      expect(args[1]).toBe(heapCapArgs(key)[0]);
      expect(args[2]).toMatch(new RegExp(`${script.replace('.', '\\.')}$`));
    });

  it('ships a portable review-daemon template', () => {
    const text = templates.find(({ name }) => name === 'com.we.review-daemon.plist.example')?.text ?? '';
    expect(text).toContain('<string>com.we.review-daemon</string>');
    expect(text).not.toMatch(/\/Users\/(?!example(?![A-Za-z0-9._-]))|\/home\//);
  });

  it('keeps private key paths as placeholders', () => {
    for (const { name, text } of templates) {
      expect(text.replaceAll('&lt;path-to-private-key.pem&gt;', ''), name).not.toMatch(/\.pem</);
      expect(text, name).not.toContain('/.secrets/');
    }
  });
});

describe('launchd placeholder contracts', () => {
  // Snapshot only committed input artifacts; every new file-backed assertion reads this private fixture tree.
  const fixtureRoot = mkdtempSync(join(tmpdir(), 'launchd-placeholder-'));
  afterAll(() => rmSync(fixtureRoot, { recursive: true, force: true }));
  const fixtures = templates.map(({ name, file, text }) => {
    const path = join(fixtureRoot, name);
    writeFileSync(path, text);
    return { name, file, path };
  });
  const selected = new Set(scopedScanFiles(fixtures.map(({ file }) => file)));
  const launchdNames = [
    'build-dispatch-daemon', 'conveyor-pass-daemon.advisory-label-sweep-we',
    'conveyor-pass-daemon.ci-red-recovery-watch-we', 'conveyor-pass-daemon.load-flake-reverify',
    'dispatcher', 'fix-dispatch-daemon', 'health-watch', 'heavy-run-sample',
    'resource-sampler', 'review-daemon', 'verify-daemon',
  ].map(name => `com.we.${name}.plist.example`);
  const homeOf = (root, name) => ['', root, name, ''].join('/');
  const tokens = text => [...text.matchAll(/\/(?:Users|home)\/([A-Za-z0-9._-]+)/g)].map(([, token]) => token);
  const onlyExample = text => tokens(text).every(token => token === 'example');
  const installLine = 'Replace /Users/example with your home directory in every path before copying (it is a placeholder, like the App values).';
  const installCount = text => text.split('\n').filter(line => line.trim() === installLine).length;
  const noHome = /\/(?:Users|home)\//;
  const reviewHome = /\/Users\/(?!example(?![A-Za-z0-9._-]))|\/home\//;
  const templatePaths = [
    'skills-src/conveyor/launchd/com.we.probe.plist.example',
    '.claude/skills/conveyor/launchd/com.we.probe.plist.example',
  ];
  const sha256 = text => createHash('sha256').update(text).digest('hex');

  it('every template uses only the /Users/example placeholder home', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(14);
    for (const { name, file, path } of fixtures.filter(({ file }) => selected.has(file))) {
      expect(onlyExample(readFileSync(path, 'utf8')), name).toBe(true);
    }
  });

  it('captures just the bare-home token in an install comment', () => {
    const text = `Replace ${homeOf('Users', 'example').slice(0, -1)} with your home directory`;
    expect(tokens(text)).toEqual(['example']);
    expect(onlyExample(text)).toBe(true);
  });

  it.each(['you', 'YOU', 'exampl' + 'a'])('rejects the %s token in template paths', name => {
    expect(onlyExample(`<string>${homeOf('Users', name)}workspace/x</string>`)).toBe(false);
  });

  it('accepts a template with no home path and zero captured tokens', () => {
    const text = '<string>/usr/local/bin/node /opt/homebrew/bin</string>';
    expect(tokens(text)).toEqual([]);
    expect(onlyExample(text)).toBe(true);
  });

  it('the old you placeholder in a template still flags: no template exemption', () => {
    const allowlist = loadAllowlist(JSON.stringify(committedPrivacyPolicy));
    for (const path of templatePaths) {
      const oldLine = `<string>${homeOf('Users', 'you')}workspace/x.log</string>`;
      const findings = scanText(oldLine, { path, allowlist });
      expect(findings).toHaveLength(1);
      expect(findings[0].pattern).toBe('home-path');
      const exampleLine = `<string>${homeOf('Users', 'example')}workspace/x.log</string>`;
      expect(scanText(exampleLine, { path, allowlist })).toEqual([]);
    }
  });

  it.each(templatePaths)('refuses a digest-valid template exemption for %s', path => {
    const matchText = homeOf('Users', 'you').slice(0, -1);
    const line = `<string>${matchText}/workspace/x.log</string>`;
    const policy = {
      ...committedPrivacyPolicy,
      entries: [...committedPrivacyPolicy.entries, {
        path, pattern: 'home-path', matchText, matchSha256: sha256(matchText),
        lineSha256: sha256(line), reason: 'Synthetic template exemption refusal probe',
      }],
    };
    expect(() => loadAllowlist(JSON.stringify(policy))).toThrow(/Invalid privacy allowlist entry/);
  });

  it('each launchd/ template carries the install line exactly once', () => {
    const launchd = fixtures.filter(({ name }) => launchdNames.includes(name));
    expect(launchd).toHaveLength(11);
    for (const { name, file, path } of launchd.filter(({ file }) => selected.has(file))) {
      expect(installCount(readFileSync(path, 'utf8')), name).toBe(1);
    }
  });

  it('rejects an in-memory template with the install line duplicated', () => {
    const text = `<!--\n${installLine}\n-->\n<plist/>`;
    expect(installCount(text)).toBe(1);
    expect(installCount(text.replace(installLine, `${installLine}\n${installLine}`))).toBe(2);
  });

  it.each([
    ['Users root', `x ${homeOf('Users', 'example')} y`, true],
    ['home root', `x ${homeOf('home', 'example')} y`, true],
    ['node binary', '/usr/local/bin/node', false],
    ['package manager', '/opt/homebrew/bin', false],
    ['relative text', 'Users/home', false],
  ])('the no-home-path assertion keeps its meaning: %s', (_name, text, rejected) => {
    expect(noHome.test(text)).toBe(rejected);
  });

  it.each([
    ['path form', `<string>${homeOf('Users', 'example')}workspace/x</string>`, false],
    ['bare comment', `Replace ${homeOf('Users', 'example').slice(0, -1)} with your home directory`, false],
    ['bare end', homeOf('Users', 'example').slice(0, -1), false],
    ['unrelated paths', '/usr/local/bin/node /opt/homebrew/bin', false],
    ['old lower-case token', homeOf('Users', 'you'), true],
    ['old upper-case token', homeOf('Users', 'YOU'), true],
    ['old bare comment', `Replace ${homeOf('Users', 'you').slice(0, -1)} with your home directory`, true],
    ['prefix', homeOf('Users', 'exampl'), true],
    ['suffix', homeOf('Users', 'examplex'), true],
    ['dot suffix', homeOf('Users', 'example.bak'), true],
    ['dash suffix', homeOf('Users', 'example-2'), true],
    ['Linux home', homeOf('home', 'example'), true],
  ])('the review-daemon placeholder assertion accepts only the exact example token: %s', (_name, text, rejected) => {
    expect(reviewHome.test(text)).toBe(rejected);
  });

  it('the review-daemon template including its install line passes the exact-token assertion', () => {
    const fixture = fixtures.find(({ name }) => name === 'com.we.review-daemon.plist.example');
    const text = readFileSync(fixture.path, 'utf8');
    expect(installCount(text)).toBe(1);
    expect(reviewHome.test(text)).toBe(false);
  });
});
