/** Isolate native Node subprocess account-home readers as well as HOME readers. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const nodeHomePreload = `const os = require('node:os');
const { syncBuiltinESMExports } = require('node:module');
os.userInfo = () => ({ uid: 1000, gid: 1000, username: 'fixture',
  homedir: process.env.HOME, shell: '/bin/sh' });
syncBuiltinESMExports();
`;

export function nodeHomeEnv(home, env = process.env) {
  const preload = join(home, 'node-home.cjs');
  writeFileSync(preload, nodeHomePreload);
  return { ...env, HOME: home,
    NODE_OPTIONS: [env.NODE_OPTIONS, '--require ' + JSON.stringify(preload)].filter(Boolean).join(' ') };
}
