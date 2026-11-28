/** Append-only, revoke-only repair of the waiver request log; never edits historical evidence. */
import nodeFs from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { withLedgerAppendLock } from '../lib/ledger-append-lock.mjs';
import { scanWaiverRequests, strictRef, waiverRequestPath } from './ruled-weakened-store.mjs';
import { op } from './registry.mjs';
import { effect } from './step-kinds.mjs';

export const WAIVER_LOG_REPAIR_OP = 'waiver-log-repair';
export const WAIVER_LOG_REPAIR_EFFECT = 'waiver-log.append';

export function waiverLogRepairOperation() {
  return op(WAIVER_LOG_REPAIR_OP, {
    input: {
      withdraw: { type: 'boolean', required: false },
      ref: { type: 'string', required: false },
      sha: { type: 'string', required: false },
      line: { type: 'number', required: false },
      'expect-sha256': { type: 'string', required: false },
    },
    append: effect({ reads: ['input'], effects: ({ input }) => [
      { type: WAIVER_LOG_REPAIR_EFFECT, payload: input },
    ] }),
  });
}

export function writeWaiverLog(input, {
  env = process.env, io = nodeFs, now = () => new Date(), lockOptions = {},
} = {}) {
  const withdrawal = input.withdraw === true;
  const keys = withdrawal ? ['withdraw', 'ref', 'sha'] : ['line', 'expect-sha256'];
  if (Object.keys(input).length !== keys.length || !keys.every(key => Object.hasOwn(input, key))) {
    throw Error('Pass only --withdraw --ref --sha, or --line --expect-sha256');
  }
  if (withdrawal) {
    if (strictRef(input.ref) !== input.ref || typeof input.ref !== 'string'
      || input.ref.startsWith('refs/heads/') || typeof input.sha !== 'string'
      || input.sha.length !== 40 || !/^[a-f0-9]{40}$/.test(input.sha)) {
      throw Error('Withdrawal requires a canonical bare ref and exact lowercase 40-hex sha');
    }
  } else if (!Number.isSafeInteger(input.line) || input.line < 1
    || typeof input['expect-sha256'] !== 'string' || input['expect-sha256'].length !== 64
    || !/^[a-f0-9]{64}$/.test(input['expect-sha256'])) {
    throw Error('Repair requires a positive line and exact sha256');
  }
  const path = waiverRequestPath(env);
  // A canonical parent gives all checkout lanes the same lock even when the log inode changes.
  const parent = io.realpathSync(dirname(path));
  return withLedgerAppendLock(join(parent, basename(path)), () => {
    const body = String(io.readFileSync(path, 'utf8'));
    const records = scanWaiverRequests(body);
    let marker = { ruling: 'WITHDRAWN', ref: input.ref, sha: input.sha };
    if (!withdrawal) {
      const target = records.find(record => record.line === input.line);
      if (!target || !['C', 'D'].includes(target.class) || target.repaired) {
        throw Error('Repair requires an unrepaired class C/D span first line; inspect the current log and retry');
      }
      if (target.sha256 !== input['expect-sha256']) throw Error('Repair refused: stale sha256; inspect the current log and retry');
      marker = { ruling: 'WITHDRAWN', ref: target.class === 'C' ? target.ref : '*', sha: '*',
        repair: { line: target.line, sha256: target.sha256 } };
    }
    marker.at = new Date(now()).toISOString();
    const separator = body.length && !body.endsWith('\n') ? '\n' : '';
    io.appendFileSync(path, `${separator}${JSON.stringify(marker)}\n`, { encoding: 'utf8', flag: 'a' });
    return marker;
  }, { dir: parent, ...lockOptions });
}
