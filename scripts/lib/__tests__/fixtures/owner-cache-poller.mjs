import { appendFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createOwnerCache } from '../../daemon-host-owner-cache.mjs';
const [home, at, thisHost, crash] = process.argv.slice(2);
const cache = createOwnerCache({ home, thisHost, wallNow: () => Number(at), uid: (await stat(home)).uid,
  pid: process.pid, clock: () => performance.now() });
try {
  await cache.read({ deadline: performance.now() + 15_000, live: async () => {
    await appendFile(join(home, 'requests.jsonl'), JSON.stringify({ ref: true }) + '\n');
    if (crash === 'crash') process.exit(9);
    return { ref: { object: { type: 'commit', sha: 'a'.repeat(40) } },
      contents: { type: 'file', encoding: 'base64', content: Buffer.from(thisHost + '\n').toString('base64') }, readAt: Number(at) };
  } });
} catch (error) { console.error(error.message); process.exitCode = 1; }
