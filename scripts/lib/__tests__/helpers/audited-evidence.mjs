/** Test-only IO adapter: the production gate always reads the trusted tool settings. */
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

const restores = [];
export function installReadyEvidenceFixture(readyRecordPath) {
  const read = fs.readFileSync;
  const reader = (path, ...args) => {
    if (String(path).endsWith('/settings/prototype-load.json')) {
      const settings = JSON.parse(read(path, 'utf8'));
      const text = JSON.stringify({ ...settings, readyRecordPath });
      return args[0] === 'utf8' ? text : Buffer.from(text);
    }
    return read(path, ...args);
  };
  fs.readFileSync = reader;
  syncBuiltinESMExports();
  const restore = () => { fs.readFileSync = read; syncBuiltinESMExports(); };
  restores.push(restore);
  return restore;
}

export function restoreReadyEvidenceFixtures() {
  restores.splice(0).reverse().forEach(restore => restore());
}
