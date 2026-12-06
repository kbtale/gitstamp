import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildDeployArtPayload,
  buildUnstampArtPayload,
  DEPLOY_COMMIT_HARD_LIMIT,
  DEPLOY_COMMIT_WARNING_THRESHOLD,
  deployArtworkToGithub,
  estimateDeployCommits,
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
        webAppUrl: 'https://gitstamp.carlosblog.com',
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
      webAppUrl: 'https://gitstamp.carlosblog.com',
      callbacks: { onStep: vi.fn() }
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2][0]).toBe('https://api.github.com/repos/octocat/gitstamp-art');
    expect(fetchMock.mock.calls[2][1].method).toBe('DELETE');
  });

  it('does not auto-star kbtale/gitstamp unless explicitly opted in and uses conditional jittered workflow', async () => {
    const matrix: ContributionLevel[][] = Array.from({ length: 7 }, () => [4, 0, 4]);
    const artData = {
      authorName: 'octocat',
      authorEmail: '1+octocat@users.noreply.github.com',
      mode: 'bicolor' as const,
      matrix,
      years: [2024],
      patterns: {
        '2024': { type: 'calendar' as const, matrix }
      },
      flattenBackground: true,
      updatedAt: '2026-01-01T00:00:00.000Z'
    };

    const makeFetchMock = () =>
      vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        if (url === 'https://api.github.com/repos/octocat/gitstamp-art' && !init?.method) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              name: 'gitstamp-art',
              owner: { login: 'octocat' },
              html_url: 'https://github.com/octocat/gitstamp-art',
              default_branch: 'main'
            })
          } as Response;
        }
        if (url.includes('/contents/') && !init?.method) {
          return { ok: false, status: 404 } as Response;
        }
        return { ok: true, status: 204, json: async () => ({}) } as Response;
      });

    const fetchDefault = makeFetchMock();
    globalThis.fetch = fetchDefault;

    await deployArtworkToGithub({
      token: 'ghu_token',
      user: mockUser,
      repoName: 'gitstamp-art',
      artData,
      webAppUrl: 'https://gitstamp.carlosblog.com',
      callbacks: { onStep: vi.fn() }
    });

    const starCallsDefault = fetchDefault.mock.calls.filter(([url]) =>
      String(url).includes('/user/starred/')
    );
    expect(starCallsDefault).toHaveLength(0);

    const ymlPut = fetchDefault.mock.calls.find(
      ([url, init]) =>
        String(url).includes('/contents/.github/workflows/render.yml') && init?.method === 'PUT'
    );
    expect(ymlPut).toBeDefined();
    const ymlDecoded = atob(JSON.parse(String(ymlPut![1].body)).content);
    expect(ymlDecoded).not.toContain('schedule:');

    const previewPut = fetchDefault.mock.calls.find(
      ([url, init]) => String(url).includes('/contents/preview.svg') && init?.method === 'PUT'
    );
    expect(previewPut).toBeDefined();
    const previewDecoded = atob(JSON.parse(String(previewPut![1].body)).content);
    expect(previewDecoded).toContain('<svg ');
    expect(previewDecoded).toContain('@octocat/gitstamp-art');

    const fetchOptIn = makeFetchMock();
    globalThis.fetch = fetchOptIn;

    await deployArtworkToGithub({
      token: 'ghu_token',
      user: mockUser,
      repoName: 'gitstamp-art',
      artData: {
        ...artData,
        years: [2026],
        patterns: { '2026': { type: 'rolling', matrix } }
      },
      webAppUrl: 'https://gitstamp.carlosblog.com',
      starSourceRepo: true,
      callbacks: { onStep: vi.fn() }
    });

    const starCallsOptIn = fetchOptIn.mock.calls.filter(([url]) =>
      String(url).includes('/user/starred/kbtale/gitstamp')
    );
    expect(starCallsOptIn).toHaveLength(1);
    expect(starCallsOptIn[0][1].method).toBe('PUT');

    const rollingYmlPut = fetchOptIn.mock.calls.find(
      ([url, init]) =>
        String(url).includes('/contents/.github/workflows/render.yml') && init?.method === 'PUT'
    );
    const rollingYmlDecoded = atob(JSON.parse(String(rollingYmlPut![1].body)).content);
    expect(rollingYmlDecoded).toContain('schedule:');
    expect(rollingYmlDecoded).toMatch(/cron: '\d{1,2} \d{1,2} \* \* 0'/);
  });

  it('estimates commit volume and flags warning and hard-limit thresholds accurately', () => {
    const denseMatrix: ContributionLevel[][] = Array.from({ length: 7 }, () =>
      new Array<ContributionLevel>(20).fill(4)
    );
    const art: ArtworkItem = {
      id: 'art-dense',
      name: 'Dense',
      image: null,
      imageThumbUrl: null,
      imageFilename: null,
      imageDims: null,
      mode: 'bicolor',
      threshold: 128,
      isUserManualThreshold: false,
      invert: false,
      width: 20,
      matrix: denseMatrix,
      years: new Set([2026])
    };

    const quietEstimate = estimateDeployCommits({
      assignedYears: [2026],
      getArtworkForYear: () => art,
      dayCountsByYear: new Map(),
      flattenBackground: true
    });
    expect(quietEstimate.totalCommits).toBe(140 * 6);
    expect(quietEstimate.exceedsWarning).toBe(false);
    expect(quietEstimate.exceedsHardLimit).toBe(false);

    const busyEstimate = estimateDeployCommits({
      assignedYears: [2026],
      getArtworkForYear: () => art,
      dayCountsByYear: new Map([[2026, [2, 5, 10, 12]]]),
      flattenBackground: true
    });
    expect(busyEstimate.totalCommits).toBeGreaterThan(DEPLOY_COMMIT_WARNING_THRESHOLD);
    expect(busyEstimate.exceedsWarning).toBe(true);
    expect(busyEstimate.exceedsHardLimit).toBe(false);

    const extremeEstimate = estimateDeployCommits({
      assignedYears: [2026],
      getArtworkForYear: () => art,
      dayCountsByYear: new Map([[2026, [10, 20, 40, 60]]]),
      flattenBackground: true
    });
    expect(extremeEstimate.totalCommits).toBeGreaterThan(DEPLOY_COMMIT_HARD_LIMIT);
    expect(extremeEstimate.exceedsHardLimit).toBe(true);
  });
});
