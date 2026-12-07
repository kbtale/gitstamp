import { describe, expect, it } from 'vitest';
import {
  isSafeHttpsUrl,
  normalizeWebAppUrl,
  parseMatrixRows,
  PRODUCTION_APP_URL,
  sanitizeOwnerLogin,
  sanitizeRepoName,
  sanitizeRepoPath
} from '../validation';

describe('validation trust boundaries', () => {
  it('validates GitHub owner logins and rejects traversal or whitespace', () => {
    expect(sanitizeOwnerLogin('kbtale')).toEqual({ ok: true, value: 'kbtale' });
    expect(sanitizeOwnerLogin('a')).toEqual({ ok: true, value: 'a' });
    expect(sanitizeOwnerLogin('-bad').ok).toBe(false);
    expect(sanitizeOwnerLogin('bad/path').ok).toBe(false);
    expect(sanitizeOwnerLogin('..').ok).toBe(false);
  });

  it('rejects repository name path traversal and illegal characters', () => {
    expect(sanitizeRepoName('gitstamp-art')).toEqual({ ok: true, value: 'gitstamp-art' });
    expect(sanitizeRepoName('my.art_2026')).toEqual({ ok: true, value: 'my.art_2026' });
    expect(sanitizeRepoName('../other-repo').ok).toBe(false);
    expect(sanitizeRepoName('foo/bar').ok).toBe(false);
    expect(sanitizeRepoName('..').ok).toBe(false);
    expect(sanitizeRepoName('').ok).toBe(false);
  });

  it('rejects file path traversal and encodes valid nested paths', () => {
    expect(sanitizeRepoPath('.github/workflows/render.yml')).toEqual({
      ok: true,
      value: '.github/workflows/render.yml'
    });
    expect(sanitizeRepoPath('../secrets.env').ok).toBe(false);
    expect(sanitizeRepoPath('/etc/passwd').ok).toBe(false);
    expect(sanitizeRepoPath('a\\b').ok).toBe(false);
    expect(sanitizeRepoPath('a//b').ok).toBe(false);
  });

  it('allows only https URLs for external images/links and normalizes localhost app URLs', () => {
    expect(isSafeHttpsUrl('https://avatars.githubusercontent.com/u/1')).toBe(true);
    expect(isSafeHttpsUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpsUrl('http://evil.example/a.png')).toBe(false);
    expect(isSafeHttpsUrl('data:text/html,<script>alert(1)</script>')).toBe(false);

    expect(normalizeWebAppUrl('http://localhost:4173/')).toBe(PRODUCTION_APP_URL);
    expect(normalizeWebAppUrl('javascript:alert(1)')).toBe(PRODUCTION_APP_URL);
    expect(normalizeWebAppUrl('https://gitstamp.carlosblog.com/studio')).toBe('https://gitstamp.carlosblog.com');
  });

  it('parses valid 7-row matrices and rejects malformed shapes in strict mode', () => {
    const valid = Array.from({ length: 7 }, () => [0, 2, 4]);
    expect(parseMatrixRows(valid, true)).toEqual(valid);
    expect(parseMatrixRows([[1]], true)).toBeNull();
    expect(parseMatrixRows(Array.from({ length: 7 }, () => [9]), true)).toBeNull();
    expect(parseMatrixRows(Array.from({ length: 7 }, () => [9]), false)).toEqual(
      Array.from({ length: 7 }, () => [0])
    );
  });
});
