import os from 'node:os';
import { syncBuiltinESMExports } from 'node:module';
import { installLiveWriteFence } from './live-write-fence.mjs';

// Capture real roots for the write fence before redirecting account-derived reads.
installLiveWriteFence();
if (process.env.WE_TEST_ACCOUNT_HOME) {
  const userInfo = os.userInfo.bind(os);
  os.userInfo = (...args) => ({ ...userInfo(...args), homedir: process.env.WE_TEST_ACCOUNT_HOME });
  syncBuiltinESMExports();
}
