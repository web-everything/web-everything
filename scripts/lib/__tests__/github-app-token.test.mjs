/**
 * @file scripts/lib/__tests__/github-app-token.test.mjs
 * @description Unit proof of xs5drwb's GitHub App token minting utility. `buildAppJwt` is verified against a
 *   REAL fixture RSA keypair (generated once, in-process, at test-file load — never a real App's key) so the
 *   signature is checked with `crypto.verify`, not just asserted to be "some string". `mintInstallationToken`
 *   is exercised entirely over injected fakes — no real fs, no real network.
 */
import {
  SYNTHETIC_APP_ID,
  SYNTHETIC_GATE_APP_ID,
  SYNTHETIC_JWT_APP_ID,
  SYNTHETIC_RETIRED_INSTALLATION_ID,
} from './fixtures/synthetic-github-ids.mjs';
import { describe, it, expect, vi } from 'vitest';
import { generateKeyPairSync, verify as cryptoVerify } from 'node:crypto';
import { scanText } from '../privacy-terms.mjs';
import {
  buildAppJwt, mintInstallationToken, defaultSign, MAX_JWT_LIFETIME_SECONDS, CLOCK_DRIFT_TOLERANCE_SECONDS,
  getInstallationInfo,
} from '../github-app-token.mjs';

const FAKE_PEM_PATH = '/fake/path/key.pem';
const fakePemReader = () => vi.fn(() => 'fake-pem-contents');

describe('shared synthetic GitHub identity fixtures', () => {
  it('keeps App and installation fixtures distinct, numeric and detectable', async () => {
    const { SYNTHETIC_APP_ID, SYNTHETIC_INSTALLATION_ID } = await import('./fixtures/synthetic-github-ids.mjs');
    for (const id of [SYNTHETIC_APP_ID, SYNTHETIC_INSTALLATION_ID]) {
      expect(Number.isSafeInteger(id)).toBe(true);
      expect(id).toBeGreaterThan(0);
    }
    expect(SYNTHETIC_APP_ID).not.toBe(SYNTHETIC_INSTALLATION_ID);
    const content = JSON.stringify({ appId: SYNTHETIC_APP_ID, installationId: SYNTHETIC_INSTALLATION_ID });
    expect(scanText(content, { path: 'fixtures/identity.json', operatorUsername: '' })
      .map(hit => hit.pattern)).toEqual(['account-id', 'account-id']);
  });
});

// A fixture keypair, generated once for this test file — NOT a real GitHub App's key, never written to disk.
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs1', format: 'pem' });
const PUB_PEM = publicKey.export({ type: 'pkcs1', format: 'pem' });

function decodeJwt(jwt) {
  const [h, p, s] = jwt.split('.');
  return {
    header: JSON.parse(Buffer.from(h, 'base64url').toString('utf8')),
    payload: JSON.parse(Buffer.from(p, 'base64url').toString('utf8')),
    signingInput: `${h}.${p}`,
    signature: s,
  };
}

describe('buildAppJwt — pure, verified against a real fixture keypair', () => {
  it('produces a JWT whose signature genuinely verifies against the matching public key', () => {
    const jwt = buildAppJwt({ appId: String(SYNTHETIC_JWT_APP_ID), privateKeyPem: PEM, now: 1_700_000_000_000 });
    const { signingInput, signature } = decodeJwt(jwt);
    const ok = cryptoVerify(
      'RSA-SHA256',
      Buffer.from(signingInput),
      PUB_PEM,
      Buffer.from(signature, 'base64url'),
    );
    expect(ok).toBe(true);
  });

  it('a signature verified against the WRONG public key fails — proves the check above is not a tautology', () => {
    const { publicKey: otherPub } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwt = buildAppJwt({ appId: String(SYNTHETIC_JWT_APP_ID), privateKeyPem: PEM, now: 1_700_000_000_000 });
    const { signingInput, signature } = decodeJwt(jwt);
    const ok = cryptoVerify(
      'RSA-SHA256',
      Buffer.from(signingInput),
      otherPub.export({ type: 'pkcs1', format: 'pem' }),
      Buffer.from(signature, 'base64url'),
    );
    expect(ok).toBe(false);
  });

  it('header is alg:RS256, typ:JWT', () => {
    const jwt = buildAppJwt({ appId: String(SYNTHETIC_APP_ID), privateKeyPem: PEM, now: 1_700_000_000_000 });
    expect(decodeJwt(jwt).header).toEqual({ alg: 'RS256', typ: 'JWT' });
  });

  it('iss is the appId, passed through unchanged (works for either the numeric App ID or the newer Client ID form)', () => {
    expect(decodeJwt(buildAppJwt({ appId: SYNTHETIC_GATE_APP_ID, privateKeyPem: PEM, now: 0 })).payload.iss).toBe(SYNTHETIC_GATE_APP_ID);
    expect(decodeJwt(buildAppJwt({ appId: 'Iv23lixf1FHpAeZCuXOL', privateKeyPem: PEM, now: 0 })).payload.iss).toBe('Iv23lixf1FHpAeZCuXOL');
  });

  it('iat is backdated exactly CLOCK_DRIFT_TOLERANCE_SECONDS — GitHub\'s own recommended clock-drift tolerance', () => {
    const now = 1_700_000_000_000;
    const { payload } = decodeJwt(buildAppJwt({ appId: String(SYNTHETIC_APP_ID), privateKeyPem: PEM, now }));
    expect(payload.iat).toBe(Math.floor(now / 1000) - CLOCK_DRIFT_TOLERANCE_SECONDS);
  });

  it('exp is iat + MAX_JWT_LIFETIME_SECONDS — GitHub\'s own documented maximum, never exceeded', () => {
    const { payload } = decodeJwt(buildAppJwt({ appId: String(SYNTHETIC_APP_ID), privateKeyPem: PEM, now: 1_700_000_000_000 }));
    expect(payload.exp - payload.iat).toBe(MAX_JWT_LIFETIME_SECONDS);
    expect(MAX_JWT_LIFETIME_SECONDS).toBe(600);
    expect(CLOCK_DRIFT_TOLERANCE_SECONDS).toBe(60);
  });

  it('the injected sign function receives exactly the signing input and the pem, nothing else', () => {
    const sign = vi.fn(() => 'fake-sig');
    const jwt = buildAppJwt({ appId: String(SYNTHETIC_APP_ID), privateKeyPem: PEM, now: 0, sign });
    expect(sign).toHaveBeenCalledTimes(1);
    const [signingInput, pem] = sign.mock.calls[0];
    expect(pem).toBe(PEM);
    expect(jwt).toBe(`${signingInput}.fake-sig`);
  });

  it('refuses a missing appId or privateKeyPem', () => {
    expect(() => buildAppJwt({ privateKeyPem: PEM })).toThrow(/appId is required/);
    expect(() => buildAppJwt({ appId: String(SYNTHETIC_APP_ID) })).toThrow(/privateKeyPem is required/);
  });
});

describe('defaultSign', () => {
  it('is what buildAppJwt uses by default — a real RS256 signature, not a stub', () => {
    const signingInput = 'header.payload';
    const sig = defaultSign(signingInput, PEM);
    const ok = cryptoVerify('RSA-SHA256', Buffer.from(signingInput), PUB_PEM, Buffer.from(sig, 'base64url'));
    expect(ok).toBe(true);
  });
});

describe('mintInstallationToken — IO shell over injected fakes (no real fs, no real network)', () => {
  const okArgs = () => ({
    appId: String(SYNTHETIC_GATE_APP_ID),
    installationId: String(SYNTHETIC_RETIRED_INSTALLATION_ID),
    privateKeyPath: FAKE_PEM_PATH,
    readKey: fakePemReader(),
    buildJwt: vi.fn(() => 'fake.jwt.token'),
  });

  it('reads the key from the given path, builds the JWT, and POSTs to the exact GitHub endpoint', async () => {
    const args = okArgs();
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ token: 'ghs_abc123', expires_at: '2026-09-22T20:00:00Z', permissions: { contents: 'read' } }),
    }));
    const result = await mintInstallationToken({ ...args, fetchImpl });
    expect(args.readKey).toHaveBeenCalledWith('/fake/path/key.pem');
    expect(args.buildJwt).toHaveBeenCalledWith({ appId: String(SYNTHETIC_GATE_APP_ID), privateKeyPem: 'fake-pem-contents', now: expect.any(Number) });
    expect(fetchImpl).toHaveBeenCalledWith(
      `https://api.github.com/app/installations/${SYNTHETIC_RETIRED_INSTALLATION_ID}/access_tokens`,
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer fake.jwt.token',
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
        }),
      }),
    );
    expect(result).toEqual({ token: 'ghs_abc123', expiresAt: '2026-09-22T20:00:00Z', permissions: { contents: 'read' } });
  });

  it('defaults permissions to {} when the API omits it', async () => {
    const args = okArgs();
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({ token: 't', expires_at: 'x' }) }));
    const result = await mintInstallationToken({ ...args, fetchImpl });
    expect(result.permissions).toEqual({});
  });

  it('a non-ok response throws with the HTTP status and the API\'s own body, never the JWT or key material', async () => {
    const args = okArgs();
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 401, text: async () => 'Bad credentials' }));
    await expect(mintInstallationToken({ ...args, fetchImpl })).rejects.toThrow(/HTTP 401.*Bad credentials/s);
  });

  it('a body read failure on the error path degrades gracefully, still reports the status', async () => {
    const args = okArgs();
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 500, text: async () => { throw new Error('boom'); } }));
    await expect(mintInstallationToken({ ...args, fetchImpl })).rejects.toThrow(/HTTP 500/);
  });

  it('refuses a missing appId, installationId, or privateKeyPath before ever touching fs/network', async () => {
    const readKey = vi.fn();
    const fetchImpl = vi.fn();
    await expect(mintInstallationToken({ installationId: String(SYNTHETIC_APP_ID), privateKeyPath: 'x', readKey, fetchImpl })).rejects.toThrow(/appId is required/);
    await expect(mintInstallationToken({ appId: String(SYNTHETIC_APP_ID), privateKeyPath: 'x', readKey, fetchImpl })).rejects.toThrow(/installationId is required/);
    await expect(mintInstallationToken({ appId: String(SYNTHETIC_APP_ID), installationId: String(SYNTHETIC_APP_ID), readKey, fetchImpl })).rejects.toThrow(/privateKeyPath is required/);
    expect(readKey).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('mintInstallationToken — permission subset', () => {
  const token = 'FAKE-TOKEN-WIDENED';
  const fixture = (grant = { contents: 'read' }) => ({
    appId: 'fixture-app', installationId: 'fixture-installation', privateKeyPath: FAKE_PEM_PATH,
    now: 1_700_000_000_000, readKey: fakePemReader(), buildJwt: vi.fn(() => 'FAKE-JWT'),
    permissions: { contents: 'read' },
    fetchImpl: vi.fn().mockResolvedValueOnce({
      ok: true, json: async () => ({ token, expires_at: 'fixture-expiry', permissions: grant }),
    }).mockResolvedValue({ ok: true, status: 204 }),
  });
  const expectRevoke = (args) => {
    expect(args.fetchImpl).toHaveBeenCalledTimes(2);
    expect(args.fetchImpl).toHaveBeenLastCalledWith('https://api.github.com/installation/token',
      expect.objectContaining({ method: 'DELETE', headers: expect.objectContaining({ Authorization: `Bearer ${token}` }) }));
  };
  const refused = async (args, message) => {
    await expect(mintInstallationToken(args)).rejects.toThrow(message);
    expectRevoke(args);
  };
  const beforeIO = async (permissions, message = TypeError) => {
    const args = { ...fixture(), permissions };
    const result = mintInstallationToken(args);
    await expect(result).rejects.toThrow(TypeError);
    await expect(result).rejects.toThrow(message);
    expect(args.readKey).not.toHaveBeenCalled();
    expect(args.buildJwt).not.toHaveBeenCalled();
    expect(args.fetchImpl).not.toHaveBeenCalled();
  };

  it('with permissions, POSTs exactly that subset as the JSON body and returns the token when the grant is within it', async () => {
    const args = fixture();
    expect(await mintInstallationToken(args)).toEqual({ token, expiresAt: 'fixture-expiry', permissions: { contents: 'read' } });
    expect(args.fetchImpl).toHaveBeenCalledTimes(1);
    expect(args.fetchImpl.mock.calls[0][1]).toMatchObject({
      body: '{"permissions":{"contents":"read"}}', headers: { 'Content-Type': 'application/json' },
    });
  });

  it.each([
    null, [], {}, 'contents:read', new Map([['contents', 'read']]),
    new (class { contents = 'read'; })(), { contents: 'read', [Symbol('hidden')]: 'read' },
    { contents: 'admin' }, { contents: 'WRITE' }, { Contents: 'read' }, { contents: 1 },
  ].map((permissions) => [permissions]))('refuses an invalid permissions subset before touching fs or network (%#)',
    async (permissions) => beforeIO(permissions));

  it('a grant at a higher level than requested throws, revokes the token, and never echoes it', async () => {
    const args = fixture({ contents: 'write' });
    const error = await mintInstallationToken(args).then(() => null, (e) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toMatch(/exceed the requested subset: contents=write/);
    expect(error.message).not.toContain(token);
    expectRevoke(args);
  });

  it('a grant with an unrequested permission throws and revokes', async () => {
    await refused(fixture({ contents: 'read', issues: 'read' }), /issues=read/);
  });

  it('an unrequested metadata:write is a violation', async () => {
    await refused(fixture({ contents: 'read', metadata: 'write' }), /metadata=write/);
  });

  it.each([undefined, null, [], 'read', new Map([['contents', 'read']]), new (class { contents = 'read'; })()].map((grant) => [grant]))(
    'a missing or malformed permissions field fails closed when a subset was requested (%#)', async (grant) => {
      const args = fixture();
      args.fetchImpl.mockReset().mockResolvedValueOnce({
        ok: true, json: async () => ({ token, ...(grant === undefined ? {} : { permissions: grant }) }),
      }).mockResolvedValue({ ok: true, status: 204 });
      await refused(args, /missing or malformed/);
    });

  it('an unknown granted level is a violation', async () => {
    await refused(fixture({ contents: 'superuser' }), /contents=<invalid-level>/);
  });

  it('secrets embedded in granted names or levels never reach the error', async () => {
    const args = fixture({ private_secret: 'read', [token]: 'read', contents: token });
    const error = await mintInstallationToken(args).then(() => null, (e) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error.message.match(/<unlisted-name>=read/g)).toHaveLength(2);
    expect(error.message).toContain('contents=<invalid-level>');
    expect(error.message).not.toContain('private_secret');
    expect(error.message).not.toContain(token);
    expectRevoke(args);
  });

  it('the error lists at most 10 violations, then +N more', async () => {
    for (const count of [10, 11]) {
      const args = fixture(Object.fromEntries(Array.from({ length: count }, (_, i) => [`extra_${i}`, 'read'])));
      const error = await mintInstallationToken(args).then(() => null, (e) => e);
      expect(error).toBeInstanceOf(Error);
      expect(error.message.match(/<unlisted-name>=read/g)).toHaveLength(10);
      if (count === 10) expect(error.message).not.toContain('more');
      else expect(error.message).toMatch(/, \+1 more$/);
      expectRevoke(args);
    }
  });

  it('each subset value is read exactly once', async () => {
    const get = vi.fn(() => 'read');
    const args = { ...fixture(), permissions: { get contents() { return get(); } } };
    await mintInstallationToken(args);
    expect(get).toHaveBeenCalledTimes(1);
    expect(args.fetchImpl.mock.calls[0][1].body).toBe('{"permissions":{"contents":"read"}}');
  });

  it('a throwing getter is refused as a TypeError before IO', async () => {
    const args = { ...fixture(), permissions: { get contents() { throw new Error(token); } } };
    const error = await mintInstallationToken(args).then(() => null, (e) => e);
    expect(error).toBeInstanceOf(TypeError);
    expect(error.message).toBe('github-app-token: permissions could not be read');
    expect(error.message).not.toContain(token);
    expect(args.readKey).not.toHaveBeenCalled();
    expect(args.fetchImpl).not.toHaveBeenCalled();
  });

  it('permission names of 50 characters are sent; 51 are refused', async () => {
    const permissions = { ['a'.repeat(50)]: 'read' };
    const args = { ...fixture(permissions), permissions };
    await mintInstallationToken(args);
    expect(args.fetchImpl.mock.calls[0][1].body).toBe(JSON.stringify({ permissions }));
    await beforeIO({ ['a'.repeat(51)]: 'read' });
  });

  it.each(['reject', 'non-2xx'])('a revoke failure still throws the subset error (%s)', async (failure) => {
    const args = fixture({ contents: 'write' });
    if (failure === 'reject') args.fetchImpl.mockRejectedValueOnce(new Error('REVOKE-FAILED'));
    else args.fetchImpl.mockResolvedValueOnce({ ok: false, status: 500 });
    await refused(args, /exceed the requested subset: contents=write/);
  });

  it("changing the caller's object during the fetch changes neither the body nor the check", async () => {
    const args = fixture();
    args.fetchImpl.mockReset().mockImplementationOnce(async () => {
      args.permissions.issues = 'write';
      return { ok: true, json: async () => ({ token, permissions: { contents: 'read', issues: 'write' } }) };
    }).mockResolvedValue({ ok: true, status: 204 });
    await refused(args, /issues=write/);
    expect(args.fetchImpl.mock.calls[0][1].body).toBe('{"permissions":{"contents":"read"}}');
  });

  it.each(['mint', 'revoke'])('a timed-out %s refuses without returning the token', async (operation) => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    try {
      const args = fixture({ contents: 'write' });
      const stall = () => new Promise(() => {});
      if (operation === 'mint') args.fetchImpl.mockReset().mockImplementationOnce(stall);
      else args.fetchImpl.mockImplementationOnce(stall);
      const result = mintInstallationToken(args).then(() => null, (error) => error);
      await vi.advanceTimersByTimeAsync(10_000);
      const error = await result;
      expect(error).toBeInstanceOf(Error);
      expect(error.message).toMatch(operation === 'mint' ? /request timed out/ : /exceed the requested subset: contents=write/);
      if (operation === 'revoke') expectRevoke(args);
      else expect(args.fetchImpl).toHaveBeenCalledTimes(1);
      expect(args.fetchImpl.mock.calls[operation === 'mint' ? 0 : 1][1].signal.aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it.each(['json', 'text'])('a stalled mint response body (%s) refuses and aborts within the original deadline', async (method) => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    try {
      const args = fixture();
      const readBody = vi.fn(() => new Promise(() => {}));
      args.fetchImpl.mockReset().mockImplementationOnce(() => new Promise((resolve) => {
        setTimeout(() => resolve({ ok: method === 'json', status: method === 'json' ? 201 : 500, [method]: readBody }), 7_000);
      }));
      let outcome = { state: 'pending' };
      const result = mintInstallationToken(args).then(
        (value) => { outcome = { state: 'fulfilled', value }; },
        (error) => { outcome = { state: 'rejected', error }; },
      );
      await vi.advanceTimersByTimeAsync(7_000);
      expect(readBody).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(2_999);
      expect(outcome.state).toBe('pending');
      const signal = args.fetchImpl.mock.calls[0][1].signal;
      expect(signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(outcome.state).toBe('rejected');
      expect(outcome.error).toBeInstanceOf(Error);
      expect(outcome.error.message).toBe('github-app-token: request timed out');
      expect(signal.aborted).toBe(true);
      expect(args.fetchImpl).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
      await result;
    } finally { vi.useRealTimers(); }
  });

  it('without permissions, sends no body and does no grant check (request unchanged)', async () => {
    const args = { ...fixture({ contents: 'write' }), permissions: undefined };
    expect((await mintInstallationToken(args)).permissions).toEqual({ contents: 'write' });
    expect(args.fetchImpl).toHaveBeenCalledTimes(1);
    const init = args.fetchImpl.mock.calls[0][1];
    expect(init.body).toBeUndefined();
    expect(init.headers).not.toHaveProperty('Content-Type');
  });

  it.each([
    ['metadata:read alone is tolerated', { contents: 'read' }, { contents: 'read', metadata: 'read' }],
    ['a narrower grant than requested is accepted', { contents: 'read', actions: 'write' }, { contents: 'read' }],
    ['a lower level than requested is accepted', { contents: 'write' }, { contents: 'read' }],
    ['a null-prototype subset is accepted', Object.assign(Object.create(null), { contents: 'read' }), { contents: 'read' }],
  ])('%s', async (_name, permissions, grant) => {
    const args = { ...fixture(grant), permissions };
    expect((await mintInstallationToken(args)).token).toBe(token);
    expect(args.fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('getInstallationInfo — IO shell over injected fakes (no real fs, no real network)', () => {
  const okArgs = () => ({
    appId: String(SYNTHETIC_GATE_APP_ID),
    installationId: String(SYNTHETIC_RETIRED_INSTALLATION_ID),
    privateKeyPath: FAKE_PEM_PATH,
    readKey: fakePemReader(),
    buildJwt: vi.fn(() => 'fake.jwt.token'),
  });

  it('reads the key, builds the JWT, and GETs the installation resource with a Bearer JWT (never the installation token)', async () => {
    const args = okArgs();
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({ permissions: { contents: 'write' }, repository_selection: 'all' }),
    }));
    const result = await getInstallationInfo({ ...args, fetchImpl });
    expect(args.readKey).toHaveBeenCalledWith('/fake/path/key.pem');
    expect(args.buildJwt).toHaveBeenCalledWith({ appId: String(SYNTHETIC_GATE_APP_ID), privateKeyPem: 'fake-pem-contents', now: expect.any(Number) });
    expect(fetchImpl).toHaveBeenCalledWith(
      `https://api.github.com/app/installations/${SYNTHETIC_RETIRED_INSTALLATION_ID}`,
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer fake.jwt.token',
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
        }),
      }),
    );
    expect(result).toEqual({ permissions: { contents: 'write' }, repositorySelection: 'all' });
  });

  it("defaults repositorySelection to null and permissions to {} when the API omits either", async () => {
    const args = okArgs();
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({}) }));
    const result = await getInstallationInfo({ ...args, fetchImpl });
    expect(result).toEqual({ permissions: {}, repositorySelection: null });
  });

  // Live-confirmed 2026-09-26: `GET /app/installations/{id}` answers 401 to an installation access token —
  // only the App's own JWT works. This test pins the CONTRACT (a non-ok response throws, naming the status),
  // not the live 401 itself, which needs no fixture to prove since it is exactly `mintInstallationToken`'s own
  // non-ok handling, reused here.
  it('a non-ok response throws with the HTTP status and the API\'s own body, never the JWT or key material', async () => {
    const args = okArgs();
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 401, text: async () => 'Bad credentials' }));
    await expect(getInstallationInfo({ ...args, fetchImpl })).rejects.toThrow(/HTTP 401.*Bad credentials/s);
  });

  it('a body read failure on the error path degrades gracefully, still reports the status', async () => {
    const args = okArgs();
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 500, text: async () => { throw new Error('boom'); } }));
    await expect(getInstallationInfo({ ...args, fetchImpl })).rejects.toThrow(/HTTP 500/);
  });

  it('refuses a missing appId, installationId, or privateKeyPath before ever touching fs/network', async () => {
    const readKey = vi.fn();
    const fetchImpl = vi.fn();
    await expect(getInstallationInfo({ installationId: String(SYNTHETIC_APP_ID), privateKeyPath: 'x', readKey, fetchImpl })).rejects.toThrow(/appId is required/);
    await expect(getInstallationInfo({ appId: String(SYNTHETIC_APP_ID), privateKeyPath: 'x', readKey, fetchImpl })).rejects.toThrow(/installationId is required/);
    await expect(getInstallationInfo({ appId: String(SYNTHETIC_APP_ID), installationId: String(SYNTHETIC_APP_ID), readKey, fetchImpl })).rejects.toThrow(/privateKeyPath is required/);
    expect(readKey).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
