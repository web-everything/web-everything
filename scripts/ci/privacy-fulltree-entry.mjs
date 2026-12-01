// Standalone: the workflow extracts this file outside the checkout before switching revisions.
import { spawnSync as nativeSpawnSync } from 'node:child_process';
import { devNull } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const SCANNER = 'scripts/privacy-fulltree.mjs';
const SHA = /^[a-f0-9]{40}(?![\s\S])/;
const TREE = /^100(?:644|755) blob [a-f0-9]{40}\tscripts\/privacy-fulltree\.mjs\0(?![\s\S])/;
const succeeded = result => result && !result.error && !result.signal && result.status === 0;

/** Bounded process ports let tests exercise selection without mutating the caller's checkout. */
export function runPrivacyFulltreeEntry(argv, { cwd = process.cwd(), env = process.env,
  node = process.execPath, spawnSync = nativeSpawnSync, log = line => console.error(line) } = {}) {
  const refuse = reason => { log('privacy-fulltree: ' + reason); return 2; };
  const flags = new Map();
  if (!Array.isArray(argv) || argv.length !== 4) return refuse('invalid-arguments');
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i], value = argv[i + 1];
    if (!['--commit', '--trusted'].includes(flag) || flags.has(flag)
      || typeof value !== 'string' || !SHA.test(value)) return refuse('invalid-arguments');
    flags.set(flag, value);
  }
  const C = flags.get('--commit'), T = flags.get('--trusted');
  const gitEnv = Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith('GIT_')));
  Object.assign(gitEnv, { LC_ALL: 'C', GIT_NO_REPLACE_OBJECTS: '1', GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_SYSTEM: devNull, GIT_NO_LAZY_FETCH: '1',
    GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' });
  const attempt = operation => {
    try { return operation(); } catch { return null; }
  };
  const checkout = revision => succeeded(attempt(() => spawnSync('git', ['checkout', '--quiet', '--detach', revision],
    { cwd, env: gitEnv, timeout: 10000, maxBuffer: 4096, killSignal: 'SIGKILL' })));
  const scannerPresent = revision => {
    const result = attempt(() => spawnSync('git', ['ls-tree', '-z', revision, '--', SCANNER],
      { cwd, env: gitEnv, timeout: 10000, maxBuffer: 4096, killSignal: 'SIGKILL' }));
    if (!succeeded(result) || !Buffer.isBuffer(result.stdout) || result.stdout.length > 4096) return null;
    if (!result.stdout.length) return false;
    return TREE.test(result.stdout.toString('latin1')) ? true : null;
  };

  if (!checkout(T)) return refuse('checkout-failed');
  const trustedPresent = scannerPresent(T);
  if (trustedPresent === null) return refuse('scanner-unavailable');
  let selected = T;
  if (!trustedPresent) {
    const candidatePresent = scannerPresent(C);
    if (candidatePresent === null) return refuse('scanner-unavailable');
    if (!candidatePresent) return refuse('scanner-missing');
    if (!checkout(C)) return refuse('checkout-failed');
    selected = C;
    log('privacy-fulltree: bootstrap — scanner not on trusted base, using PR copy');
  }
  const result = attempt(() => spawnSync(node, [SCANNER, '--commit', C, '--trusted', selected],
    { cwd, env: gitEnv, timeout: 2760000, maxBuffer: 4096, killSignal: 'SIGKILL', stdio: 'inherit' }));
  if (!result || result.error || result.signal || ![0, 1, 2].includes(result.status)) return refuse('scanner-failed');
  return result.status;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = runPrivacyFulltreeEntry(process.argv.slice(2));
}
