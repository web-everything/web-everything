import { join, relative, resolve } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';

// Mutable configuration is fixture-owned; immutable source data must retain its real schema.
export function policyReadKind(path, sourceRoot) {
  const name = resolve(path instanceof NodeURL ? fileURLToPath(path) : String(path));
  if (['scripts/lib/review-policy.contract.json', 'scripts/lib/dispatch-routing-policy.json', 'scripts/lib/card-batch-policy.json',
    'scripts/lib/swept-repos.json', 'scripts/settings/provider-capacity.json', 'schemas/worker-result.v1.json']
    .some(file => name === join(sourceRoot, file))) return 'source';
  if (name.startsWith(join(sourceRoot, 'scripts/settings') + '/') && name.endsWith('.json')
    || /^scripts\/(?:[a-z]+-)+settings\.json$/.test(relative(sourceRoot, name))
    || ['scripts/lib/delivery-platform-preferences.json', 'scripts/lib/delivery-priority-settings.json']
      .some(file => name === join(sourceRoot, file))
    || /\/\.claude\/(?:platform-preferences|operator-overrides)\.json$/.test(name)) return 'configuration';
  return null;
}

export const PROCESS_METHODS = ['exec', 'execSync', 'execFile', 'execFileSync', 'spawn', 'spawnSync'];
