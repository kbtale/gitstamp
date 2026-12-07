import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { RENDER_MJS_TEMPLATE, RENDER_YML_TEMPLATE } from '../templates';
import {
  buildPushPlan,
  buildYearCommits,
  determineQuartileThresholds,
  fetchContributionCalendar,
  fetchContributionCalendarSafe,
  formatDate,
  isRenderPlanUnchanged,
  MAX_TOTAL_COMMITS,
  parseOwnCommitsByDate,
  sanitizeGitIdentity,
  validateCommitBudget
} from '../../../../templates/render.mjs';

describe('render.mjs safety and scheduling', () => {
  it('keeps frontend templates identical to source template files and avoids execSync', () => {
    const diskMjs = readFileSync(resolve(__dirname, '../../../../templates/render.mjs'), 'utf8');
    const diskYml = readFileSync(resolve(__dirname, '../../../../templates/render.yml'), 'utf8');
    expect(RENDER_MJS_TEMPLATE).toBe(diskMjs);
    expect(RENDER_YML_TEMPLATE).toBe(diskYml);
    expect(diskMjs).not.toContain('execSync');
  });

  it('rejects control characters, angle brackets, and leading dashes in git author identities', () => {
    expect(sanitizeGitIdentity('Jane Doe', 'authorName')).toBe('Jane Doe');
    expect(() => sanitizeGitIdentity('Jane\ncommitter evil', 'authorName')).toThrow();
    expect(() => sanitizeGitIdentity('bad<email>@example.com', 'authorEmail')).toThrow();
    expect(() => sanitizeGitIdentity('--upload-pack=evil', 'authorName')).toThrow();
    expect(() => sanitizeGitIdentity('   ', 'authorName')).toThrow();
  });

  it('computes flattened and unflattened quartile thresholds cleanly', () => {
    const calendar = {
      weeks: [
        {
          contributionDays: [
            { date: '2026-01-01', contributionCount: 2, contributionLevel: 'FIRST_QUARTILE' },
            { date: '2026-01-02', contributionCount: 5, contributionLevel: 'SECOND_QUARTILE' },
            { date: '2026-01-03', contributionCount: 10, contributionLevel: 'THIRD_QUARTILE' },
            { date: '2026-01-04', contributionCount: 20, contributionLevel: 'FOURTH_QUARTILE' }
          ]
        }
      ]
    };

    const flat = determineQuartileThresholds(calendar, true);
    expect(flat.thresholds[2]).toBe(22);
    expect(flat.thresholds[3]).toBe(44);
    expect(flat.thresholds[4]).toBe(66);

    const natural = determineQuartileThresholds(calendar, false);
    expect(natural.thresholds[1]).toBe(2);
    expect(natural.thresholds[2]).toBe(5);
    expect(natural.thresholds[3]).toBe(10);
    expect(natural.thresholds[4]).toBe(20);
  });

  it('schedules centered commits minus existing activity and respects calendar year boundaries', () => {
    const matrix = Array.from({ length: 7 }, (_, r) => [r === 0 ? 4 : 0]);
    const col0Sunday = new Date(Date.UTC(2025, 11, 28));
    const existingMap = new Map<string, number>([['2026-07-05', 3]]);
    const thresholds = { 0: 0, 1: 1, 2: 5, 3: 10, 4: 15 };
    const processedDates = new Set<string>();

    const commits = buildYearCommits({
      year: 2026,
      isRolling: false,
      yearMatrix: matrix,
      col0Sunday,
      totalCols: 53,
      existingMap,
      thresholds,
      processedDates
    });

    expect(commits.length).toBe(1);
    expect(commits[0].dateStr).toBe(formatDate(new Date(Date.UTC(2025, 11, 28 + 26 * 7))));
    expect(commits[0].count).toBe(15);
  });

  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('queries user(login) instead of viewer so GitHub Actions GITHUB_TOKEN works', async () => {
    const mockCalendar = {
      weeks: [{ contributionDays: [{ date: '2026-01-01', contributionCount: 4, contributionLevel: 'SECOND_QUARTILE' }] }]
    };
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ data: { user: { contributionsCollection: { contributionCalendar: mockCalendar } } } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    globalThis.fetch = fetchMock;

    const result = await fetchContributionCalendar('ghs_actions_token', 'kbtale', '2025-01-01T00:00:00Z', '2025-12-31T23:59:59Z');
    expect(result).toEqual(mockCalendar);

    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(body.query).toContain('user(login: $login)');
    expect(body.query).not.toContain('viewer');
    expect(body.variables).toEqual({
      login: 'kbtale',
      from: '2025-01-01T00:00:00Z',
      to: '2025-12-31T23:59:59Z'
    });
  });

  it('falls back to an empty calendar when GraphQL returns errors so rendering still succeeds', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ errors: [{ message: 'Something went wrong while executing your query' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    const calendar = await fetchContributionCalendarSafe('ghs_actions_token', 'kbtale');
    expect(calendar).toEqual({ weeks: [] });
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('uses compact flattened thresholds on empty and quiet years', () => {
    const emptyFlat = determineQuartileThresholds({ weeks: [] }, true);
    expect(emptyFlat.thresholds).toEqual({ 0: 0, 1: 1, 2: 2, 3: 4, 4: 6 });

    const quietCalendar = {
      weeks: [
        {
          contributionDays: [
            { date: '2018-03-01', contributionCount: 1, contributionLevel: 'FIRST_QUARTILE' },
            { date: '2018-05-01', contributionCount: 1, contributionLevel: 'FIRST_QUARTILE' }
          ]
        }
      ]
    };
    const quietFlat = determineQuartileThresholds(quietCalendar, true);
    expect(quietFlat.thresholds).toEqual({ 0: 0, 1: 1, 2: 4, 3: 8, 4: 12 });
  });

  it('splits large commit histories into <= 500-commit push batches so GitHub indexes every commit', () => {
    const shas = Array.from({ length: 1250 }, (_, i) => `sha-${i + 1}`);
    expect(buildPushPlan(shas, 500)).toEqual([
      { sha: 'sha-500', force: true },
      { sha: 'sha-1000', force: false },
      { sha: 'sha-1250', force: false }
    ]);

    expect(buildPushPlan(['sha-1', 'sha-2'], 500)).toEqual([
      { sha: 'sha-2', force: true }
    ]);

    expect(buildPushPlan([], 500)).toEqual([]);
  });

  it('subtracts prior gitstamp-art commits so re-renders do not inflate p95 thresholds', () => {
    const ownCounts = parseOwnCommitsByDate('2018-11-01\n2018-11-01\n2018-11-01\n2018-11-02\n');
    expect(ownCounts.get('2018-11-01')).toBe(3);
    expect(ownCounts.get('2018-11-02')).toBe(1);

    const calendarWithOwnRender = {
      weeks: [
        {
          contributionDays: [
            { date: '2018-03-01', contributionCount: 1, contributionLevel: 'FIRST_QUARTILE' },
            { date: '2018-11-01', contributionCount: 3, contributionLevel: 'FOURTH_QUARTILE' }
          ]
        }
      ]
    };

    const result = determineQuartileThresholds(calendarWithOwnRender, true, ownCounts);
    expect(result.existingMap.get('2018-11-01')).toBe(0);
    expect(result.existingMap.get('2018-03-01')).toBe(1);
    expect(result.thresholds).toEqual({ 0: 0, 1: 1, 2: 4, 3: 8, 4: 12 });
  });

  it('detects unchanged render plans so no-op runs skip force-pushing', () => {
    const existing = new Map<string, number>([
      ['2026-01-01', 4],
      ['2026-01-02', 8]
    ]);

    expect(
      isRenderPlanUnchanged(
        [
          { dateStr: '2026-01-01', count: 4 },
          { dateStr: '2026-01-02', count: 8 }
        ],
        existing
      )
    ).toBe(true);

    expect(
      isRenderPlanUnchanged(
        [
          { dateStr: '2026-01-01', count: 4 },
          { dateStr: '2026-01-02', count: 9 }
        ],
        existing
      )
    ).toBe(false);

    expect(
      isRenderPlanUnchanged(
        [{ dateStr: '2026-01-01', count: 4 }],
        existing
      )
    ).toBe(false);

    expect(isRenderPlanUnchanged([], new Map())).toBe(true);
  });

  it('enforces the safety circuit breaker when planned commits exceed the ceiling', () => {
    expect(
      validateCommitBudget([
        { dateStr: '2026-01-01', count: 500 },
        { dateStr: '2026-01-02', count: 700 }
      ])
    ).toBe(1200);

    expect(() =>
      validateCommitBudget([
        { dateStr: '2026-01-01', count: MAX_TOTAL_COMMITS + 1 }
      ])
    ).toThrow(/safety limit/i);
  });
});
