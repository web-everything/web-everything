import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { createOwnerCache } from '../../daemon-host-owner-cache.mjs';
const [root, time, thisHost] = process.argv.slice(2);
const cache = createOwnerCache({ root, thisHost, wallNow: () => Number(time) });
const sha = 'a'.repeat(40);
await cache.read({ deadline: performance.now() + 15_000, live: async () => {
  appendFileSync(join(root, 'requests'), 'ref\n');
  appendFileSync(join(root, 'requests'), 'contents\n');
  return { ref: { ok: true, status: 200, body: { object: { type: 'commit', sha } } },
    contents: { ok: true, status: 200, body: { type: 'file', encoding: 'base64', content: Buffer.from(thisHost + '\n').toString('base64') } },
    readAt: Number(time), contentsReadAt: Number(time) };
} });
