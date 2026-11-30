#!/usr/bin/env node
/** Only writer for PRE-ENQUEUE-CONDITION-GATE-1; no PR text can release these holds. */
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { repoIdentity } from '../lib/card-group.mjs';
import { CONSTELLATION_REPOS } from '../lib/constellation-repos.mjs';
import { withFileLock, writeJsonAtomic } from '../lib/atomic-json-file.mjs';
import { execFileSyncThrottled } from '../lib/gh-throttle.mjs';
import { resolveEnqueueConditionsDir, enqueueConditionsPath, readEnqueueConditions,
  validateEnqueueConditions, MAX_ENQUEUE_CONDITION_BYTES } from '../lib/enqueue-conditions.mjs';

const FLAGS = { add: ['repo', 'pr', 'id', 'text'], satisfy: ['repo', 'pr', 'id', 'head', 'attest'],
  clear: ['repo', 'pr', 'id', 'reason'], list: ['repo', 'pr'] };
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const singleLine = error => String(error?.message ?? error).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 300);
export function main(argv, { env = process.env, dir = resolveEnqueueConditionsDir(env),
  exec = execFileSyncThrottled, now = () => new Date().toISOString(), lock = withFileLock,
  write = writeJsonAtomic, stdout = line => process.stdout.write(`${line}\n`),
  stderr = line => process.stderr.write(`${line}\n`) } = {}) {
  try {
    const [command, ...args] = argv, flags = {};
    if (!Object.hasOwn(FLAGS, command)) throw new Error('bad or missing command: add, satisfy, clear, list');
    for (let i = 0; i < args.length; i += 2) {
      const flag = args[i].slice(2), value = args[i + 1];
      if (!args[i].startsWith('--') || !FLAGS[command].includes(flag) || Object.hasOwn(flags, flag)
        || typeof value !== 'string' || !value.trim()) throw new Error('bad, duplicate or missing flag');
      flags[flag] = value;
    }
    const repo = repoIdentity(flags.repo);
    if (repo !== CONSTELLATION_REPOS.we.slug) throw new Error(`not enforced for ${repo}: its drain merges directly`);
    if (FLAGS[command].some(k => !Object.hasOwn(flags, k))) throw new Error('bad or missing flag');
    if (!/^[1-9][0-9]*(?![\s\S])/.test(flags.pr) || !Number.isSafeInteger(Number(flags.pr))) throw new Error('invalid PR number');
    const pr = Number(flags.pr);
    if (dir === null) throw new Error('condition directory unavailable; set WE_ENQUEUE_CONDITIONS_DIR');
    const file = enqueueConditionsPath(dir, repo, pr);
    const read = () => {
      const store = readEnqueueConditions(dir, repo, pr);
      if (store.unreadable) throw new Error(`conditions unreadable: ${store.unreadable}; operator must repair or remove the file`);
      return { version: 1, repo, pr, ...store };
    };
    if (command === 'list') { stdout(JSON.stringify(read(), null, 2)); return 0; }
    // Input validation precedes locking and all GitHub IO, even when an id is absent.
    const sample = { id: flags.id, text: command === 'add' ? flags.text : 'condition', setAt: now(), satisfied: {} };
    if (command === 'clear') sample.cleared = { reason: flags.reason, at: now() };
    if (command === 'satisfy') {
      if (!/^[0-9a-f]{40}(?![\s\S])/i.test(flags.head)) throw new Error('invalid head');
      sample.satisfied[flags.head.toLowerCase()] = { note: flags.attest, at: now() };
    }
    const inputInvalid = validateEnqueueConditions({ version: 1, repo, pr, conditions: [sample] }, repo, pr);
    if (inputInvalid) throw new Error(inputInvalid);
    mkdirSync(dir, { recursive: true });
    return lock(file + '.lock', () => {
      const store = read(), entry = store.conditions.find(c => c.id === flags.id);
      if (command === 'add') {
        if (entry) throw new Error('condition id already exists (including cleared ids)');
        store.conditions.push(sample);
      } else {
        if (!entry || entry.cleared) throw new Error('unknown or cleared condition id');
        if (command === 'satisfy') {
          let live;
          try { live = JSON.parse(exec('gh', ['api', `repos/${repo}/pulls/${pr}`], {
            encoding: 'utf8', timeout: 30000, maxBuffer: 65536, stdio: ['ignore', 'pipe', 'pipe'] })); }
          catch (error) { stderr(`live-head check refused: ${singleLine(error)}`); return 3; }
          if (live?.state !== 'open' || typeof live?.head?.sha !== 'string' || live.head.sha.toLowerCase() !== flags.head.toLowerCase()) {
            stderr('live-head check refused: PR must be open at the attested head'); return 3;
          }
          entry.satisfied[flags.head.toLowerCase()] = { note: flags.attest, at: now() };
        } else entry.cleared = { reason: flags.reason, at: now() };
      }
      const invalid = validateEnqueueConditions(store, repo, pr);
      if (invalid) throw new Error(invalid);
      if (Buffer.byteLength(`${JSON.stringify(store, null, 2)}\n`) > MAX_ENQUEUE_CONDITION_BYTES)
        throw new Error('result exceeds 64 KiB; operator must remove a merged PR file or retire this hold manually');
      write(file, store);
      if (command === 'add') {
        let queued;
        try {
          const [owner, name] = repo.split('/');
          const response = JSON.parse(exec('gh', ['api', 'graphql', '-f',
            'query=query($owner:String!,$name:String!,$pr:Int!){repository(owner:$owner,name:$name){pullRequest(number:$pr){mergeQueueEntry{id}}}}',
            '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `pr=${pr}`], {
            encoding: 'utf8', timeout: 30000, maxBuffer: 65536, stdio: ['ignore', 'pipe', 'pipe'] }));
          const pull = response?.data?.repository?.pullRequest;
          if (!object(response) || Object.hasOwn(response, 'errors') || !object(pull) || !Object.hasOwn(pull, 'mergeQueueEntry')
            || (pull.mergeQueueEntry !== null && (!object(pull.mergeQueueEntry) || typeof pull.mergeQueueEntry.id !== 'string' || !pull.mergeQueueEntry.id)))
            throw new Error('incomplete queue response');
          queued = pull.mergeQueueEntry !== null;
        } catch (error) { stderr(`queue state unknown: ${singleLine(error)}; condition stays written; operator must inspect the queue`); return 4; }
        if (queued) { stderr(`WARNING: #${pr} is already in the merge queue; this condition does not dequeue it`); return 4; }
      }
      stdout(`${command}: #${pr} ${flags.id}`); return 0;
    }, { timeoutMs: 5000 });
  } catch (error) { stderr(`enqueue-condition refused: ${singleLine(error)}`); return 2; }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
