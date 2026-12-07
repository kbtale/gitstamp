import { afterEach, describe, expect, it, vi } from 'vitest';
import configHandler from '../../../../api/config.js';
import tokenHandler from '../../../../api/token.js';

function createMockRes() {
  const res = {
    statusCode: 200,
    body: null as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.body = payload;
      return res;
    }
  };
  return res;
}

describe('serverless API trust boundaries', () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env = { ...originalEnv };
  });

  it('rejects non-GET requests on /api/config', () => {
    const res = createMockRes();
    configHandler({ method: 'POST' }, res);
    expect(res.statusCode).toBe(405);
  });

  it('rejects non-POST requests and malformed bodies on /api/token', async () => {
    const badMethod = createMockRes();
    await tokenHandler({ method: 'GET', body: {} }, badMethod);
    expect(badMethod.statusCode).toBe(405);

    const missingCode = createMockRes();
    await tokenHandler({ method: 'POST', body: {} }, missingCode);
    expect(missingCode.statusCode).toBe(400);
  });

  it('rejects untrusted redirect_uri values on /api/token', async () => {
    process.env.GITHUB_CLIENT_ID = 'server-client-id';
    const res = createMockRes();
    await tokenHandler(
      {
        method: 'POST',
        body: { code: 'valid-code', redirect_uri: 'https://evil.example/steal' }
      },
      res
    );
    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'Invalid redirect_uri' });
  });

  it('prefers server GITHUB_CLIENT_ID over untrusted client_id and maps upstream failures to 502', async () => {
    process.env.GITHUB_CLIENT_ID = 'server-client-id';
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'ghu_123' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );
    globalThis.fetch = fetchMock;

    const okRes = createMockRes();
    await tokenHandler(
      {
        method: 'POST',
        body: {
          client_id: 'attacker-client-id',
          code: 'valid-code',
          code_verifier: 'verifier-123',
          redirect_uri: 'https://gitstamp.carlosblog.com/'
        }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(200);
    const sent = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(sent.client_id).toBe('server-client-id');

    globalThis.fetch = vi.fn().mockRejectedValue(new Error('ECONNREFUSED secret-host'));
    const failRes = createMockRes();
    await tokenHandler({ method: 'POST', body: { code: 'valid-code' } }, failRes);
    expect(failRes.statusCode).toBe(502);
    expect(failRes.body).toEqual({ error: 'Token exchange failed' });
  });
});
