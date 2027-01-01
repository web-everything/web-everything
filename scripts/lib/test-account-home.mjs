/**
 * test-account-home.mjs — test runs only (preloaded into child node processes by `vitest.setup.ts`): a process started
 * by a test reads the account home the test run names, never the host's. So it never reads a setting file kept there
 * or runs a command named in one. Without the variable nothing changes.
 */
import os from 'node:os';
import { syncBuiltinESMExports } from 'node:module';

const home = process.env.TEST_ACCOUNT_HOME;
if (home) {
  const real = os.userInfo.bind(os);
  os.userInfo = (...args) => ({ ...real(...args), homedir: home });
  syncBuiltinESMExports();
}
