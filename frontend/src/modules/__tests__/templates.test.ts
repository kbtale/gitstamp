import { describe, expect, it } from 'vitest';
import { computeJitteredSundayCron, generateReadme, generateRenderWorkflow } from '../templates';
import { ContributionLevel } from '../../types';

describe('generateReadme', () => {
  const sampleMatrix: ContributionLevel[][] = Array.from({ length: 7 }, () =>
    new Array<ContributionLevel>(20).fill(4)
  );

  it('sells GitStamp with CTA, AI agent prompt, and detailed How It Works without Artwork Preview', () => {
    const md = generateReadme(sampleMatrix, 'kbtale', 'https://gitstamp.carlosblog.com/?foo=bar', [2026, 2025], {
      repoName: 'my-art-repo',
      includeRollingSchedule: true
    });

    expect(md).not.toContain('Artwork Preview');
    expect(md).not.toContain('🟩');
    expect(md).not.toContain('⬜');
    expect(md).not.toContain('\u2014');
    expect(md).toContain('# my-art-repo:');
    expect(md).toContain('7 x 20');
    expect(md).toContain('140 active cells');
    expect(md).toContain('300+ starter presets');
    expect(md).toContain('@kbtale');
    expect(md).toContain('2026, 2025');
    expect(md).toContain('https://gitstamp.carlosblog.com');
    expect(md).not.toContain('?foo=bar');
    expect(md).toContain('Want to Create Your Own');
    expect(md).toContain('Tell Your AI Agent');
    expect(md).toContain('## How It Works');
    expect(md).toContain('git fast-import');
  });

  it('falls back to production URL when deployed from localhost', () => {
    const md = generateReadme(sampleMatrix, 'kbtale', 'http://localhost:5173/', [2026]);
    expect(md).toContain('https://gitstamp.carlosblog.com');
    expect(md).not.toContain('localhost');
  });

  it('generates jittered Sunday cron for rolling years and omits schedule for static past years', () => {
    const cronA = computeJitteredSundayCron('alice/gitstamp-art');
    const cronB = computeJitteredSundayCron('bob/gitstamp-art');
    expect(cronA).toMatch(/^\d{1,2} \d{1,2} \* \* 0$/);
    expect(cronB).toMatch(/^\d{1,2} \d{1,2} \* \* 0$/);
    expect(cronA).not.toBe(cronB);

    const rollingYml = generateRenderWorkflow({
      owner: 'alice',
      repoName: 'gitstamp-art',
      includeRollingSchedule: true
    });
    expect(rollingYml).toContain('schedule:');
    expect(rollingYml).toContain(`cron: '${cronA}'`);

    const staticYml = generateRenderWorkflow({
      owner: 'alice',
      repoName: 'gitstamp-art',
      includeRollingSchedule: false
    });
    expect(staticYml).not.toContain('schedule:');
    expect(staticYml).toContain('workflow_dispatch:');
  });
});
