/** PR #7576: a supported ten-minute child timeout must not hold all fixes on an empty repo. */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../', import.meta.url));

export function probe(checkout = root) {
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { deepStrictEqual, strictEqual } from 'node:assert';
    import { join } from 'node:path';
    import { pathToFileURL } from 'node:url';
    const { readBouncedListing, runOrphanFixRoundPass } = await import(
      pathToFileURL(join(process.argv[1], 'scripts/conveyor/orphan-fix-round.mjs')));
    const slug = 'org/empty';
    const requests = [];
    const exec = (command, args, options) => {
      requests.push({ command, args, timeout: options.timeout });
      return '[]';
    };
    const scan = await runOrphanFixRoundPass({
      repos: [{ key: 'fixture', slug }], env: {}, nowMs: 0, now: () => 0, deadlineAt: 300000,
      listBounced: (repo, input) => readBouncedListing(repo, { ...input, exec, now: () => 0, deadlineAt: 300000 }),
      isOwned: () => { throw new Error('empty repository must not read claims'); },
      readComments: () => { throw new Error('empty repository must not read comments'); },
    });
    strictEqual(scan.complete, true, 'supported timeout override must permit a complete scan: ' + scan.reason);
    deepStrictEqual(scan.rows, [], 'empty complete listing must not hold ordinary fixes');
    strictEqual(scan.repoCursors, null, 'successful listing must not leave a retry cursor');
    strictEqual(requests.length, 1, 'empty repository must issue one request');
    strictEqual(requests[0].timeout, 300000, 'child must use the effective deadline');

    // The listing cap is shared across pages, including when no pass deadline is supplied.
    let time = 0;
    const budgets = [];
    const listing = readBouncedListing(slug, { now: () => time, exec: (_cmd, _args, opts) => {
      budgets.push(opts.timeout);
      time += 150000;
      return JSON.stringify(Array.from({ length: 100 }, (_, i) => ({
        number: 301 - budgets.length * 100 - i, labels: [], head: { sha: 'a'.repeat(40) }, draft: false,
      })));
    } });
    strictEqual(listing.reason, 'listing-deadline', 'override must not extend the listing cap');
    strictEqual(listing.complete, false, 'deadline-cut listing must remain incomplete');
    deepStrictEqual(budgets, [300000, 150000], 'pages must share the capped budget');
    deepStrictEqual(listing.continuation, { repo: slug, page: 3, attempt: 1 });
    const resumed = readBouncedListing(slug, { continuation: listing.continuation, exec, now: () => time });
    strictEqual(resumed.complete, true, 'retry must accept the same supported override');
    strictEqual(requests[1].timeout, 300000, 'retry gets a fresh bounded budget');
  `, checkout], { env: { ...process.env, WE_CHILD_TIMEOUT_MS: '600000' },
    encoding: 'utf8', timeout: 15_000, maxBuffer: 1024 * 1024 });
  return { violations: child.status === 0 ? [] : [
    `orphan listing timeout replay failed: ${child.error?.message ?? child.stderr ?? child.signal ?? child.status}`,
  ] };
}

export default {
  id: 'orphan-list-child-timeout-override',
  title: 'supported child timeout override blocks orphan listing and holds ordinary fixes',
  card: 'PR #7576',
  fixedBy: { sha: 'pending', where: 'lane/orphan-list-incomplete', paths: ['scripts/conveyor/orphan-fix-round.mjs'] },
  fixPresent: checkout => probe(checkout).violations.length === 0,
  run: () => probe(),
  judge: report => report.violations,
};
