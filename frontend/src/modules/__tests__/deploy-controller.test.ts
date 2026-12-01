import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildDeployArtPayload,
  buildUnstampArtPayload,
  getAppInstallUrl,
  getMissingAppPermissions,
  isAppInstallationError,
  unstampArtworkFromGithub
} from '../deploy-controller';
import { ArtworkItem, ContributionLevel, UserProfile } from '../../types';

const mockUser: UserProfile = {
  login: 'octocat',
  avatar_url: 'https://example.com/avatar.png',
  name: 'Octocat',
  email: 'octocat@example.com',
  noreply_email: '1+octocat@users.noreply.github.com'
};

describe('deploy-controller payload builders', () => {
  it('builds an empty unstamp art payload with flattenBackground disabled', () => {
    const payload = buildUnstampArtPayload(mockUser, 2026);
    expect(payload.authorName).toBe('octocat');
    expect(payload.flattenBackground).toBe(false);
    expect(payload.years).toEqual([2026]);
    expect(payload.matrix).toHaveLength(7);
    expect(payload.matrix.flat().every((v) => v === 0)).toBe(true);
    expect(payload.patterns?.['2026']?.type).toBe('rolling');
  });

  it('builds multi-year deploy payload with rolling current year and calendar past years', () => {
    const matrix: ContributionLevel[][] = Array.from({ length: 7 }, () => [4, 2]);
    const artwork: ArtworkItem = {
      id: 'art-1',
      name: 'Heart',
      image: null,
      imageThumbUrl: null,
      imageFilename: null,
      imageDims: null,
      mode: 'grayscale',
      threshold: 128,
      isUserManualThreshold: false,
      invert: false,
      width: 2,
      matrix,
      years: new Set([2026, 2025])
    };

    const payload = buildDeployArtPayload({
      user: mockUser,
      sortedYears: [2026, 2025],
      currentYear: 2026,
      getArtworkForYear: () => artwork,
      fallbackMatrix: matrix,
      flattenBackground: true
    });

    expect(payload.mode).toBe('grayscale');
    expect(payload.flattenBackground).toBe(true);
    expect(payload.patterns?.['2026']?.type).toBe('rolling');
    expect(payload.patterns?.['2025']?.type).toBe('calendar');
  });

  it('identifies GitHub App installation and permission errors and builds install URL', () => {
    expect(isAppInstallationError('Resource not accessible by integration')).toBe(true);
    expect(isAppInstallationError('Failed to create repository: Forbidden')).toBe(true);
    expect(isAppInstallationError('HTTP 403 error')).toBe(true);
    expect(isAppInstallationError('Not Found')).toBe(true);
    expect(isAppInstallationError('Network timeout')).toBe(false);

    expect(getAppInstallUrl('gitstamp-art')).toBe('https://github.com/apps/gitstamp-art/installations/new');
    expect(getAppInstallUrl('')).toBe('https://github.com/apps/gitstamp-art/installations/new');

    expect(
      getMissingAppPermissions({
        administration: 'write',
        contents: 'write',
        workflows: 'write'
      })
    ).toEqual([]);

    expect(
      getMissingAppPermissions({
        contents: 'write'
      })
    ).toEqual(['Administration (Read and write)', 'Workflows (Read and write)']);
  });

  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('refuses to delete a repository during unstamp when art.json is missing', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          name: 'personal-app',
          owner: { login: 'octocat' },
          html_url: 'https://github.com/octocat/personal-app',
          default_branch: 'main'
        })
      } as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 404
      } as Response);
    globalThis.fetch = fetchMock;

    await expect(
      unstampArtworkFromGithub({
        token: 'ghu_token',
        user: mockUser,
        repoName: 'personal-app',
        currentYear: 2026,
        webAppUrl: 'https://gitstamp.vercel.app',
        callbacks: { onStep: vi.fn() }
      })
    ).rejects.toThrow('no art.json found');

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('deletes a verified GitStamp repository during unstamp so GitHub clears stamped commits', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          name: 'gitstamp-art',
          owner: { login: 'octocat' },
          html_url: 'https://github.com/octocat/gitstamp-art',
          default_branch: 'main'
        })
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          sha: 'abc123',
          content: btoa('{"matrix":[]}')
        })
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 204
      } as Response);
    globalThis.fetch = fetchMock;

    await unstampArtworkFromGithub({
      token: 'ghu_token',
      user: mockUser,
      repoName: 'gitstamp-art',
      currentYear: 2026,
      webAppUrl: 'https://gitstamp.vercel.app',
      callbacks: { onStep: vi.fn() }
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2][0]).toBe('https://api.github.com/repos/octocat/gitstamp-art');
    expect(fetchMock.mock.calls[2][1].method).toBe('DELETE');
  });
});
