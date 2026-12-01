// @vitest-environment node
// @repo-scanning-test scope=full — counts and required daemon names need the full template set; mutations use temporary fixtures.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readdirSync, readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { heapCapArgs } from '../../../scripts/lib/node-heap-cap.mjs';
import { scanText, loadAllowlist } from '../../../scripts/lib/privacy-terms.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const templates = ['', 'launchd'].flatMap((subdir) =>
  readdirSync(join(root, subdir)).filter((name) => /^com\.we\..*\.plist\.example$/.test(name))
    .map((name) => ({ name, text: readFileSync(join(root, subdir, name), 'utf8') })));
const environment = (text) => text.match(/<key>EnvironmentVariables<\/key>\s*<dict>([\s\S]*?)<\/dict>/)?.[1] ?? '';
const envFor = (name) => environment(templates.find((template) => template.name === name)?.text ?? '');

describe('template home privacy (R971)', () => {
  const homeOf = (root, name) => ['', root, name, ''].join('/');
  const homeTokens = (text) => [...text.matchAll(/\/(?:Users|home)\/([A-Za-z0-9._-]+)/g)].map(([, token]) => token);
  const onlyExample = (text) => homeTokens(text).every((token) => token === 'example');
  const installLine = 'Replace /Users/example with your home directory in every path before copying (it is a placeholder, like the App values).';
  const installCount = (text) => text.split('\n').filter((line) => line.trim() === installLine).length;
  const launchdNames = [
    'build-dispatch-daemon', 'conveyor-pass-daemon.advisory-label-sweep-we',
    'conveyor-pass-daemon.ci-red-recovery-watch-we', 'conveyor-pass-daemon.load-flake-reverify',
    'dispatcher', 'fix-dispatch-daemon', 'health-watch', 'heavy-run-sample',
    'resource-sampler', 'review-daemon', 'verify-daemon',
  ].map((name) => `com.we.${name}.plist.example`);
  const probePaths = ['skills-src/conveyor/launchd/com.we.probe.plist.example',
    '.claude/skills/conveyor/launchd/com.we.probe.plist.example'];
  let fixtureRoot;
  let policyText;
  const fixtureText = (name) => readFileSync(join(fixtureRoot, name), 'utf8');

  beforeAll(() => {
    // The registered scan supplies committed inputs; each test reads an isolated snapshot,
    // independent of cwd, installed skills, daemon state and host command execution.
    fixtureRoot = mkdtempSync(join(tmpdir(), 'launchd-template-privacy-'));
    mkdirSync(join(fixtureRoot, 'templates'));
    for (const { name, text } of templates) writeFileSync(join(fixtureRoot, 'templates', name), text);
    writeFileSync(join(fixtureRoot, 'policy.json'), readFileSync(new URL('../../../scripts/settings/privacy-terms-allowlist.json', import.meta.url)));
    policyText = fixtureText('policy.json');
  });
  afterAll(() => { if (fixtureRoot) rmSync(fixtureRoot, { recursive: true, force: true }); });

  it('every template uses only the /Users/example placeholder home', () => {
    for (const { name } of templates) expect(onlyExample(fixtureText(join('templates', name))), name).toBe(true);
  });

  it('captures the bare-home comment as one bounded example token', () => {
    const comment = `Replace ${homeOf('Users', 'example').slice(0, -1)} with your home directory`;
    writeFileSync(join(fixtureRoot, 'bare-home.txt'), comment);
    expect(homeTokens(fixtureText('bare-home.txt'))).toEqual(['example']);
  });

  it.each([['old placeholder', 'you'], ['upper-case placeholder', 'YOU'], ['one-character change', 'exampl' + 'a']])(
    'rejects the %s home token', (_label, token) => {
      expect(onlyExample(`<string>${homeOf('Users', token)}workspace/x</string>`)).toBe(false);
    });

  it('accepts a template with no home path and zero matches', () => {
    const text = '<string>/usr/local/bin/node</string>';
    expect(homeTokens(text)).toEqual([]);
    expect(onlyExample(text)).toBe(true);
  });

  it('the old you placeholder in a template still flags: no template exemption', () => {
    const allowlist = loadAllowlist(policyText);
    for (const path of probePaths) {
      const oldLine = `<string>${homeOf('Users', 'you')}workspace/x.log</string>`;
      const findings = scanText(oldLine, { path, allowlist });
      expect(findings).toHaveLength(1);
      expect(findings[0].pattern).toBe('home-path');
      const exampleLine = `<string>${homeOf('Users', 'example')}workspace/x.log</string>`;
      expect(scanText(exampleLine, { path, allowlist })).toEqual([]);
    }
  });

  it.each(probePaths)('refuses even valid allowlist digests for template path %s', (path) => {
    const sha256 = (text) => createHash('sha256').update(text).digest('hex');
    const matchText = homeOf('Users', 'you').slice(0, -1);
    const line = `<string>${matchText}/workspace/x.log</string>`;
    const policy = JSON.parse(policyText);
    policy.entries.push({ path, pattern: 'home-path', matchText, matchSha256: sha256(matchText),
      lineSha256: sha256(line), reason: 'Synthetic template exemption refusal fixture' });
    expect(() => loadAllowlist(JSON.stringify(policy))).toThrow(/Invalid privacy allowlist entry/);
  });

  it('each launchd/ template carries the install line exactly once', () => {
    for (const name of launchdNames) expect(installCount(fixtureText(join('templates', name))), name).toBe(1);
  });

  it('rejects a duplicated install line in a temporary template', () => {
    const text = fixtureText(join('templates', launchdNames[0]));
    writeFileSync(join(fixtureRoot, 'duplicated.plist.example'), text.replace(installLine, `${installLine}\n${installLine}`));
    expect(installCount(fixtureText('duplicated.plist.example'))).not.toBe(1);
  });

  it.each([
    ['Users root', `x ${homeOf('Users', 'example')} y`, true],
    ['home root', `x ${homeOf('home', 'example')} y`, true],
    ['node binary', '/usr/local/bin/node', false], ['Homebrew', '/opt/homebrew/bin', false],
    ['relative names', 'Users/home', false],
  ])('the no-home-path assertion keeps its meaning: %s', (_label, text, rejected) => {
    expect(/\/(?:Users|home)\//.test(text)).toBe(rejected);
  });

  it.each([
    ['example path', `<string>${homeOf('Users', 'example')}workspace/x</string>`, false],
    ['bare example comment', `Replace ${homeOf('Users', 'example').slice(0, -1)} with your home directory`, false],
    ['bare example at end', homeOf('Users', 'example').slice(0, -1), false],
    ['unrelated binaries', '/usr/local/bin/node /opt/homebrew/bin', false],
    ['old placeholder', homeOf('Users', 'you'), true], ['upper-case placeholder', homeOf('Users', 'YOU'), true],
    ['bare old placeholder', `Replace ${homeOf('Users', 'you').slice(0, -1)} with your home directory`, true],
    ['prefix', homeOf('Users', 'exampl'), true], ['suffix', homeOf('Users', 'examplex'), true],
    ['dot suffix', homeOf('Users', 'example.bak'), true], ['dash suffix', homeOf('Users', 'example-2'), true],
    ['Linux home', homeOf('home', 'example'), true],
  ])('the review-daemon placeholder assertion accepts only the exact example token: %s', (_label, text, rejected) => {
    const pattern = /\/Users\/(?!example(?![A-Za-z0-9._-]))|\/home\//;
    if (rejected) expect(text).toMatch(pattern);
    else expect(text).not.toMatch(pattern);
  });
});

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
