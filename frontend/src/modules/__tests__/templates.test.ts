import { describe, expect, it } from 'vitest';
import { generateReadme } from '../templates';
import { ContributionLevel } from '../../types';

describe('generateReadme', () => {
  const sampleMatrix: ContributionLevel[][] = Array.from({ length: 7 }, () =>
    new Array<ContributionLevel>(20).fill(4)
  );

  it('sells GitStamp with CTA, AI agent prompt, and detailed How It Works without Artwork Preview', () => {
    const md = generateReadme(sampleMatrix, 'kbtale', 'https://gitstamp.vercel.app/?foo=bar', [2026, 2025]);

    expect(md).not.toContain('Artwork Preview');
    expect(md).not.toContain('🟩');
    expect(md).not.toContain('⬜');
    expect(md).not.toContain('\u2014');
    expect(md).toContain('@kbtale');
    expect(md).toContain('2026, 2025');
    expect(md).toContain('https://gitstamp.vercel.app');
    expect(md).not.toContain('?foo=bar');
    expect(md).toContain('Want to Create Your Own');
    expect(md).toContain('Tell Your AI Agent');
    expect(md).toContain('## How It Works');
    expect(md).toContain('git fast-import');
  });

  it('falls back to production URL when deployed from localhost', () => {
    const md = generateReadme(sampleMatrix, 'kbtale', 'http://localhost:5173/', [2026]);
    expect(md).toContain('https://gitstamp.vercel.app');
    expect(md).not.toContain('localhost');
  });
});
