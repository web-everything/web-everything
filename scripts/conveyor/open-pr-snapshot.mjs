#!/usr/bin/env node
/** Runner discovery job: keep synchronous gh calls and large JSON off its event loop. */
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { defaultFetchOpenPrs, serializePrsSnapshot } from './open-pr-fetch.mjs';
import { stampRequestOwner } from './reconcile-pass.mjs';
import { isUnderTest } from '../lib/under-test.mjs';

export function writeOpenPrSnapshot({ repo, output }, { fetchOpenPrs = defaultFetchOpenPrs, readRest,
  stampOwner = !isUnderTest(), log = line => console.error(line) } = {}) {
  if (!repo || !output) throw new Error('open-pr-snapshot requires --repo and --output');
  // A service started with a test variable set would hold every request without saying why.
  if (!stampOwner) log('open-pr-snapshot: owner stamp is off (a test variable is set); the passes hold every request in this list');
  const rows = fetchOpenPrs({ repo });
  // The passes plan from this file, so each row says whose request it is. Under test the rows are the test's own.
  const prs = stampOwner ? stampRequestOwner(rows, { repo, readRest }) : rows;
  writeFileSync(output, serializePrsSnapshot(prs), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const arg = name => process.argv.slice(2).find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3);
    writeOpenPrSnapshot({ repo: arg('repo'), output: arg('output') });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
