import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkAppInstallation, createPublicRepo, deleteRepo, starRepo } from '../github-api';
import { getStoredToken, setStoredToken } from '../auth-pkce';

const jsonRes = (body: unknown, status: number = 200, statusText: string = 'OK'): Response =>
  new Response(JSON.stringify(body), { status, statusText, headers: { 'Content-Type': 'application/json' } });

describe('github-api auth and installation checks', () => {
  const originalFetch = globalThis.fetch;
  let dispatchEventMock = vi.fn();

  beforeEach(() => {
    const store = new Map<string, string>();
    const storageMock = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => { store.set(key, val); },
      removeItem: (key: string) => { store.delete(key); },
      clear: () => store.clear()
    };
    dispatchEventMock = vi.fn();
    vi.stubGlobal('sessionStorage', storageMock);
    vi.stubGlobal('localStorage', storageMock);
    vi.stubGlobal('window', { dispatchEvent: dispatchEventMock });
    vi.stubGlobal(
      'CustomEvent',
      class CustomEvent {
        type: string;
        constructor(type: string) {
          this.type = type;
        }
      }
    );
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllGlobals();
  });

  it('keeps auth token intact on 403 integration errors and only clears on 401', async () => {
    setStoredToken('ghu_valid_token');
    globalThis.fetch = vi.fn().mockResolvedValue(jsonRes({ message: 'Resource not accessible by integration' }, 403, 'Forbidden'));

    await expect(createPublicRepo('ghu_valid_token', 'gitstamp-art')).rejects.toThrow('Resource not accessible by integration');
    expect(getStoredToken()).toBe('ghu_valid_token');
    expect(dispatchEventMock).not.toHaveBeenCalled();

    globalThis.fetch = vi.fn().mockResolvedValue(jsonRes({ message: 'Bad credentials' }, 401, 'Unauthorized'));
    await expect(createPublicRepo('ghu_valid_token', 'gitstamp-art')).rejects.toThrow('Bad credentials');
    expect(getStoredToken()).toBeNull();
    expect(dispatchEventMock).toHaveBeenCalledTimes(1);
  });

  it('detects GitHub App installation metadata as a discriminated union', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      jsonRes({
        total_count: 1,
        installations: [
          {
            id: 123,
            account: { login: 'kbtale' },
            repository_selection: 'all',
            html_url: 'https://github.com/settings/installations/123',
            permissions: { administration: 'write', contents: 'write', workflows: 'write' }
          }
        ]
      })
    );

    await expect(checkAppInstallation('ghu_token', 'kbtale')).resolves.toEqual({
      kind: 'installed',
      installationId: 123,
      repositorySelection: 'all',
      htmlUrl: 'https://github.com/settings/installations/123',
      permissions: { administration: 'write', contents: 'write', workflows: 'write' }
    });

    globalThis.fetch = vi.fn().mockResolvedValue(jsonRes({ total_count: 0, installations: [] }));
    await expect(checkAppInstallation('ghu_token', 'kbtale')).resolves.toEqual({ kind: 'not-installed' });

    globalThis.fetch = vi.fn().mockResolvedValue(new Response(null, { status: 500 }));
    await expect(checkAppInstallation('ghu_token', 'kbtale')).resolves.toEqual({ kind: 'unknown' });
  });

  it('stars the repository with clean headers and fails safely on 403', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    globalThis.fetch = fetchMock;

    await expect(starRepo('ghu_token', 'kbtale', 'gitstamp')).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.github.com/user/starred/kbtale/gitstamp',
      expect.objectContaining({
        method: 'PUT',
        headers: expect.objectContaining({
          Authorization: 'Bearer ghu_token',
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28'
        })
      })
    );
    const callInit = fetchMock.mock.calls[0]?.[1];
    expect(callInit?.headers?.['Content-Length']).toBeUndefined();

    setStoredToken('ghu_token');
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(null, { status: 403 }));
    await expect(starRepo('ghu_token', 'kbtale', 'gitstamp')).resolves.toBe(false);
    expect(getStoredToken()).toBe('ghu_token');
  });

  it('deletes a repository cleanly and preserves auth on 403', async () => {
    setStoredToken('ghu_token');
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    globalThis.fetch = fetchMock;

    await expect(deleteRepo('ghu_token', 'kbtale', 'gitstamp-art')).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.github.com/repos/kbtale/gitstamp-art',
      expect.objectContaining({
        method: 'DELETE',
        headers: expect.objectContaining({
          Authorization: 'Bearer ghu_token',
          Accept: 'application/vnd.github+json'
        })
      })
    );

    globalThis.fetch = vi.fn().mockResolvedValue(jsonRes({ message: 'Resource not accessible by integration' }, 403, 'Forbidden'));
    await expect(deleteRepo('ghu_token', 'kbtale', 'gitstamp-art')).rejects.toThrow('Resource not accessible by integration');
    expect(getStoredToken()).toBe('ghu_token');
  });
});
