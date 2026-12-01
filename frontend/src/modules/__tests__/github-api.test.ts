import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkAppInstallation, createPublicRepo, deleteRepo, starRepo } from '../github-api';
import { setStoredToken, getStoredToken } from '../auth-pkce';

describe('github-api auth and installation checks', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    const store = new Map<string, string>();
    const storageMock = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => store.clear()
    };
    vi.stubGlobal('sessionStorage', storageMock);
    vi.stubGlobal('localStorage', storageMock);
    vi.stubGlobal('window', {
      dispatchEvent: vi.fn()
    });
    vi.stubGlobal('CustomEvent', class CustomEvent {
      type: string;
      constructor(type: string) {
        this.type = type;
      }
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllGlobals();
  });

  it('keeps auth token intact on 403 integration errors and only clears on 401', async () => {
    setStoredToken('ghu_valid_token');
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      statusText: 'Forbidden',
      json: async () => ({ message: 'Resource not accessible by integration' })
    } as Response);

    await expect(createPublicRepo('ghu_valid_token', 'gitstamp-art')).rejects.toThrow(
      'Resource not accessible by integration'
    );
    expect(getStoredToken()).toBe('ghu_valid_token');
    expect((window.dispatchEvent as any)).not.toHaveBeenCalled();

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      json: async () => ({ message: 'Bad credentials' })
    } as Response);

    await expect(createPublicRepo('ghu_valid_token', 'gitstamp-art')).rejects.toThrow(
      'Bad credentials'
    );
    expect(getStoredToken()).toBeNull();
    expect((window.dispatchEvent as any)).toHaveBeenCalledTimes(1);
  });

  it('detects GitHub App installation metadata for the user account', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        total_count: 1,
        installations: [
          {
            id: 123,
            account: { login: 'kbtale' },
            repository_selection: 'all',
            html_url: 'https://github.com/settings/installations/123',
            permissions: {
              administration: 'write',
              contents: 'write',
              workflows: 'write'
            }
          }
        ]
      })
    } as Response);

    await expect(checkAppInstallation('ghu_token', 'kbtale')).resolves.toEqual({
      installed: true,
      installationId: 123,
      repositorySelection: 'all',
      htmlUrl: 'https://github.com/settings/installations/123',
      permissions: {
        administration: 'write',
        contents: 'write',
        workflows: 'write'
      }
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        total_count: 0,
        installations: []
      })
    } as Response);

    await expect(checkAppInstallation('ghu_token', 'kbtale')).resolves.toEqual({
      installed: false
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500
    } as Response);

    await expect(checkAppInstallation('ghu_token', 'kbtale')).resolves.toBeNull();
  });

  it('stars the repository with clean headers and fails safely on 403', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 204
    } as Response);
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
    const headers = fetchMock.mock.calls[0][1].headers as Record<string, string>;
    expect(headers['Content-Length']).toBeUndefined();

    setStoredToken('ghu_token');
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 403
    } as Response);
    await expect(starRepo('ghu_token', 'kbtale', 'gitstamp')).resolves.toBe(false);
    expect(getStoredToken()).toBe('ghu_token');
  });

  it('deletes a repository cleanly and preserves auth on 403', async () => {
    setStoredToken('ghu_token');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 204
    } as Response);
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

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      statusText: 'Forbidden',
      json: async () => ({ message: 'Resource not accessible by integration' })
    } as Response);

    await expect(deleteRepo('ghu_token', 'kbtale', 'gitstamp-art')).rejects.toThrow(
      'Resource not accessible by integration'
    );
    expect(getStoredToken()).toBe('ghu_token');
  });
});
