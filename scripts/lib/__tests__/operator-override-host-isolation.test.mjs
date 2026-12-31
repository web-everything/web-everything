// @vitest-environment node
// Regression: tests must never reach the host's live operator-override store. vitest.setup.ts redirects
// os.userInfo().homedir to a unique, per-test-file temp home, so the default lookup path is a sandbox path.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { operatorOverridesPath, readOperatorOverrides } from '../operator-override-reader.mjs';

const values = {
  'reviewConcurrency.maxLiveReviewRounds': 8,
  'resourceGate.fixCap.ceiling': 12,
  'redTeamQueue.minConcurrent': 8,
};
const seed = home => {
  mkdirSync(join(home, '.claude'), { recursive: true });
  const file = join(home, '.claude', 'operator-overrides.json');
  writeFileSync(file, JSON.stringify(values));
  return file;
};
let decoyHome;
beforeEach(() => { decoyHome = mkdtempSync(join(tmpdir(), 'override-decoy-host-')); });
afterEach(() => rmSync(decoyHome, { recursive: true, force: true }));

describe('host operator-override store isolation under vitest', () => {
  it('names the isolated account home with a cryptographic UUID', () => {
    const prefix = `we-test-home-${process.pid}-`;
    const name = basename(userInfo().homedir);
    expect(name.startsWith(prefix)).toBe(true);
    expect(name.slice(prefix.length)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  it('preloads the same isolated account home in child processes', () => {
    const home = userInfo().homedir;
    expect(process.env.TEST_ACCOUNT_HOME).toBe(home);
    const childHome = execFileSync(process.execPath, ['--input-type=module', '-e',
      "import { userInfo } from 'node:os'; process.stdout.write(userInfo().homedir);",
    ], { encoding: 'utf8', timeout: 5000, maxBuffer: 4096 });
    expect(childHome).toBe(home);
  });
  it('resolves the default store inside a per-file sandbox home, not the account home', () => {
    const path = operatorOverridesPath();
    expect(path.startsWith(join(tmpdir(), 'we-test-home-'))).toBe(true);
    expect(userInfo().homedir).toBe(dirname(dirname(path)));
  });
  it('a host-like store elsewhere (decoy home) is ignored by the default read', () => {
    seed(decoyHome);
    expect(existsSync(operatorOverridesPath())).toBe(false);
    expect(readOperatorOverrides({ log: () => {} })).toEqual({ readable: true, values: {} });
  });
  it('a store at the default lookup path is the sandbox one: it is read, so only this file can populate it', () => {
    // Fail closed BEFORE any write or delete: if the setup override is not in effect (a config with no setupFiles,
    // a test mocking node:os), userInfo().homedir is the REAL account home and this test must not touch it.
    const home = userInfo().homedir;
    expect(home.startsWith(join(tmpdir(), 'we-test-home-'))).toBe(true);
    const sandboxFile = seed(home);
    try {
      expect(sandboxFile).toBe(operatorOverridesPath());
      expect(readOperatorOverrides({ log: () => {} })).toEqual({ readable: true, values });
    } finally { rmSync(sandboxFile, { force: true }); }
    expect(readOperatorOverrides({ log: () => {} })).toEqual({ readable: true, values: {} });
  });
});
