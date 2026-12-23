#!/usr/bin/env node
// Puts the exact pnpm of this repository on PATH in CI. Version: package.json#packageManager. Hash: the first
// document of pnpm-lock.yaml. Node builtins only, because it runs before any install. No cache, no retry, no fallback.
// It first refuses everything that could make pnpm load code or loosen its rules: --ignore-scripts does not stop a pnpmfile.
import { createHash } from 'node:crypto';
import { appendFileSync, chmodSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

const PLATFORMS = { 'linux-x64': 'linux-x64', 'linux-arm64': 'linux-arm64', 'darwin-arm64': 'darwin-arm64' };
// The whole of pnpm-workspace.yaml. A new setting or build script changes this list too, and scripts/ is always reviewed.
export const WORKSPACE = ['virtualStoreType: global', 'minimumReleaseAge: 1440', 'minimumReleaseAgeIgnoreMissingTime: false',
  'verifyDepsBeforeRun: false', 'allowBuilds:', '  "@parcel/watcher": true', '  "@swc/core": true', '  esbuild: true',
  '  lmdb: true', '  msgpackr-extract: true', '  sharp: true', '  workerd: true'];

const ownDocument = (lock) => {
  const documents = lock.split(/^---$/m);
  if (documents.length !== 3 || documents[0].trim() !== '') throw new Error('pnpm-lock.yaml must have exactly two parts');
  return documents[1];
};

export function checkRepository({ names, manifest, workspace, lock }) {
  const bad = names.find((name) => /^\.?pnpmfile\b/i.test(name) || /^\.npmrc$/i.test(name));
  if (bad) throw new Error(`${bad} is not allowed: it can change what an install runs or loads`);
  const fields = JSON.parse(manifest);
  if (Object.hasOwn(fields, 'pnpm')) throw new Error('package.json: the "pnpm" field is not allowed');
  const engine = fields.devEngines?.packageManager;
  if (engine !== undefined && !(engine?.name === 'pnpm' && engine.onFail === 'error')) throw new Error('package.json: devEngines.packageManager must be pnpm with onFail "error"');
  if (workspace.trimEnd() !== WORKSPACE.join('\n')) throw new Error('pnpm-workspace.yaml differs from the list in setup-pnpm.mjs');
  if (ownDocument(lock).split('\n').filter((l) => /configDependencies/.test(l)).join() !== '    configDependencies: {}'
    || /pnpmfileChecksum|configDependencies/.test(lock.split(/^---$/m)[2])) throw new Error('pnpm-lock.yaml: config dependencies and pnpmfiles are not allowed');
}

export function pinnedPnpm({ manifest, lock, platform }) {
  const version = /^pnpm@(\d+\.\d+\.\d+)$/.exec(JSON.parse(manifest).packageManager ?? '')?.[1];
  if (!version) throw new Error('package.json: packageManager must be pnpm@<exact version>');
  const target = Object.hasOwn(PLATFORMS, platform) ? PLATFORMS[platform] : null;
  if (!target) throw new Error(`no pnpm for ${platform}`);
  const own = ownDocument(lock);
  const line = `  '@pnpm/exe.${target}@${version}':\n    resolution: {integrity: sha512-`;
  const at = own.indexOf(line);
  if (at < 0 || own.indexOf(line, at + 1) >= 0) throw new Error(`pnpm-lock.yaml holds no single hash for pnpm ${version} on ${target}`);
  const hash = /^[A-Za-z0-9+/]{86}==(?=\})/.exec(own.slice(at + line.length))?.[0];
  if (!hash) throw new Error('pnpm-lock.yaml: unreadable pnpm hash');
  return { version, hash, url: `https://registry.npmjs.org/@pnpm/exe.${target}/-/exe.${target}-${version}.tgz` };
}

export function verified(bytes, hash) {
  const got = createHash('sha512').update(bytes).digest('base64');
  if (got !== hash) throw new Error(`pnpm download does not match pnpm-lock.yaml (got sha512-${got})`);
  return bytes;
}

async function main(root, platform) {
  const { GITHUB_ACTIONS, GITHUB_PATH, GITHUB_ENV, RUNNER_TEMP } = process.env;
  if (GITHUB_ACTIONS && !(GITHUB_PATH && GITHUB_ENV)) throw new Error('GITHUB_PATH or GITHUB_ENV is missing');
  // npm ci empties node_modules, pnpm keeps what it finds there; on a runner it can only come from a commit.
  if (GITHUB_ACTIONS && readdirSync(root).includes('node_modules')) throw new Error('node_modules exists before the install');
  const text = (name) => readFileSync(join(root, name), 'utf8');
  const manifest = text('package.json'), lock = text('pnpm-lock.yaml');
  checkRepository({ names: readdirSync(root), manifest, workspace: text('pnpm-workspace.yaml'), lock });
  const pin = pinnedPnpm({ manifest, lock, platform });
  const response = await fetch(pin.url, { redirect: 'error', signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`pnpm download: HTTP ${response.status}`);
  const bytes = verified(Buffer.from(await response.arrayBuffer()), pin.hash);
  const dir = mkdtempSync(join(RUNNER_TEMP || tmpdir(), 'pnpm-'));
  writeFileSync(join(dir, 'pnpm.tgz'), bytes);
  execFileSync('tar', ['-xzf', join(dir, 'pnpm.tgz'), '-C', dir, 'package/pnpm']);
  const bin = join(dir, 'package');
  chmodSync(join(bin, 'pnpm'), 0o755);
  // On a runner every job has its own packages, so a store shared between folders brings nothing there.
  if (GITHUB_ENV) appendFileSync(GITHUB_ENV, 'PNPM_CONFIG_VIRTUAL_STORE_TYPE=project\n');
  if (GITHUB_PATH) appendFileSync(GITHUB_PATH, `${bin}\n`);
  console.log(`pnpm ${pin.version} ${platform} sha512 ok ${bin}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv[2] ?? '.', process.argv[3] ?? `${process.platform}-${process.arch}`);
}
